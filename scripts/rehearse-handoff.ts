import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { tmpdir, networkInterfaces } from "node:os";
import { join } from "node:path";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { server } from "../apps/api/runtime.ts";
import { bridge } from "../apps/api/bridge.ts";
import { database, one } from "../apps/api/db.ts";
import { venue } from "../apps/venue-node/live.ts";
import { issuePass } from "../packages/live-protocol/pass.ts";
import { manifestHash } from "../packages/lottery-verifier/index.ts";

const host = process.argv[2];
if (
  !Object.values(networkInterfaces())
    .flat()
    .some((v) => v?.family === "IPv4" && !v.internal && v.address === host)
)
  throw Error("Supply the IPv4 address of a current local interface.");
const dir = await mkdtemp(join(tmpdir(), "nyp-wan-")),
  db = await database(),
  keys = generateKeyPairSync("ed25519", {
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
const packKey = randomBytes(32).toString("hex"),
  bridgeToken = randomUUID(),
  buyer = randomUUID(),
  guest = randomUUID(),
  nonce = randomBytes(32).toString("hex"),
  entries = ["00000001"];
const { beacon } = JSON.parse(
  await readFile(
    new URL("../test-fixtures/quicknet-42-draw.json", import.meta.url),
    "utf8",
  ),
);
const duration = process.argv.includes("--quick") ? 10000 : 20 * 60000;
const slot = {
  id: "top",
  title: "Rehearsal",
  seq: 1,
  tier: "TOP",
  mode: "LIVE",
};
const commitment = manifestHash(entries, nonce);
function central() {
  const app = server(
    "http://localhost",
    "http://localhost",
    "http://localhost",
    false,
  );
  bridge(
    app,
    db,
    { SHOW_PACK_KEY: packKey, BRIDGE_TOKEN: bridgeToken },
    keys.privateKey,
  );
  return app;
}
let hub = central(),
  hubUp = false;
let edge: ReturnType<typeof server> | undefined;
try {
  await db.query(
    "INSERT INTO people(id,username,password_hash,realm,role) VALUES($1,'buyer','fixture','student','student')",
    [buyer],
  );
  await db.query(
    "INSERT INTO orders(id,user_id,request_key,package_id,package_name,quantity,fen,entries,profile,provider,status,created) VALUES('one',$1,'req','one','Rehearsal',1,990,1,$2,'sandbox','ENTRIES_ISSUED',1)",
    [buyer, JSON.stringify({ email: "rehearsal@example.test" })],
  );
  await db.query("INSERT INTO entries(order_id,user_id) VALUES('one',$1)", [
    buyer,
  ]);
  await db.query(
    "INSERT INTO slots(id,seq,title,tier,mode,winner) VALUES('top',1,'Rehearsal','TOP','LIVE',1)",
  );
  await db.query("UPDATE event SET phase='DRAWN',policy=$1,draw=$2", [
    JSON.stringify([slot]),
    JSON.stringify({
      nonce,
      entries,
      round: 42,
      beacon,
      total: 1,
      digest: commitment,
      version: 1,
    }),
  ]);
  const centralUrl = await hub.listen({ host: "127.0.0.1", port: 0 });
  hubUp = true;
  function local() {
    const app = server(
      "http://" + host,
      "http://" + host,
      "http://" + host,
      false,
    );
    venue(app, {
      file: join(dir, "venue.db"),
      publicKey: keys.publicKey,
      joinCode: randomUUID(),
      packKey,
      bridgeToken,
      central: centralUrl,
      mediaDirectory: join(dir, "media"),
      secure: false,
    });
    return app;
  }
  edge = local();
  const edgeUrl = await edge.listen({ host, port: 0 });
  async function call(
    url: string,
    session = "",
    payload?: object,
    key = randomUUID(),
  ) {
    const send = () =>
      fetch(edgeUrl + url, {
        method: payload ? "POST" : "GET",
        headers: {
          cookie: session,
          connection: "close",
          "content-type": "application/json",
          "idempotency-key": key,
        },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
        signal: AbortSignal.timeout(6000),
      });
    let r: Response;
    try {
      r = await send();
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      await wait(150);
      r = await send();
    }
    const data = await r.json();
    assert.equal(r.status, 200, JSON.stringify(data));
    return { data, cookie: r.headers.get("set-cookie")?.split(";")[0] || "" };
  }
  const joinRole = async (id: string, role: string) =>
    (
      await call("/live/v1/join", "", {
        pass: issuePass(id, role, keys.privateKey, 3600000),
      })
    ).cookie;
  const operator = await joinRole("caller", "operator"),
    winner = await joinRole(buyer, "student"),
    other = await joinRole(guest, "student");
  let ready = false;
  for (let i = 0; i < 12 && !ready; i++) {
    ready =
      (await call("/live/v1/admin/state", operator)).data.pack === commitment;
    if (!ready) await wait(500);
  }
  assert.ok(ready, "Venue failed to download and verify signed show pack");
  const file = await readFile("public/programme/stage.webp");
  const { data: media } = await call("/live/v1/admin/assets", operator, {
    name: "Rehearsal stage",
    source: "Original programme illustration",
    data: file.toString("base64"),
  });
  const id = (
    await call("/live/v1/admin/rounds", operator, {
      mode: "poll",
      title: "WAN rehearsal",
      image: media.url,
      choices: ["A", "B"],
      duration: 1800,
    })
  ).data.id;
  const cue = (action: string, detail = {}) =>
    call("/live/v1/admin/cue", operator, { action, ...detail });
  await cue("open", { id });
  await hub.close();
  hubUp = false;
  console.log(
    "WAN cut for the disposable upstream; verified draw pack installed.",
  );
  const start = Date.now();
  let restarted = false,
    votes = 0;
  while (Date.now() - start < duration) {
    if (!restarted && Date.now() - start >= duration / 2) {
      await edge.close();
      edge = local();
      await edge.listen({ host, port: Number(new URL(edgeUrl).port) });
      const snapshot = (await call("/live/v1/state")).data;
      assert.equal(snapshot.round.state, "PAUSED");
      assert.equal(snapshot.round.count, 2);
      const image = await fetch(edgeUrl + snapshot.round.image);
      assert.equal(image.headers.get("content-type"), "image/webp");
      assert.ok((await image.arrayBuffer()).byteLength > 1000);
      console.log(
        "Recovered two accepted votes and served the cached scene image after venue restart.",
      );
      await cue("resume");
      restarted = true;
    }
    const key = randomUUID();
    await call("/live/v1/round/" + id + "/submit", winner, { value: 0 }, key);
    await call("/live/v1/round/" + id + "/submit", winner, { value: 0 }, key);
    await call("/live/v1/round/" + id + "/submit", other, { value: 1 });
    votes += 2;
    await wait(
      Math.min(
        15000,
        duration / 8,
        Math.max(1, duration - (Date.now() - start)),
      ),
    );
  }
  await cue("lock");
  await cue("reveal");
  await cue("award", { id: "top", callSeconds: 1 });
  assert.deepEqual(
    (await call("/live/v1/state")).data.round.result.counts,
    [1, 1],
  );
  assert.equal((await call("/live/v1/state")).data.award.number, "00000001");
  assert.equal((await call("/live/v1/me", winner)).data.wins.length, 1);
  assert.equal((await call("/live/v1/me", other)).data.wins.length, 0);
  await wait(1200);
  assert.ok(
    (await call("/live/v1/me", winner)).data.wins[0].call_until < Date.now(),
  );
  hub = central();
  await hub.listen({
    host: "127.0.0.1",
    port: Number(new URL(centralUrl).port),
  });
  hubUp = true;
  const final = (await call("/live/v1/state")).data.seq;
  let synced = 0;
  for (let i = 0; i < 40 && synced !== final; i++) {
    await wait(500);
    synced = Number(
      (await one(db, "SELECT max(seq) AS seq FROM venue_journal")).seq,
    );
  }
  assert.equal(synced, final);
  assert.equal(
    (
      await one(
        db,
        "SELECT count(*)::int AS n FROM outbox WHERE job_key='win:top'",
      )
    ).n,
    1,
  );
  console.log(
    JSON.stringify({
      passed: true,
      offline_ms: Date.now() - start,
      interface: host,
      restarted,
      preloaded_media_verified: true,
      requested_outage_ms: duration,
      acknowledged_revisions: votes,
      reconciled_seq: synced,
      scope:
        "Real HTTP on this Mac, controlled upstream loss, SQLite restart and PostgreSQL-compatible central journal",
    }),
  );
} finally {
  if (edge) await edge.close();
  if (hubUp) await hub.close();
  await db.close();
  await rm(dir, { recursive: true, force: true });
}

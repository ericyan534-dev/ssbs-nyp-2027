import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { server } from "../apps/api/runtime.ts";
import { venue } from "../apps/venue-node/live.ts";
import { sealPack } from "../packages/live-protocol/show-pack.ts";
import { issuePass } from "../packages/live-protocol/pass.ts";
import { chain, manifestHash } from "../packages/lottery-verifier/index.ts";
const { beacon } = JSON.parse(
  await readFile(
    new URL("../test-fixtures/quicknet-42-draw.json", import.meta.url),
    "utf8",
  ),
);
const nonce = randomBytes(32).toString("hex"),
  entries = ["00000001"],
  commitment = manifestHash(entries, nonce);
const slot = {
  id: "top",
  seq: 1,
  title: "Rehearsal award",
  tier: "TOP",
  mode: "LIVE",
};
const directory = await mkdtemp(join(tmpdir(), "nyp-outage-")),
  keys = generateKeyPairSync("ed25519", {
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  }),
  secret = randomBytes(32).toString("hex");
const app = server(
  "http://localhost",
  "http://localhost",
  "http://localhost",
  false,
);
venue(app, {
  file: join(directory, "venue.db"),
  publicKey: keys.publicKey,
  packKey: secret,
  joinCode: "rehearsal",
  secure: false,
});
let counter = 0;
async function post(path: string, data: any, session = "") {
  const r = await app.inject({
    method: "POST",
    url: path,
    payload: data,
    headers: { cookie: session, "idempotency-key": String(++counter) },
  });
  assert.equal(r.statusCode, 200, r.body);
  return r;
}
async function joinRole(id: string, role: string) {
  return (
    await post("/live/v1/join", {
      pass: issuePass(id, role, keys.privateKey, 3600000),
    })
  ).headers["set-cookie"]!.toString().split(";")[0];
}
try {
  const op = await joinRole("caller", "operator"),
    student = await joinRole("winner", "student"),
    other = await joinRole("other", "student");
  await post(
    "/live/v1/admin/show-pack",
    sealPack(
      {
        event: "nyp-2027",
        commitment,
        proof: {
          version: 1,
          nonce,
          entries,
          chain,
          beacon,
          total: 1,
          digest: commitment,
          round: beacon.round,
          slots: [slot],
          winners: [{ id: slot.id, number: entries[0] }],
        },
        slots: [
          {
            ...slot,
            number: "00000001",
            recipient: "winner",
          },
        ],
      },
      secret,
      keys.privateKey,
    ),
    op,
  );
  const id = (
    await post(
      "/live/v1/admin/rounds",
      {
        title: "Offline rehearsal",
        mode: "poll",
        choices: ["A", "B"],
        duration: 1800,
      },
      op,
    )
  ).json().id;
  await post("/live/v1/admin/cue", { action: "open", id }, op);
  const started = Date.now(),
    duration = 20 * 60000;
  console.log(
    "Started 20-minute isolated-node rehearsal. No central service or WAN path is available.",
  );
  while (Date.now() - started < duration) {
    await post(
      "/live/v1/round/" + id + "/submit",
      { value: counter % 2 },
      student,
    );
    assert.equal((await app.inject("/live/v1/state")).json().round.count, 1);
    await setTimeout(
      Math.min(30000, Math.max(1, duration - (Date.now() - started))),
    );
  }
  await post("/live/v1/admin/cue", { action: "lock" }, op);
  await post("/live/v1/admin/cue", { action: "reveal" }, op);
  await post(
    "/live/v1/admin/cue",
    { action: "award", id: "top", callSeconds: 1 },
    op,
  );
  assert.equal(
    (await app.inject("/live/v1/state")).json().award.number,
    "00000001",
  );
  const yours = (
    await app.inject({ url: "/live/v1/me", headers: { cookie: student } })
  ).json().wins;
  assert.equal(yours[0].id, "top");
  assert.deepEqual(
    (
      await app.inject({ url: "/live/v1/me", headers: { cookie: other } })
    ).json().wins,
    [],
  );
  await setTimeout(1100);
  assert.ok(yours[0].call_until < Date.now());
  console.log(
    JSON.stringify({
      passed: true,
      elapsed_ms: Date.now() - started,
      scope:
        "durable edge handler rehearsal without central service; physical network excluded",
    }),
  );
} finally {
  await app.close();
  await rm(directory, { recursive: true, force: true });
}

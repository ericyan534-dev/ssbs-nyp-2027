import assert from "node:assert/strict";
import http from "node:http";
import { networkInterfaces, tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { server } from "../apps/api/runtime.ts";
import { venue } from "../apps/venue-node/live.ts";
import { issuePass } from "../packages/live-protocol/pass.ts";

// Only the disposable service started below can receive rehearsal traffic.
const host = Object.values(networkInterfaces())
  .flat()
  .find(
    (v) => v?.family === "IPv4" && v.address === process.argv[2],
  )?.address;
if (!host)
  throw Error("Supply the IPv4 address of a current local network interface.");
const dir = await mkdtemp(join(tmpdir(), "nyp-sockets-")),
  file = join(dir, "venue.sqlite"),
  code = randomUUID();
const keys = generateKeyPairSync("ed25519", {
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const origin = "http://" + host,
  app = server(origin, origin, origin, false);
venue(app, { file, publicKey: keys.publicKey, joinCode: code, secure: false });
const endpoint = await app.listen({ host, port: 0 });
// Only vote traffic traverses the optional fault injector. Every tenth response is
// cut after the venue has accepted the vote, so the phone must retry the same key.
const degraded = process.argv.includes("--degraded");
const dropped = new Set<string>();
const relay = degraded
  ? http.createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        await delay(90);
        const result = await fetch(endpoint + req.url, {
          method: "POST",
          body: Buffer.concat(chunks),
          headers: {
            "content-type": "application/json",
            cookie: String(req.headers.cookie || ""),
            "idempotency-key": String(req.headers["idempotency-key"] || ""),
          },
        });
        const body = await result.text(),
          key = String(req.headers["idempotency-key"]);
        if (req.headers["x-rehearsal-drop"] === "yes" && !dropped.has(key)) {
          dropped.add(key);
          res.destroy();
          return;
        }
        res.writeHead(result.status, { "content-type": "application/json" });
        res.end(body);
      } catch {
        res.destroy();
      }
    })
  : null;
if (relay) await new Promise<void>((done) => relay.listen(0, host, done));
const relayAddress = relay?.address();
const voteOrigin =
  relayAddress && typeof relayAddress === "object"
    ? "http://" + host + ":" + relayAddress.port
    : endpoint;
const streams: http.ClientRequest[] = [];
async function post(
  path: string,
  payload: object,
  session = "",
  key = randomUUID(),
  loseReply = false,
) {
  const r = await fetch(
    (path.endsWith("/submit") ? voteOrigin : endpoint) + path,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: session,
        "idempotency-key": key,
        ...(loseReply ? { "x-rehearsal-drop": "yes" } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!r.ok) throw Error(path + " " + r.status + " " + (await r.text()));
  return {
    body: await r.json(),
    cookie: r.headers.get("set-cookie")?.split(";")[0] || "",
  };
}
const pct = (values: number[]) =>
  Math.round(values.sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1]);
let observing = false;
const arrival: number[] = [];
function spectator() {
  return new Promise<void>((resolve, reject) => {
    const request = http.get(
      endpoint + "/live/v1/events",
      { agent: false },
      (res) => {
        if (res.statusCode !== 200) {
          reject(Error("SSE returned " + res.statusCode));
          return;
        }
        let text = "",
          measured = false;
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          text += chunk;
          let end;
          while ((end = text.indexOf("\n\n")) >= 0) {
            const frame = text.slice(0, end);
            text = text.slice(end + 2);
            const data = frame
              .split("\n")
              .find((line) => line.startsWith("data: "));
            if (!data) continue;
            const snapshot = JSON.parse(data.slice(6));
            resolve();
            if (observing && !measured && snapshot.scene === "slate") {
              arrival.push(performance.now());
              measured = true;
            }
          }
        });
      },
    );
    streams.push(request);
    request.on("error", reject);
  });
}
try {
  const op = (
    await post("/live/v1/join", {
      pass: issuePass("rehearsal-op", "operator", keys.privateKey, 3600000),
    })
  ).cookie;
  const id = (
    await post(
      "/live/v1/admin/rounds",
      {
        mode: "poll",
        title: "Current-network rehearsal",
        choices: ["A", "B"],
        duration: 300,
      },
      op,
    )
  ).body.id;
  const guests: string[] = [];
  for (let n = 0; n < 600; n += 30)
    guests.push(
      ...(await Promise.all(
        Array.from(
          { length: 30 },
          async () => (await post("/live/v1/join", { code })).cookie,
        ),
      )),
    );
  for (let n = 0; n < 1000; n += 50)
    await Promise.all(Array.from({ length: 50 }, spectator));
  await post("/live/v1/admin/cue", { action: "open", id }, op);
  const start = performance.now(),
    latency: number[] = [],
    requests: Promise<void>[] = [];
  for (let i = 0; i < 2000; i++) {
    const due = start + i * 5;
    await delay(Math.max(0, due - performance.now()));
    requests.push(
      (async () => {
        const at = performance.now();
        const key = randomUUID(),
          loseReply = degraded && i % 10 === 0;
        const send = () =>
          post(
            "/live/v1/round/" + id + "/submit",
            { value: i % 2 },
            guests[i % 600],
            key,
            loseReply,
          );
        let response;
        try {
          response = await send();
        } catch (error) {
          if (!loseReply || !(error instanceof TypeError)) throw error;
          await delay(50);
          response = await send();
        }
        assert.equal(response.body.status, "ACCEPTED");
        latency.push(performance.now() - at);
      })(),
    );
  }
  await Promise.all(requests);
  const elapsed = performance.now() - start;
  await post("/live/v1/admin/cue", { action: "lock" }, op);
  await post("/live/v1/admin/cue", { action: "reveal" }, op);
  const state = await (await fetch(endpoint + "/live/v1/state")).json();
  assert.deepEqual(state.round.result.counts, [300, 300]);
  // A separate change is measured from issue time to a snapshot on every SSE connection.
  observing = true;
  const cueStart = performance.now();
  await post("/live/v1/admin/cue", { action: "slate" }, op);
  for (let i = 0; i < 150 && arrival.length < 1000; i++) await delay(20);
  assert.equal(arrival.length, 1000);
  const voteP95 = pct(latency),
    cueP95 = pct(arrival.map((at) => at - cueStart));
  console.log(
    JSON.stringify({
      host,
      spectators: streams.length,
      participants: guests.length,
      acknowledged: latency.length,
      submission_window_ms: Math.round(elapsed),
      vote_p95_ms: voteP95,
      cue_p95_ms: cueP95,
      final_counts: state.round.result.counts,
      deliberately_lost_responses: dropped.size,
      injected_one_way_delay_ms: degraded ? 90 : 0,
      transport:
        "HTTP and SSE on the current interface; clients run on this Mac",
    }),
  );
  assert.equal(dropped.size, degraded ? 200 : 0);
  assert.ok(voteP95 <= 2000 && cueP95 <= 250, "Venue latency target missed");
} finally {
  for (const s of streams) s.destroy();
  if (relay) await new Promise<void>((done) => relay.close(() => done()));
  await app.close();
  await rm(dir, { recursive: true, force: true });
}

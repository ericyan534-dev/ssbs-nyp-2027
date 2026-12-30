// Run inside the isolated Linux loopback netem namespace described in the acceptance report.
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { server } from "../apps/api/runtime.ts";
import { venue } from "../apps/venue-node/live.ts";
import { issuePass } from "../packages/live-protocol/pass.ts";
const keys = generateKeyPairSync("ed25519", {
  privateKeyEncoding: { format: "pem", type: "pkcs8" },
  publicKeyEncoding: { format: "pem", type: "spki" },
});
const app = server(
  "http://localhost",
  "http://localhost",
  "http://localhost",
  false,
);
const station = venue(app, {
  file: ":memory:",
  joinCode: "2027",
  publicKey: keys.publicKey,
  secure: false,
});
try {
  const origin = await app.listen({ host: "127.0.0.1", port: 0 });
  const local = (path: string, payload: any, cookie = "") =>
    app.inject({
      method: "POST",
      url: "/live/v1/" + path,
      payload,
      headers: { cookie, "idempotency-key": randomUUID() },
    });
  const op = String(
    (
      await local("join", {
        pass: issuePass("op", "operator", keys.privateKey, 180000),
      })
    ).headers["set-cookie"],
  ).split(";")[0];
  const guest = String(
    (await local("join", { code: "2027" })).headers["set-cookie"],
  ).split(";")[0];
  const id = (
    await local(
      "admin/rounds",
      {
        mode: "poll",
        title: "Degraded mobile path",
        choices: ["A", "B"],
        duration: 180,
      },
      op,
    )
  ).json().id;
  await local("admin/cue", { action: "open", id }, op);
  const timings: number[] = [];
  async function send(key: string, value: number) {
    const started = performance.now(),
      response = await fetch(origin + "/live/v1/round/" + id + "/submit", {
        method: "POST",
        body: JSON.stringify({ value }),
        headers: {
          "content-type": "application/json",
          cookie: guest,
          "idempotency-key": key,
        },
        signal: AbortSignal.timeout(25000),
      });
    const body = await response.json();
    timings.push(performance.now() - started);
    return { status: response.status, body };
  }
  for (let wave = 0; wave < 3; wave++) {
    const keys = Array.from({ length: 4 }, () => randomUUID());
    const messages = await Promise.all(
      keys.flatMap((key, i) => [send(key, i % 2), send(key, i % 2)]),
    );
    assert.ok(
      messages.every((m) => m.status === 200 && m.body.status === "ACCEPTED"),
    );
  }
  assert.equal((await send(randomUUID(), 1)).status, 200);
  await local("admin/cue", { action: "lock" }, op);
  assert.equal((await send(randomUUID(), 0)).status, 409);
  await local("admin/cue", { action: "reveal" }, op);
  const state = await (await fetch(origin + "/live/v1/state")).json();
  assert.deepEqual(state.round.result.counts, [0, 1]);
  assert.equal(
    station.db
      .prepare("SELECT count(*) AS n FROM journal WHERE type='vote.accepted'")
      .get()!.n,
    13,
  );
  timings.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      http_requests: 26,
      acknowledgements: 25,
      accepted_distinct_revisions: 13,
      late_refusals: 1,
      final_tally: state.round.result.counts,
      p95_ms: Math.round(timings[Math.ceil(0.95 * timings.length) - 1]),
    }),
  );
} finally {
  await app.close();
}

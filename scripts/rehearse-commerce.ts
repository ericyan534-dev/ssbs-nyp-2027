import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { database } from "../apps/api/db.ts";
import { createApp } from "../apps/api/app.ts";
import { hash } from "../apps/api/auth.ts";
import { settle } from "../apps/api/commerce.ts";

// A separate scratch database is created and removed, even when the test fails.
const connection = new URL(
  process.env.NYP_REHEARSAL_DATABASE_URL || "postgresql://localhost/postgres",
);
if (!["localhost", "127.0.0.1", "[::1]"].includes(connection.hostname))
  throw Error("Use a local PostgreSQL test server.");
const maintenance = new pg.Client({ connectionString: connection.href });
const scratch = "nyp_qa_" + randomUUID().replaceAll("-", "");
await maintenance.connect();
try {
  await maintenance.query("CREATE DATABASE " + scratch);
  connection.pathname = "/" + scratch;
  const db = await database(connection.href);
  const { app } = await createApp({ db, env: {}, venueFile: ":memory:" });
  try {
    const origin = await app.listen({ host: "127.0.0.1", port: 0 });
    const buyers = Array.from({ length: 100 }, (_, i) => ({
      id: randomUUID(),
      username: "buyer_" + i,
      token: randomUUID(),
    }));
    await db.transaction(async (tx) => {
      await tx.query("UPDATE event SET phase='OPEN',cutoff=$1", [
        Date.now() + 3600000,
      ]);
      for (const b of buyers) {
        await tx.query(
          "INSERT INTO people(id,username,realm,role,password_hash,profile) VALUES($1,$2,'student','student','fixture',$3)",
          [
            b.id,
            b.username,
            JSON.stringify({
              email: b.username + "@example.test",
              className: "QA",
              realName: "Load fixture",
            }),
          ],
        );
        await tx.query("INSERT INTO sessions VALUES($1,$2,$3,$4)", [
          hash(b.token),
          b.id,
          Date.now() + 3600000,
          Date.now(),
        ]);
      }
    });
    async function wave(
      label: string,
      run: (buyer: (typeof buyers)[number], index: number) => Promise<void>,
    ) {
      const times: number[] = [];
      await Promise.all(
        buyers.map(async (b, i) => {
          const start = performance.now();
          await run(b, i);
          times.push(performance.now() - start);
        }),
      );
      times.sort((a, b) => a - b);
      const p95 = Math.ceil(times[94]);
      console.log(
        JSON.stringify({
          operation: label,
          simultaneous: buyers.length,
          p50_ms: Math.ceil(times[49]),
          p95_ms: p95,
          p99_ms: Math.ceil(times[98]),
        }),
      );
      assert.ok(p95 <= 500, label + " p95 exceeded 500 ms");
    }
    async function request(
      b: (typeof buyers)[number],
      path: string,
      payload?: object,
      key?: string,
    ) {
      const headers: Record<string, string> = {
        cookie: "nyp_student=" + b.token,
      };
      if (payload) headers["content-type"] = "application/json";
      if (key) headers["idempotency-key"] = key;
      const r = await fetch(origin + path, {
        method: payload ? "POST" : "GET",
        headers,
        body: payload ? JSON.stringify(payload) : undefined,
      });
      const body = await r.json();
      assert.equal(r.status, 200, JSON.stringify(body));
      return body;
    }
    const ids: string[] = [],
      body = { packageId: "520", quantity: 1, provider: "sandbox" };
    await wave("programme", async (b) => {
      assert.ok((await request(b, "/api/v1/programme")).packages.length);
    });
    await wave("save order", async (b, i) => {
      ids[i] = (await request(b, "/api/v1/orders", body, b.id)).id;
    });
    await wave("retry same order", async (b, i) => {
      assert.equal((await request(b, "/api/v1/orders", body, b.id)).id, ids[i]);
    });
    await wave("local payment and issuance", async (b, i) => {
      await request(b, "/api/v1/orders/" + ids[i] + "/pay", {});
    });
    await wave("personal tickets", async (b) => {
      const tickets = await request(b, "/api/v1/me/tickets");
      assert.equal(tickets.length, 1);
      assert.equal(tickets[0].entries, 80);
      assert.equal(tickets[0].last - tickets[0].first + 1, 80);
      assert.equal(tickets[0].status, "ENTRIES_ISSUED");
    });
    const counts = (
      await db.query(
        "SELECT (SELECT count(*) FROM entries)::int AS entries, (SELECT count(*) FROM orders)::int AS orders, (SELECT count(*) FROM payments)::int AS payments, (SELECT count(*) FROM outbox)::int AS receipts",
      )
    ).rows[0];
    assert.deepEqual(counts, {
      entries: 8000,
      orders: 100,
      payments: 100,
      receipts: 100,
    });
    console.log(JSON.stringify(counts));
    assert.equal(
      (await db.query("SELECT count(*)::int AS count FROM audit WHERE action='tickets.issued'")).rows[0].count,
      counts.orders,
    );

    // Concurrent current and legacy allocators must not overlap, even on rollback.
    const rollback = new Error("intentional rollback");
    const ranges = await Promise.all(buyers.slice(0, 20).map(async (buyer, i) => {
      const count = i % 2 ? 1 : 7;
      let first = 0;
      await assert.rejects(db.transaction(async (tx) => {
        const reserved = count === 1
          ? await tx.query("INSERT INTO entries(order_id,user_id) VALUES($1,$2) RETURNING id", [ids[i], buyer.id])
          : await tx.query("SELECT reserve_entry_range($1) AS id", [count]);
        first = reserved.rows[0].id;
        throw rollback;
      }), error => error === rollback);
      return { first, last: first + count - 1 };
    }));
    ranges.sort((a, b) => a.first - b.first);
    assert.ok(ranges[0].first > counts.entries);
    for (let i = 1; i < ranges.length; i++) assert.ok(ranges[i].first > ranges[i - 1].last);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM entries")).rows[0].n, 8000);

    // The same provider transaction cannot settle different orders concurrently.
    const [a,b] = await Promise.all(buyers.slice(0,2).map(buyer =>
      request(buyer, "/api/v1/orders", body, randomUUID())));
    const collision = await Promise.allSettled([a,b].map(o =>
      settle(db, "sandbox", o.id, "same-provider-transaction", 52000)));
    assert.equal(collision.filter(r => r.status === "fulfilled").length, 1);
    assert.equal(collision.filter(r => r.status === "rejected" && r.reason.statusCode === 409).length, 1);
    const winner = collision[0].status === "fulfilled" ? a : b;
    const loser = winner === a ? b : a;
    const range = (await db.query("SELECT min(id) AS first,max(id) AS last FROM entries WHERE order_id=$1", [winner.id])).rows[0];
    assert.ok(range.first > ranges[ranges.length - 1].last);
    assert.equal(range.last - range.first + 1, 80);
    assert.equal(await settle(db, "sandbox", winner.id, "same-provider-transaction", 52000), "ENTRIES_ISSUED");
    await db.query("UPDATE event SET phase='FROZEN' WHERE id=1");
    assert.equal(await settle(db, "sandbox", loser.id, "late-after-freeze", 52000), "REVIEW_REQUIRED");
    assert.equal((await db.query("SELECT count(*)::int AS n FROM entries")).rows[0].n, 8080);
    console.log("Verified non-overlapping allocations, rollback, conflicting and duplicate callbacks, and frozen-pool review.");
  } finally {
    await app.close();
  }
} finally {
  await maintenance.query(
    "DROP DATABASE IF EXISTS " + scratch,
  );
  await maintenance.end();
}

import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../apps/api/app.ts";
import { database } from "../apps/api/db.ts";
import { hash, token } from "../apps/api/auth.ts";

test("publishing prize stages is public, sequential and idempotent and opens the regular round", async () => {
  const { app, db } = await createApp({ db: await database(), env: { COMPLIMENTARY_TICKETS: "true" }, venueFile: ":memory:" });
  try {
    const secret = token(), id = randomUUID(), now = Date.now();
    await db.query("INSERT INTO people(id,username,realm,role,password_hash) VALUES($1,'stage-editor','staff','admin','unused')", [id]);
    await db.query("INSERT INTO sessions(digest,user_id,expires,authenticated) VALUES($1,$2,$3,$4)", [hash(secret), id, now+60000, now]);
    const publish = (payload: object, cookie = "nyp_staff=" + secret) =>
      app.inject({ method: "POST", url: "/api/v1/admin/grand-prize", headers: { cookie }, payload });
    const publicState = async () => (await app.inject("/api/v1/programme")).json().grandPrize;
    assert.deepEqual(await publicState(), {stage: 0, category: null, round: "upcoming", progressPercent: 0});
    assert.equal((await publish({stage: 2}, "")).statusCode, 401);
    assert.equal((await publish({stage: 2})).statusCode, 409);
    assert.equal((await publish({stage: 1})).statusCode, 400);
    const start = {stage: 1, categoryZh:"门票", categoryEn:"Tickets"};
    assert.equal((await publish(start)).statusCode, 200);
    assert.equal((await publish({...start,categoryEn:"Elsewhere"})).statusCode, 409);
    assert.equal((await publicState()).round, "earlyBird");
    for (const res of await Promise.all([publish({stage:2}),publish({stage:2})])) assert.equal(res.statusCode,200);
    assert.equal((await publish({stage:4})).statusCode,409);
    assert.equal((await publish({stage:3})).statusCode,200);
    assert.equal((await publish({stage:4})).statusCode,200);
    assert.deepEqual(await publicState(), {stage:4,category:{zh:"门票",en:"Tickets"},round:"regular",progressPercent:100});
    assert.equal((await publish({stage:3})).statusCode,409);
    assert.equal((await db.query("SELECT id FROM audit WHERE action='grand_prize.advanced'")).rows.length,4);
  } finally { await app.close(); }
});

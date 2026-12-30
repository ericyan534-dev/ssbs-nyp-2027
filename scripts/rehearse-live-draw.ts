import {awardSlots,breakAfter} from "../packages/awards/lineup.ts";
import {processMail} from "../apps/worker/mail.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { createApp } from "../apps/api/app.ts";
import { passwordHash, totp, hash } from "../apps/api/auth.ts";
import { settle } from "../apps/api/commerce.ts";
import { database } from "../apps/api/db.ts";
import { chain, currentRound, roundTime, verifyProof } from "../packages/lottery-verifier/index.ts";

// The rehearsal creates its own database on a loopback-only test PostgreSQL server.
// It never connects to a production app, worker, student account or merchant.
process.env.NODE_ENV = "production";
const uri = new URL(process.env.NYP_REHEARSAL_DATABASE_URL || "postgresql://postgres@127.0.0.1/postgres");
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(uri.hostname));
assert.equal(uri.pathname, "/postgres");
if (!process.argv[2]) throw Error("Supply an empty directory for the public rehearsal evidence.");
const output = resolve(process.argv[2]);
await mkdir(output, { recursive: true });
const save = (name: string, data: unknown) =>
  writeFile(join(output, name), JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
const capacity = process.argv.includes("--capacity");
const scratch = "draw_qa_" + randomUUID().replaceAll("-", "");
const keys = await mkdtemp(join(tmpdir(), "ssbs-draw-"));
const maintenance = new pg.Client({ connectionString: uri.href });
await maintenance.connect();
try {
  await maintenance.query("CREATE DATABASE " + scratch);
  uri.pathname = "/" + scratch;
  execFileSync(process.execPath, [
    "infrastructure/production/node_modules/prisma/build/index.js", "migrate", "deploy",
    "--schema=infrastructure/production/prisma/schema.prisma",
  ], { env: { ...process.env, DATABASE_URL: uri.href }, stdio: "pipe" });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519", {
    privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" },
  });
  await writeFile(join(keys, "private.pem"), privateKey, { mode: 0o600 });
  await writeFile(join(keys, "public.pem"), publicKey);
  const db = await database(uri.href);
  const { app } = await createApp({ db, env: {
    NODE_ENV: "production", DATABASE_URL: uri.href, PUBLIC_ORIGIN: "https://event.invalid",
    ADMIN_ORIGIN: "https://staff.invalid", VENUE_ORIGIN: "https://venue.invalid",
    EVENT_SIGNING_KEY_FILE: join(keys, "private.pem"), EVENT_PUBLIC_KEY_FILE: join(keys, "public.pem"),
    MEDIA_DIR: keys,
  }});
  try {
    const origin = await app.listen({ host: "127.0.0.1", port: 0 });
    async function call(path: string, body?: object, cookie?: string, expected = 200) {
      const host = path.startsWith("/api/v1/admin/") ? "staff.invalid" : "event.invalid";
      const result = await new Promise<{ status: number; json: any; cookie?: string }>((yes, no) => {
        const req = request(origin + path, {
          method: body ? "POST" : "GET",
          headers: { host, "content-type": "application/json", origin: "https://" + host, ...(cookie ? { cookie } : {}) },
        }, (res) => {
          let text = "";
          res.setEncoding("utf8").on("data", (part) => { text += part; }).on("error", no).on("end", () => {
            try { yes({ status: res.statusCode!, json: JSON.parse(text), cookie: res.headers["set-cookie"]?.[0]?.split(";")[0] }); }
            catch (error) { no(error); }
          });
        });
        req.on("error", no).end(body ? JSON.stringify(body) : undefined);
      });
      if(result.status !== expected) assert.fail(path + " " + result.status + " " + JSON.stringify(result.json).slice(0,160));
      return result;
    }
    async function administrator(name: string) {
      const password = randomBytes(24).toString("hex");
      const secret = [...randomBytes(32)].map(b => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[b % 32]).join("");
      await db.query("INSERT INTO people(id,username,password_hash,role,totp,realm) VALUES($1,$2,$3,'admin',$4,'staff')",
        [randomUUID(), name, await passwordHash(password), secret]);
      const session = await call("/api/v1/admin/auth/login", { username: name, password, code: totp(secret, Math.floor(Date.now() / 30000)) });
      assert.ok(session.cookie);
      return session.cookie;
    }
    const a = await administrator("rehearsal_a"), b = await administrator("rehearsal_b");
    const action = (name: string, body = {}, cookie = a, status = 200) => call("/api/v1/admin/event/" + name, body, cookie, status);
    const publicProof = async () => (await call("/api/v1/draw/proof")).json;
    const screen=async()=>(await call("/api/v1/admin/draw-screen",undefined,a)).json;
    await call("/api/v1/admin/draw-screen",undefined,undefined,401);
    if(capacity) for (const slot of awardSlots) await call("/api/v1/admin/slots",slot,a);
    else for (let i = 0; i < 2; i++)
      await call("/api/v1/admin/slots", { id: "rehearsal-" + i, seq: i + 1, title: i ? "Rehearsal deferred prize" : "Rehearsal stage prize",
        tier: i === 0 ? "FIRST" : "SPECIAL", mode: i === 0 ? "LIVE" : "POST_EVENT" }, a);
    await action("open", { cutoff: Date.now() + 3600000 });
    const buyers = capacity ? 300 : 2;
    for (let i=0;i<buyers;i++) {
      const buyer=randomUUID(), fixture="fixture-"+i, profile=JSON.stringify({email:fixture+"@example.invalid",realName:"Guest "+i,className:"10-A"});
      await db.query("INSERT INTO people(id,username,password_hash,realm,role) VALUES($1,$2,'unused','student','student')", [buyer,fixture]);
      await db.query("INSERT INTO orders(id,user_id,request_key,package_id,package_name,quantity,fen,entries,profile,provider,status,created) VALUES($1,$2,$1,'520','Rehearsal',1,52000,80,$3,'fixture','AWAITING_PAYMENT',$4)", [fixture,buyer,profile,Date.now()]);
      await settle(db, "fixture", fixture, fixture, 52000, "https://event.invalid");
    }
    const excluded=capacity?676:0;
    if(capacity) {
      await db.query("UPDATE entries SET eligible=false WHERE id<=$1",[excluded]);
      assert.equal((await screen()).total,buyers*80-excluded);
      assert.equal((await screen()).matches,true);
      await db.query("UPDATE outbox SET due=$1 WHERE template_kind='receipt'",[Date.now()+3600000]);
      await action("draw",{},a,409);
    }
    await action("close");
    // More tickets than slots is insufficient if they all belong to one buyer.
    await db.query("UPDATE entries SET eligible=false WHERE id>=$1", [excluded+12]);
    await action("freeze", {round:currentRound(Date.now())+10}, a, 409);
    await db.query("UPDATE entries SET eligible=true WHERE id>$1", [excluded]);
    const round = currentRound(Date.now()) + 10;
    const params = { round };
    assert.equal((await action("freeze", params)).json.ok, true);
    await action("freeze", params, a, 409);
    await action("freeze", {round:round+1}, b, 409);
    const frozen = await publicProof();
    assert.equal(frozen.phase, "FROZEN");
    assert.equal(frozen.version,2);
    assert.match(frozen.duplicatePolicy,/One prize per buyer/);
    assert(!("buyerRows" in frozen || "buyerHashes" in frozen || "buyerChecks" in frozen));
    assert.equal(frozen.total, buyers * 80-excluded);
    assert.equal(frozen.round, round);
    assert.equal(frozen.roundAt, roundTime(round));
    for (const key of ["nonce", "entries", "winners"]) assert.equal(frozen[key], undefined);
    await save("frozen.json", frozen);
    const archivedAt = Date.now();
    assert.ok(currentRound(archivedAt) < round, "commitment must be archived before the selected beacon round");
    console.log("Archived freeze before Quicknet round", round, frozen.digest);
    // Quicknet round 1 was scheduled at genesis; subsequent rounds are three seconds apart.
    const scheduledAt = roundTime(round);
    await delay(Math.max(0, scheduledAt + 1200 - Date.now()));
    await action("draw");
    await action("draw", {}, a, 409);
    const drawn = await publicProof();
    assert.equal(drawn.beacon.round, round);
    for (const key of ["nonce", "entries", "winners"]) assert.equal(drawn[key], undefined);
    await action("publish", {}, a, 409);
    if(!capacity)await action("reveal", { slot: "rehearsal-0" });
    else {
      assert.deepEqual(frozen.slots,awardSlots);
      assert.equal((await screen()).winner,undefined);
      assert.equal((await screen()).mail.queued,breakAfter);
      assert.equal((await call("/api/v1/results")).json.length,0);
      const sink={MAIL_CAPTURE_DIR:join(keys,"mail")};
      // A simulated provider outage exercises the real retry code without any outbound mail.
      await processMail(db,{NODE_ENV:"production"});
      assert.equal((await screen()).mail.problems,1);
      await db.query("UPDATE outbox SET due=$1 WHERE template_kind='winner'",[Date.now()]);
      const sessions=new Map<string,string>();
      const jobs:any[]=[];
      async function checkBatch(offset:number,count:number){
      await Promise.all(Array.from({length:4},async()=>{while(await processMail(db,sink)) { /* drain */ }}));
      const {rows:batch}=await db.query(`SELECT m.id,m.owner_id,m.attempts,s.id AS slot_id,s.title,s.winner,s.claim_key,o.profile,o.user_id FROM slots s
        JOIN entries t ON s.winner=t.id JOIN orders o ON o.id=t.order_id JOIN outbox m ON m.job_key='win:'||s.id
        WHERE m.delivered IS NOT NULL ORDER BY s.seq OFFSET $1`,[offset]);
      assert.equal(batch.length,count);
      jobs.push(...batch);
      for(const job of batch){
        const message=JSON.parse(await readFile(join(keys,"mail",job.id+".json"),"utf8"));
        assert.equal(job.owner_id,job.user_id);assert.equal(message.to,job.profile.email);
        assert(message.text.includes(String(job.winner).padStart(8,"0")));
        assert(message.text.includes(job.title));assert(message.text.includes("https://event.invalid/claims"));
        assert(!message.text.includes(job.claim_key));
        // Disposable student sessions exercise live alerts, personal claims and redemption.
        const session=randomUUID();
        await db.query("INSERT INTO sessions VALUES($1,$2,$3,$4)",[hash(session),job.user_id,Date.now()+60000,Date.now()]);
        const cookie="nyp_student="+session;
        sessions.set(job.slot_id,cookie);
        const mine=(await call("/api/v1/me/claims",undefined,cookie)).json;
        assert(mine.some((c:any)=>c.id===job.slot_id && (c.revealed ? c.claim_key===job.claim_key : c.claim_key===null) && c.number===String(job.winner).padStart(8,"0")));
        const stream=await fetch(origin+"/api/v1/me/events",{headers:{cookie},signal:AbortSignal.timeout(5000)});
        assert.equal(stream.status,200);
        const reader=stream.body!.getReader();
        let text="";
        while(!text.includes(": heartbeat")){
          const part=await reader.read(); if(part.done)break;
          text+=new TextDecoder().decode(part.value);
        }
        await reader.cancel();
        assert(text.includes("event: lottery.winner_revealed") && text.includes("id: "+job.slot_id+"\n"));
        assert(!text.includes(job.claim_key));
      }
      }
      await checkBatch(0,breakAfter);
      assert.deepEqual((await screen()).mail,{queued:6,accepted:6,problems:0});
      assert.equal((await screen()).winner,undefined);
      const withheld=await db.query("SELECT t.user_id FROM entries t JOIN slots s ON s.winner=t.id WHERE s.seq>$1",[breakAfter]);
      assert.equal(withheld.rows.length,4);
      const hidden:string[]=[];
      for(const row of withheld.rows){
        const test=randomUUID();
        await db.query("INSERT INTO sessions VALUES($1,$2,$3,$4)",[hash(test),row.user_id,Date.now()+120000,Date.now()]);
        hidden.push("nyp_student="+test);
        assert.deepEqual((await call("/api/v1/me/claims",undefined,hidden.at(-1)!)).json,[]);
      }
      console.log("Special Awards released six alerts and emails. The other four are hidden.");
      await action("interlude",{},a,409);
      await action("reveal",{slot:awardSlots[1].id},a,409);
      for (const [i,slot] of awardSlots.entries()){
        if(i===breakAfter){
          await action("reveal",{slot:slot.id},a,409);
          await action("interlude");
          await action("interlude",{},a,409);
          const slide=await screen();
          assert.equal(slide.interlude,true);
          assert.equal(slide.winner,undefined);
          assert.equal(slide.mail.queued,breakAfter);
          for(const cookie of hidden)assert.deepEqual((await call("/api/v1/me/claims",undefined,cookie)).json,[]);
        }
        const simultaneous=await Promise.all([a,b].map(async cookie=>{
          const result=await app.inject({method:"POST",url:"/api/v1/admin/event/reveal",
            headers:{host:"staff.invalid",origin:"https://staff.invalid",cookie},payload:{slot:slot.id,callSeconds:120}});
          return result.statusCode;
        }));
        assert.deepEqual(simultaneous.sort(),[200,409]);
        const slide=await screen();
        assert.equal(slide.index,i);assert(!slide.interlude);assert(slide.winner.name);assert(slide.winner.room);
        const results=(await call("/api/v1/results")).json;
        assert.equal(results.length,i+1);
        assert.equal(results[i].number,slide.winner.number);
        assert(!JSON.stringify(results).includes("Guest "));
        assert.equal(slide.mail.queued,i<breakAfter?breakAfter:awardSlots.length);
        if(i===breakAfter)await checkBatch(breakAfter,4);
        assert(Number(slide.winner.number)>excluded);
      }
      assert.equal(jobs.length,10);assert.equal(new Set(jobs.map(j=>j.user_id)).size,10);
      assert.equal(jobs.filter(j=>j.attempts===2).length,1);
      for(const job of jobs){
        const mine=(await call("/api/v1/me/claims",undefined,sessions.get(job.slot_id)!)).json;
        assert(mine.some((c:any)=>c.id===job.slot_id && c.claim_key===job.claim_key && c.revealed));
        await call("/api/v1/admin/claims/redeem",{credential:job.claim_key},a);
        await call("/api/v1/admin/claims/redeem",{credential:job.claim_key},a,409);
      }
      assert.equal(await processMail(db,sink),false);
      assert.deepEqual((await screen()).mail,{queued:10,accepted:10,problems:0});
      await save("delivery.json",{distinctWinners:new Set(jobs.map(job=>job.user_id)).size,localCapture:true,recipientAndTicketMatches:jobs.length,successfulRetries:1, matchedLiveNotifications:jobs.length, verifiedClaims:jobs.length, rejectedRepeatClaims:jobs.length,
        appAlertsBeforeFirstReveal:breakAfter,emailsCapturedBeforeFirstReveal:breakAfter,grandAlertsAtStart:jobs.length-breakAfter,publicResultsBeforeFirstReveal:0,duplicateRevealsRejected:10,extraEmails:0,excluded,issued:buyers*80});
    }
    assert.equal((await action("publish")).json.pending, true);
    await action("publish", {}, a, 409);
    await action("publish", {}, b);
    const proof = await publicProof();
    assert.equal(proof.phase, "PUBLISHED");
    assert.ok(verifyProof(proof, frozen));
    assert.equal(proof.version,2);
    assert.equal("buyerRows" in proof,false);
    assert.equal(new Set(proof.buyerChecks.map((v:string)=>v.slice(0,64))).size, proof.slots.length);
    assert.equal(verifyProof({...proof,buyerChecks:proof.buyerChecks.slice(1)},frozen),false);
    assert.equal(verifyProof({...proof,buyerHashes:[...proof.buyerHashes].reverse()},frozen),false);
    assert.equal((await db.query("SELECT count(DISTINCT t.user_id)::int AS n FROM entries t JOIN slots s ON t.id=s.winner")).rows[0].n,proof.slots.length);
    if(capacity)assert(proof.entries.every((n:string)=>Number(n)>excluded));
    assert.equal(verifyProof(proof, { ...frozen, round: round + 1 }), false);
    assert.equal(verifyProof({ ...proof, beacon: { ...proof.beacon, randomness: "00".repeat(32) } }, frozen), false);
    assert.equal(verifyProof({ ...proof, winners: [...proof.winners].reverse() }, frozen), false);
    await save("published.json", proof);
    await save("observation.json", { rehearsal: true, archivedAt: new Date(archivedAt).toISOString(),
      roundScheduledAt: new Date(scheduledAt).toISOString(), verifiedAt: new Date().toISOString(),
      eligibleEntries: proof.total, assignedSlots: proof.winners.length, round, chain, digest: frozen.digest });
    const archived = JSON.parse(await readFile(join(output, "frozen.json"), "utf8"));
    assert.ok(verifyProof(proof, archived));
    assert.equal(new Set(proof.winners.map((w:any)=>w.number)).size, capacity ? awardSlots.length : 2);
    if(capacity){
      const {wave} = await import("./capacity/metrics.mjs");
      await wave("published proof",async()=>{
        const view=await publicProof();
        assert.equal(view.total,proof.total);
        assert.equal(view.winners.length,awardSlots.length);
      });
    }
    console.log("Verified live beacon and",proof.winners.length,"synthetic awards. Altered round, beacon and assignments rejected.");
  } finally { app.server.closeAllConnections(); await app.close(); }
} finally {
  await maintenance.query("DROP DATABASE IF EXISTS " + scratch + " WITH (FORCE)");
  await maintenance.end();
  await rm(keys, { recursive: true, force: true });
}

import pg from "pg";
import { database } from "../api/db.ts";
import { processMail } from "./mail.ts";
import { scheduleMail } from "../../infrastructure/production/services.ts";
import { setTimeout } from "node:timers/promises";
if (!process.env.DATABASE_URL)
  throw Error(
    "A standalone worker requires DATABASE_URL. Local capture is processed inside the app.",
  );
const db = await database(process.env.DATABASE_URL);
let running = true;
process.once("SIGTERM", () => {
  running = false;
});
if (process.env.NODE_ENV === "production" && !process.env.REDIS_URL)
  throw Error("REDIS_URL required");
const stop = process.env.REDIS_URL
  ? await scheduleMail(process.env.REDIS_URL, () =>
      processMail(db, process.env),
    )
  : null;
// Wake the transactional outbox immediately. Its regular job still handles
// retries and drains the queue while the notification connection reconnects.
let listener: pg.Client | undefined;
let retryAfter = 0;
let draining: Promise<void> | undefined;
let signalled = false;
function wake() {
  signalled = true;
  if (!draining) draining = (async () => {
    while (running && signalled) {
      signalled=false;
      // Each worker claims a different committed row with SKIP LOCKED.
      await Promise.all(Array.from({length:4},async()=>{
        while (running && await processMail(db,process.env)) { /* Drain the batch. */ }
      }));
    }
  })().catch(() => console.error("Receipt wake failed; scheduled delivery will retry"))
    .finally(() => { draining=undefined; });
}
async function listen() {
  const client=new pg.Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:3000});
  const lost=()=>{ if (listener===client) listener=undefined; };
  client.on("error",lost); client.on("end",lost); client.on("notification",wake);
  try { await client.connect(); await client.query("LISTEN nyp_receipt_ready"); listener=client; }
  catch { await client.end().catch(()=>{}); }
}
try {
  while (running) {
    if (stop && !listener && Date.now()>=retryAfter) { retryAfter=Date.now()+15000; await listen(); }
    if (stop || !(await processMail(db, process.env))) await setTimeout(1000);
  }
} finally {
  if (listener) await listener.end();
  await draining;
  if (stop) await stop();
  await db.close();
}

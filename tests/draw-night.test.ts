import {strict as assert} from "node:assert";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {database, one} from "../apps/api/db.ts";
import {closeUnpaid} from "../apps/api/draw-reconcile.ts";
import {awardSlots,isProgramme,breakAfter} from "../packages/awards/lineup.ts";
import {createApp} from "../apps/api/app.ts";
import {hash} from "../apps/api/auth.ts";

test("Six specials, then third through grand, one live award per product",()=>{
  assert.equal(awardSlots.length,10);
  assert.equal(breakAfter,6);
  assert.equal(new Set(awardSlots.map(s=>s.id)).size,10);
  assert(awardSlots.every((s,i)=>s.seq===i+1 && s.mode==="LIVE"));
  assert.deepEqual(awardSlots.map(s=>s.tier),[...Array(6).fill("SPECIAL"),"THIRD","SECOND","FIRST","TOP"]);
  assert.equal(awardSlots[8].title,"Sony WH-1000XM6");
  assert(isProgramme(awardSlots));assert(!isProgramme([...awardSlots].reverse()));
});

test("Post-close check refuses incomplete or changed merchant pages and keeps paid tickets intact",async()=>{
 const db=await database(); const admin=randomUUID(), user=randomUUID();
 try {
  await db.query("INSERT INTO people(id,username,realm,role,password_hash) VALUES($1,'buyer','student','student','unused')",[user]);
  await db.query("INSERT INTO hosted_checkouts VALUES('hosted',$1,'request','{}',0)",[user]);
  await db.query(`INSERT INTO orders(id,user_id,request_key,package_id,package_name,quantity,fen,entries,profile,provider,status,created,paid,hosted_id) VALUES
    ('pending',$1,'merchant-entry:1','one','Single',1,990,1,'{}','jinshuju','AWAITING_PAYMENT',1,NULL,'hosted'),
    ('unsubmitted',$1,'old-order','one','Single',1,990,1,'{}','jinshuju','AWAITING_PAYMENT',1,NULL,NULL),
    ('issued',$1,'merchant-entry:2','one','Single',1,990,1,'{}','jinshuju','ENTRIES_ISSUED',1,2,'hosted'),
    ('review',$1,'check','one','Single',1,990,1,'{}','jinshuju','REVIEW_REQUIRED',1,2,NULL)`,[user]);
  await db.query("INSERT INTO entries(id,order_id,user_id) VALUES(463,'issued',$1)",[user]);
  await db.query("INSERT INTO payments(provider,txn,order_id,fen) VALUES('jinshuju','transaction','issued',990)");
  await db.query(`INSERT INTO merchant_entries VALUES
    (1,'pending','WAIT_BUYER_PAY','PENDING','','',990),
    (2,'issued','SUCCESS','ENTRIES_ISSUED','transaction','wxpay',990)`);
  const paid={serial_number:2,trade_status:'SUCCESS',trade_no:'transaction',total_price:"9.90"};
  const pending={serial_number:1,trade_status:'WAIT_BUYER_PAY',total_price:"9.90"};
  const read=async(cursor?:string)=>cursor?{data:[paid]}:{data:[pending],next:"page-2"};
  await assert.rejects(closeUnpaid(db,admin,read),/请先结束销售/);
  await db.query("UPDATE event SET phase='CLOSED'");
  await db.query("INSERT INTO audit(at,actor,action,detail) VALUES($1,$2,'event.close','{}')",[Date.now(),admin]);
  await assert.rejects(closeUnpaid(db,admin,read),/五分钟/);
  await db.query("UPDATE audit SET at=1");
  for(const data of [[paid],[pending,pending],[{...pending,trade_status:"SUCCESS"},paid],[pending,{...paid,total_price:"8.00"}]]){
    await assert.rejects(closeUnpaid(db,admin,async()=>({data})),/重新核对/);
  }
  assert.equal((await one(db,"SELECT count(*)::int AS count FROM orders WHERE status='EXPIRED'")).count,0);
  assert.deepEqual(await closeUnpaid(db,admin,read),{expired:2});
  assert.deepEqual(await closeUnpaid(db,admin,read),{expired:0});
  assert.equal((await one(db,"SELECT status FROM orders WHERE id='review'")).status,"REVIEW_REQUIRED");
  assert.deepEqual(await one(db,"SELECT o.status,t.id,t.eligible FROM entries t JOIN orders o ON o.id=t.order_id"),{status:"ENTRIES_ISSUED",id:463,eligible:true});
 }finally{await db.close()}
});

test("Background venue sync leaves the 10-prize desk in charge until a deliberate handoff",async()=>{
 const db=await database(),bridge=randomUUID();
 const {app}=await createApp({db,venueFile:":memory:",env:{BRIDGE_TOKEN:bridge,SHOW_PACK_KEY:"01".repeat(32)}});
 try{
   await db.query("UPDATE event SET phase='FROZEN',policy=$1,draw=$2",[JSON.stringify(awardSlots),JSON.stringify({digest:"ab".repeat(32),total:100})]);
   const res=await app.inject({url:"/api/v1/internal/show-pack",headers:{authorization:"Bearer "+bridge}});
   assert.equal(res.statusCode,409);assert.match(res.json().error,/交接/);
   assert.equal((await one(db,"SELECT reveal_authority AS who FROM event")).who,"central");
   const id=randomUUID(),code=randomUUID();
   await db.query("INSERT INTO people(id,username,realm,role,password_hash) VALUES($1,'worker','staff','finance','unused')",[id]);
   await db.query("INSERT INTO sessions VALUES($1,$2,$3,$4)",[hash(code),id,Date.now()+60000,Date.now()]);
   assert.equal((await app.inject({url:"/api/v1/admin/draw-screen",headers:{cookie:"nyp_staff="+code}})).statusCode,403);
 }finally{await app.close()}
});

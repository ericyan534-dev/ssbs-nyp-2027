import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { database } from "../../apps/api/db.ts";
import { createApp } from "../../apps/api/app.ts";
import {merchantCashier} from "../../apps/api/merchant-cashier.ts";
import {reconcileEntry,hostedProduct} from "../../apps/api/jinshuju.ts";
import { hash } from "../../apps/api/auth.ts";
import { wave, count, summary } from "./metrics.mjs";

const url = new URL(process.env.NYP_REHEARSAL_DATABASE_URL);
assert.equal(url.hostname,"127.0.0.1");
assert.equal(url.username,"qa");
const maintenance=new pg.Client({connectionString:url.href});
const scratch="hunt_load_"+randomUUID().replaceAll("-","");
await maintenance.connect();
await maintenance.query("CREATE DATABASE "+scratch);
url.pathname="/"+scratch;
try {
  const db=await database(url.href);
  const {app}=await createApp({db,env:{},venueFile:":memory:"});
  try{
    // The hosted return handlers run locally with no credentials. Never follow a merchant redirect.
    const shop="https://event.invalid";
    merchantCashier(app,db,"/nonexistent/qa-no-merchant-key",shop);
    const base=await app.listen({host:"127.0.0.1",port:0});
    const staff=randomUUID(),session=randomUUID(),admin="nyp_staff="+session;
    await db.query("UPDATE event SET phase='OPEN',cutoff=$1",[Date.now()+3600000]);
    await db.query("INSERT INTO people(id,username,realm,role,password_hash) VALUES($1,'desk','staff','admin','fixture')",[staff]);
    await db.query("INSERT INTO sessions VALUES($1,$2,$3,$4)",[hash(session),staff,Date.now()+3600000,Date.now()]);
    const users=Array.from({length:count},(_,i)=>({key:randomUUID(),email:"student"+i+"@example.test",className:"QA",realName:"Tester "+i}));
    const inject=async (path,payload,ip)=>{
      const r=await app.inject({method:"POST",url:"/api/v1/auth/"+path,payload,remoteAddress:ip});
      return {status:r.statusCode,cookie:r.cookies.find(c=>c.name==="nyp_student")?.value};
    };
    const request=async(path,cookie="",data,key,expected=200)=>{
      const response=await fetch(base+path,{headers:{cookie,...(data?{"content-type":"application/json"}:{}),...(key?{"idempotency-key":key}:{})},method:data?"POST":"GET",body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(30000)});
      const bytes=await response.arrayBuffer();
      assert.equal(response.status,expected,path+" "+response.status+" "+Buffer.from(bytes).toString("utf8",0,90));
      return response.headers.get("content-type")?.includes("application/json")?JSON.parse(Buffer.from(bytes)):Buffer.from(bytes);
    };
    const each=(label,fn)=>wave(label,i=>fn(users[i],i));
    for(const path of ["/","/lottery","/prizes","/live","/api/v1/programme","/api/v1/prizes"]){
      await each(path,async()=>{const b=await request(path);if(Buffer.isBuffer(b))assert.match(b.toString(),/html/i)});
    }
    for(const action of ["register","login"]) {
      await each("auth "+action,async(u,i)=>{
        const result=await inject(action,action==="register"?u:{identifier:i%2?u.email:u.realName},"192.0.2."+(1+Math.floor(i/12)));
        assert.equal(result.status,200);assert(result.cookie);u.cookie="nyp_student="+result.cookie;
      });
    }
    await each("profile",async u=>{assert((JSON.stringify(await request("/api/v1/me/profile",u.cookie))).includes(u.email))});
    await each("venue pass",async u=>assert((await request("/api/v1/event-pass",u.cookie,{})).pass));
    const pack={packageId:"520",quantity:1,provider:"sandbox"};
    const save=u=>request("/api/v1/orders",u.cookie,pack,u.key);
    await each("order",async u=>{u.id=(await save(u)).id;assert(u.id)});
    await each("order retry",async u=>assert.equal((await save(u)).id,u.id));
    await each("sandbox payment + issue",async u=>request("/api/v1/orders/"+u.id+"/pay",u.cookie,{}));
    await each("receipt and ownership",async u=>{
      const orders=await request("/api/v1/me/tickets",u.cookie);
      assert.equal(orders.length,1);const o=orders[0];assert.equal(o.id,u.id);
      assert.equal(o.entries,80);assert.equal(o.last-o.first+1,80);assert.equal(o.status,"ENTRIES_ISSUED");
      u.first=o.first;
    });
    const totals=(await db.query("SELECT count(distinct id)::int AS unique,count(*)::int AS total, count(distinct order_id)::int AS orders,(select count(*)::int from payments) AS paid,(select count(*)::int from outbox) AS receipts FROM entries")).rows[0];
    console.log(JSON.stringify(totals));
    assert.deepEqual(totals,{unique:count*80,total:count*80,orders:count,paid:count,receipts:count});
    for (const format of ["csv","pdf"]) await each(format+" download",async u=>{
      const b=await request("/api/v1/me/download/"+u.id+"/"+format,u.cookie);
      assert(b.length>100);if(format==="pdf") assert.equal(b.toString("utf8",0,4),"%PDF");
      else assert(b.toString().includes(String(u.first).padStart(8,"0")));
    });
    for(const route of ["overview","orders","export/sales","analytics"]) await wave("staff "+route,async()=>{const r=await request("/api/v1/admin/"+route,admin);if(route==="export/sales")assert(r.toString().split("\n").length>=count+1)},Number(process.env.STAFF_LOAD||4));
    await db.transaction(async tx=>{
      for(const [i,u] of users.entries()){
        u.credential=randomUUID();u.award=randomUUID();
        await tx.query("INSERT INTO slots(id,seq,title,tier,mode,instructions,winner,claim_key,revealed,stock) VALUES($1,$2,'Test','SPECIAL','LIVE','Desk',$3,$4,$5,1)",[u.award,i+1,u.first,u.credential,Date.now()]);
      }
    });
    await each("results",async u=>assert((await request("/api/v1/results?q="+u.first)).length>=1));
    await each("claims",async u=>assert.equal((await request("/api/v1/me/claims",u.cookie)).length,1));
    await each("QR",async u=>assert((await request("/api/v1/me/claims/"+u.award+"/qr",u.cookie)).length>100));
    await each("redemption race",async u=>{
      const attempts=await Promise.all([1,2].map(async()=>{
        const r=await fetch(base+"/api/v1/admin/claims/redeem",{headers:{cookie:admin,"content-type":"application/json"},method:"POST",body:JSON.stringify({credential:u.credential})});
        await r.text();return r.status;
      }));
      assert.deepEqual(attempts.sort(),[200,409]);
    });
    assert.equal((await db.query("SELECT count(*)::int AS n FROM slots WHERE redeemed IS NOT NULL")).rows[0].n,count);
    const offers=[[1,1190],[6,4990],[16,12800],[42,32800],[88,64800]];
    await each("hosted checkout",async (u,i)=>{
      const path="/api/v1/hosted-checkouts";
      const checkout=await request(path,u.cookie,{},u.key);
      u.hosted=checkout.id;
      assert.equal(checkout.id,(await request(path,u.cookie,{},u.key)).id);
      const jump=await app.inject({url:new URL(checkout.url).pathname});
      assert.equal(jump.statusCode,302);
      assert.equal(new URL(jump.headers.location).searchParams.get("x_field_1"),checkout.id);
      const [entries,fen]=offers[i%5];
      const offer=hostedProduct("regular-"+entries,fen,entries);
      u.entries=entries;
      u.record={serial_number:i+1,field_1:[{name:offer.name,price:fen/100,number:1}],x_field_1:checkout.id,total_price:fen/100,
        preferential_price:0,trade_no:"fixture-"+i,trade_status:"SUCCESS",payment_method:"wxpay"};
    });
    await each("pending report",async u=>assert.equal(await reconcileEntry(db,{...u.record,trade_status:"WAIT_BUYER_PAY",trade_no:"",payment_method:null},shop),"PENDING"));
    await each("hosted payment report + duplicate",async u=>{
      const results=await Promise.all([1,2].map(()=>reconcileEntry(db,u.record,shop)));
      assert.deepEqual(results,["ENTRIES_ISSUED","ENTRIES_ISSUED"]);
    });
    await each("payment return",async u=>{
      const state=await request("/api/v1/hosted-checkouts/"+u.hosted+"/status",u.cookie,{});
      assert.equal(state.state,"issued");assert.equal(state.last-state.first+1,u.entries);
      assert.equal(state.fen,Math.round(u.record.total_price*100));
    });
    const hosted=(await db.query("SELECT count(*)::int AS total,(select count(*)::int from payments where wallet='wxpay') AS confirmations,(select count(*)::int from outbox) AS receipts FROM entries WHERE id>$1",[count*80])).rows[0];
    assert.deepEqual(hosted,{total:users.reduce((s,u)=>s+u.entries,0),confirmations:count,receipts:2*count});
    console.log(JSON.stringify({hosted}));
    if(process.env.MIXED_SECONDS){
      const end=performance.now()+Number(process.env.MIXED_SECONDS)*1000;
      const times=new Map();
      const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      async function hit(route,cookie){
        const begin=performance.now();
        await request(route,cookie);
        if(!times.has(route))times.set(route,[]);
        times.get(route).push(performance.now()-begin);
      }
      await Promise.all(users.map(async(u,i)=>{
        const routes=["/","/lottery","/prizes","/api/v1/programme","/api/v1/me/tickets","/api/v1/me/profile","/api/v1/me/claims","/api/v1/results","/live","/api/v1/prizes"];
        const desk=["/api/v1/admin/overview","/api/v1/admin/orders","/api/v1/admin/analytics","/api/v1/admin/export/sales"];
        await sleep((i*659)%2800);
        let step=i;
        do{
          const staff=i<4;
          const paths=staff?desk:routes;
          await hit(paths[step++%paths.length],staff?admin:u.cookie);
          await sleep(2000+(i*227+step*113)%1500);
        }while(performance.now()<end);
      }));
      for(const [route,samples] of times)summary("mixed "+route,samples);
    }
    for(const action of ["register","login"]) {
      const status={};
      await each("one shared IP "+action,async(u,i)=>{
        const result=await inject(action,action==="register"?{...u,email:"guest"+i+"@example.test"}:{identifier:u.email},"198.51.100.1");
        assert([200,429].includes(result.status));status[result.status]=(status[result.status]||0)+1;
      });
      console.log(JSON.stringify({action,oneIP:status}));
    }
  }finally{await app.close()}
}finally{await maintenance.query("DROP DATABASE "+scratch);await maintenance.end()}

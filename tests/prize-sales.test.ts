import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../apps/api/app.ts";
import { database } from "../apps/api/db.ts";
import { settle } from "../apps/api/commerce.ts";

test("paid issuance advances the private launch counter once per order, including across stage boundaries",async()=>{
  const db=await database(), {app}=await createApp({db,env:{},venueFile:":memory:"});
  try{
    const user=randomUUID();
    await db.query("INSERT INTO people(id,username,realm,role,password_hash) VALUES($1,'prize-test','student','student','unused')",[user]);
    await db.query("UPDATE event SET phase='OPEN',cutoff=$1 WHERE id=1",[Date.now()+86400000]);
    async function order(entries:number,provider="jinshuju"){
      const id=randomUUID();
      await db.query(`INSERT INTO orders(id,user_id,request_key,package_id,package_name,quantity,fen,entries,profile,provider,status,created)
        VALUES($1,$2,$1,'p','Test package',1,990,$3,$4,$5,'AWAITING_PAYMENT',$6)`,[id,user,entries,JSON.stringify({email:'test@example.invalid'}),provider,Date.now()]);
      return id;
    }
    const issue=async(qty:number,p="jinshuju")=>{const id=await order(qty,p);await settle(db,p,id,id,990);return id;};
    const read=async()=>(await app.inject("/api/v1/programme")).json().grandPrize;
    await issue(400);
    await db.query("INSERT INTO prize_sales_launch(id,tickets_per_stage) VALUES(1,200)");
    const start=await read();
    assert.deepEqual(start,{stage:1,category:{zh:"年度大奖",en:"Grand prize"},round:"earlyBird",progressPercent:25,band:0});
    await order(200);await issue(100,"sandbox");assert.deepEqual(await read(),start);
    const first=await issue(1);await settle(db,"jinshuju",first,first,990);
    assert.equal((await read()).band,1);
    assert.equal((await read()).progressPercent,25.125);
    await db.query("INSERT INTO event_counters(key,value) VALUES('prize_progress_adjustment',199)");
    assert.deepEqual(await read(),{...start,stage:2,progressPercent:50});
    const a=await order(99),b=await order(99);await Promise.all([a,b].map(id=>settle(db,"jinshuju",id,id,990)));
    assert.equal((await read()).progressPercent,74.75);
    await db.query("DELETE FROM event_counters WHERE key='prize_progress_adjustment'");
    assert.deepEqual(await read(),{...start,band:19,progressPercent:49.875});
    await issue(1);assert.deepEqual([ (await read()).stage,(await read()).band ],[2,0]);
    assert.equal((await read()).progressPercent,50);
    await issue(200);assert.deepEqual(await read(),{...start,stage:3,progressPercent:75});
    await issue(220);assert.deepEqual(await read(),{...start,stage:4,round:"regular",progressPercent:100});
    const late=await order(200);await db.query("UPDATE event SET phase='FROZEN' WHERE id=1");
    await settle(db,"jinshuju",late,late,990);
    assert.equal(Number((await db.query("SELECT sum(tickets) AS n FROM prize_sale_credits")).rows[0].n),620);
  }finally{await app.close();}
});

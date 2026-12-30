import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../apps/api/app.ts";
import { database } from "../apps/api/db.ts";
import { hash } from "../apps/api/auth.ts";

test("staff can open sales without a prize and complete the deferred catalogue before freezing", async () => {
  const {app, db} = await createApp({db:await database(), env:{},venueFile:":memory:"});
  try {
    const id=randomUUID(), secret=randomUUID(), now=Date.now();
    await db.query("INSERT INTO people(id,username,realm,role,password_hash) VALUES($1,'organiser','staff','admin','unused')",[id]);
    await db.query("INSERT INTO sessions VALUES($1,$2,$3,$4)",[hash(secret),id,now+60000,now]);
    const post=(path:string,payload:object)=>app.inject({method:"POST",url:"/api/v1/admin/"+path,headers:{cookie:"nyp_staff="+secret},payload});
    assert.equal((await post("event/open",{cutoff:now+600000})).statusCode,200);
    assert.equal((await app.inject("/api/v1/prizes")).json().length,0);
    assert.equal((await post("event/close",{})).statusCode,200);
    const empty=await post("event/freeze",{round:2100000000});
    assert.equal(empty.statusCode,409,empty.body);
    assert.ok(empty.body.includes("请先设置奖项"),empty.body);
    assert.equal((await post("slots",{id:"first",seq:1,title:"Announced prize",tier:"FIRST",mode:"LIVE"})).statusCode,200);
    assert.equal((await app.inject("/api/v1/prizes")).json()[0].id,"first");
  } finally { await app.close(); }
});

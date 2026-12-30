import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {database,one} from "../apps/api/db.ts";
import {createApp} from "../apps/api/app.ts";
import {hash,token} from "../apps/api/auth.ts";

test("administrator grants issue once, send one receipt, and notify only the recipient",async()=>{
  const db=await database(process.env.GRANT_TEST_DATABASE),{app}=await createApp({db,env:{},venueFile:":memory:"});
  try{
    const account=async(role:string,name:string,room:string)=>{
      const id=randomUUID(),secret=token(),realm=role==="student"?"student":"staff";
      await db.query("INSERT INTO people(id,username,role,realm,password_hash,profile) VALUES($1,$2,$3,$4,'unused',$5)",
        [id,id,role,realm,JSON.stringify({realName:name,className:room,email:id+"@example.invalid"})]);
      await db.query("INSERT INTO sessions(digest,user_id,expires,authenticated) VALUES($1,$2,$3,$4)",[hash(secret),id,Date.now()+3600000,Date.now()]);
      return {id,header:{cookie:"nyp_"+realm+"="+secret}};
    };
    const admin=await account("admin","Test staff","Office"),otherStaff=await account("finance","Test finance","Office");
    const a=await account("student","Lin","11-4"),b=await account("student","Lin","11-7");
    const grants="/api/v1/admin/ticket-grants",mine="/api/v1/me/ticket-grants",key=randomUUID();
    const issue=(who=admin,recipient=a.id,count=5,request=key)=>app.inject({method:"POST",url:grants,headers:{...who.header,"idempotency-key":request},payload:{recipient,count}});
    const pending=async(who=a)=> (await app.inject({url:mine,headers:who.header})).json();
    const seen=(who:typeof a,ids:string[])=>app.inject({method:"POST",url:mine+"/seen",headers:who.header,payload:{ids}});
    assert.equal((await app.inject(grants)).statusCode,401);
    assert.equal((await issue(otherStaff)).statusCode,403);assert.equal((await issue(a)).statusCode,401);
    const found=(await app.inject({url:"/api/v1/admin/grant-recipients?q=Lin",headers:admin.header})).json();
    assert.equal(found.length,2);assert.deepEqual(found.map((u:any)=>u.room),["11-4","11-7"]);assert.ok(found[0].hint.includes("…@"));
    await db.query("UPDATE event SET phase='OPEN',cutoff=$1 WHERE id=1",[Date.now()+600000]);
    await db.query("INSERT INTO prize_sales_launch(id,tickets_per_stage) VALUES(1,200)");
    const [first,duplicate]=await Promise.all([issue(),issue()]);assert.equal(first.statusCode,200,first.body);assert.deepEqual(first.json(),duplicate.json());
    const out=first.json();assert.equal(out.count,5);assert.equal(out.last-out.first,4);
    assert.equal((await issue(admin,b.id)).statusCode,409);assert.equal((await issue(admin,a.id,501,randomUUID())).statusCode,400);
    assert.deepEqual((await app.inject(mine)).json(),[]);assert.deepEqual(await pending(b),[]);
    assert.equal((await seen(b,[out.id])).statusCode,200);assert.deepEqual(await pending(),[{id:out.id,count:5,ranges:[[out.first,out.last]]}]);
    assert.equal(Number((await one(db,"SELECT count(*) AS n FROM outbox WHERE job_key=$1",["receipt:"+out.id])).n),1);
    assert.equal(Number((await one(db,"SELECT count(*) AS n FROM prize_sale_credits")).n),0);
    assert.equal((await one(db,"SELECT fen FROM orders WHERE id=$1",[out.id])).fen,0);
    await db.query("UPDATE entries SET eligible=false WHERE id=$1",[out.first+1]);
    assert.deepEqual((await pending())[0].ranges,[[out.first,out.first],[out.first+2,out.last]]);
    await db.query("UPDATE event SET phase='CLOSED',cutoff=1");
    assert.equal((await issue(admin,b.id,1,randomUUID())).statusCode,200);
    await db.query("UPDATE event SET phase='FROZEN'");assert.equal((await issue()).statusCode,200);
    assert.equal((await issue(admin,b.id,1,randomUUID())).statusCode,409);
    assert.equal((await seen(a,[out.id])).statusCode,200);assert.deepEqual(await pending(),[]);
    assert.equal((await app.inject({url:mine+"?latest=1",headers:a.header})).json()[0].count,4);
    assert.equal((await app.inject({url:grants,headers:admin.header})).json()[0].name,"Lin");
  }finally{await app.close()}
});

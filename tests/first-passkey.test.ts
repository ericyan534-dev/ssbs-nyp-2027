import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {database} from "../apps/api/db.ts";
import {createApp} from "../apps/api/app.ts";
import {hash,passwordHash,token} from "../apps/api/auth.ts";
import {inviteFirstKey} from "../apps/api/first-passkey.ts";

test("first-key setup needs the authorized browser and correct admin password, and expires on password change or timeout",async()=>{
  const db=await database(process.env.FIRST_KEY_TEST_DATABASE),origin="https://office.example.test";
  const {app}=await createApp({db,env:{ADMIN_ORIGIN:origin},venueFile:":memory:"});
  try{
    const id=randomUUID(),name="qa_"+id.slice(0,8),password="Isolated test password";
    await db.query("INSERT INTO people(id,realm,username,role,password_hash) VALUES($1,'staff',$2,'admin',$3)",[id,name,await passwordHash(password)]);
    const base="/api/v1/admin/auth/passkey/setup";
    const post=(path:string,payload:object,cookie="",from=origin)=>app.inject({method:"POST",url:base+path,headers:{origin:from,cookie},payload});
    const status=async(cookie="")=>(await app.inject({url:base+"/status",headers:{cookie}})).json().username;
    const claim=async()=>{
      const invite=token();await inviteFirstKey(db,name,hash(invite));
      const r=await post("/claim",{invitation:invite});assert.equal(r.statusCode,200);
      assert.equal((await post("/claim",{invitation:invite})).statusCode,403);
      return String(r.headers["set-cookie"]).split(";")[0];
    };
    assert.equal(await status(),null);
    assert.equal((await post("/options",{username:name,password})).statusCode,403);
    const c=await claim();assert.equal(await status(c),name);
    assert.equal((await post("/options",{username:"someone_else",password},c)).statusCode,403);
    assert.equal((await post("/options",{username:name,password:"wrong"},c)).statusCode,401);
    assert.equal((await post("/options",{username:name,password},c,"https://wrong.example")).statusCode,403);
    const options=await post("/options",{username:name,password},c);
    assert.equal(options.statusCode,200);
    assert.equal(options.json().authenticatorSelection.userVerification,"required");
    assert.ok(!String(options.headers["set-cookie"]).includes("nyp_staff="));
    assert.equal((await app.inject({url:"/api/v1/admin/me",headers:{cookie:c}})).statusCode,401);
    await db.query("UPDATE staff_first_key_setups SET expires=1 WHERE owner=$1",[id]);
    assert.equal(await status(c),null);assert.equal((await post("/options",{username:name,password},c)).statusCode,403);
    const current=await claim();assert.equal(await status(c),null);
    await db.query("UPDATE people SET password_hash=$1 WHERE id=$2",[await passwordHash("rotated"),id]);
    assert.equal(await status(current),null);
    await db.query("INSERT INTO staff_passkeys(id,owner,public_key,counter,created) VALUES($1,$2,$3,0,1)",[randomUUID(),id,Buffer.from([1])]);
    await assert.rejects(()=>inviteFirstKey(db,name,hash(token())),/no registered passkeys/);
  }finally{await app.close()}
});

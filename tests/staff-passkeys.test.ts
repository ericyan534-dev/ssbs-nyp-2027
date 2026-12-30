import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../apps/api/app.ts";
import { database, one } from "../apps/api/db.ts";
import { hash, passwordHash, token, totp } from "../apps/api/auth.ts";

test("admin passkey enrollment needs recent MFA; both sign-in methods share account restrictions", async () => {
  const origin = "https://office.example.test";
  const db = await database(process.env.PASSKEY_TEST_DATABASE);
  const {app} = await createApp({db, env:{ADMIN_ORIGIN:origin}, venueFile:":memory:"});
  try {
    const id = randomUUID(), name = "qa_" + id.slice(0,8);
    const password = "EnrollmentFixture-841", seed = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    await db.query("INSERT INTO people(id,username,password_hash,totp,role,realm) VALUES($1,$2,$3,$4,'admin','staff')",
      [id,name,await passwordHash(password),seed]);
    const base = "/api/v1/admin/auth/passkey";
    const post = (path:string,payload:object={},cookie="",from=origin) => app.inject({method:"POST", url:path, headers:{origin:from,cookie},payload});
    assert.equal((await app.inject(base+"/keys")).statusCode,401);
    assert.equal((await post(base+"/register/options")).statusCode,401);
    assert.equal((await post(base+"/login/options",{username:name,password:"incorrect"})).statusCode,401);
    assert.equal((await post(base+"/login/options",{username:name,password})).statusCode,409);
    const signed = await post("/api/v1/admin/auth/login",{username:name,password,code:totp(seed,Math.floor(Date.now()/30000))});
    assert.equal(signed.statusCode,200);
    const cookie = String(signed.headers["set-cookie"]).split(";")[0];
    assert.deepEqual((await app.inject({url:base+"/keys",headers:{cookie}})).json(),[]);
    assert.equal((await post(base+"/register/options",{},cookie,"https://elsewhere.example")).statusCode,403);
    const options = await post(base+"/register/options",{},cookie);
    assert.equal(options.statusCode,200);
    assert.equal(options.json().rp.id,"office.example.test");
    assert.equal(options.json().authenticatorSelection.userVerification,"required");
    assert.equal(options.json().authenticatorSelection.authenticatorAttachment,"platform");
    const flow=await one(db,"SELECT binding,expires FROM staff_passkey_challenges WHERE owner=$1",[id]);
    assert.equal(flow.binding,hash(cookie.slice("nyp_staff=".length)));
    assert.ok(Number(flow.expires)>Date.now() && Number(flow.expires)<=Date.now()+180000);
    assert.equal((await post(base+"/login/verify")).statusCode,401);
    const other=token();
    await db.query("INSERT INTO sessions VALUES($1,$2,$3,$4)",[hash(other),id,Date.now()+3600000,Date.now()-360000]);
    assert.equal((await post(base+"/register/options",{},"nyp_staff="+other)).statusCode,403);
    assert.equal((await post(base+"/remove",{id:"absent"},"nyp_staff="+other)).statusCode,403);
    await db.query("UPDATE people SET role='operator' WHERE id=$1",[id]);
    assert.equal((await post(base+"/register/options",{},cookie)).statusCode,403);
    assert.equal((await app.inject({url:base+"/keys",headers:{cookie}})).statusCode,403);
  } finally { await app.close(); }
});

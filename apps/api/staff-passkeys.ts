import {
  generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse,
} from "@simplewebauthn/server";
import {cookie, hash, staff, token} from "./auth.ts";
import {browserWindow, claimFirstKey, firstKeyOwner, setupUnavailable} from "./first-passkey.ts";
import {audit, fail, one, rows, type Query, type Store} from "./db.ts";

const base="/api/v1/admin/auth/passkey";
const flowCookie="nyp_passkey_flow";
const lifetime=180_000;

export function staffPasskeys(app:any, db:Store, configuredOrigin:string, production:boolean,
  passwordCheck:(req:any)=>Promise<any>,
  signIn:(tx:Query, who:any, req:any, reply:any, method:string)=>Promise<void>) {
  const {origin,hostname:rpID}=new URL(configuredOrigin);
  // The administrator host is the relying party, including on a shared parent domain.
  function checkOrigin(req:any){
    if(req.headers.origin!==origin || (production && req.hostname!==rpID)) fail(403,"来源无效");
  }
  async function recentAdmin(req:any){
    const user=await staff(db,req);
    if(Date.now()-Number(user.authenticated)>5*60_000) fail(403,"请重新登录后设置通行密钥");
    return user;
  }
  async function begin(reply:any,owner:string,purpose:string,challenge:string,binding:string){
    const raw=token(),now=Date.now();
    await db.transaction(async tx=>{
      await tx.query("DELETE FROM staff_passkey_challenges WHERE expires<=$1",[now]);
      await tx.query("INSERT INTO staff_passkey_challenges(digest,owner,purpose,challenge,binding,expires) VALUES($1,$2,$3,$4,$5,$6)",
        [hash(raw),owner,purpose,challenge,binding,now+lifetime]);
    });
    reply.header("Set-Cookie",flowCookie+"="+raw+"; HttpOnly; SameSite=Strict; Path="+base+"; Max-Age=180"+(production?"; Secure":""));
  }
  async function consume(req:any,purpose:string){
    checkOrigin(req);
    const flow=await one(db,"DELETE FROM staff_passkey_challenges WHERE digest=$1 AND purpose=$2 AND expires>$3 RETURNING owner,challenge,binding",
      [hash(cookie(req,flowCookie)),purpose,Date.now()]);
    if(!flow)fail(401,"通行密钥请求已过期，请重试");
    return flow;
  }

  app.get(base+"/keys",async(req:any)=>{
    const u=await staff(db,req);
    return rows(db,"SELECT id,created,last_used FROM staff_passkeys WHERE owner=$1 ORDER BY created DESC",[u.id]);
  });
  const setupCookie=production?"__Host-nyp_first_key":"nyp_first_key";
  const browserDigest=(req:any)=>hash(cookie(req,setupCookie));
  app.post(base+"/setup/claim",async(req:any,reply:any)=>{
    checkOrigin(req);
    const secret=token(), account=await claimFirstKey(db,req.body?.invitation,secret);
    reply.header("Set-Cookie",setupCookie+"="+secret+"; Path=/; HttpOnly; SameSite=Strict; Max-Age="+browserWindow/1000+(production?"; Secure":""));
    return account;
  });
  app.get(base+"/setup/status",async(req:any)=>{
    const who=await firstKeyOwner(db,browserDigest(req));
    return {username:who?.username || null};
  });
  async function registrationOptions(user:any,reply:any,binding:string){
    const keys=await rows(db,"SELECT id FROM staff_passkeys WHERE owner=$1",[user.id]);
    const options=await generateRegistrationOptions({rpName:"SSBS Production Office",rpID,userName:user.username,
      userID:new TextEncoder().encode(user.id),timeout:120000,attestationType:"none",supportedAlgorithmIDs:[-7,-257],
      authenticatorSelection:{authenticatorAttachment:"platform",residentKey:"preferred",userVerification:"required"},
      excludeCredentials:keys.map(k=>({id:k.id}))});
    await begin(reply,user.id,"register",options.challenge,binding);
    return options;
  }
  app.post(base+"/register/options",async(req:any,reply:any)=>{
    checkOrigin(req);
    return registrationOptions(await recentAdmin(req),reply,hash(cookie(req,"nyp_staff")));
  });
  app.post(base+"/setup/options",async(req:any,reply:any)=>{
    checkOrigin(req);
    const digest=browserDigest(req), allowed=await firstKeyOwner(db,digest);
    if(!allowed || allowed.username!==req.body?.username)fail(403,setupUnavailable);
    const who=await passwordCheck(req);
    if(who.id!==allowed.id || who.role!=="admin" || hash(who.password_hash)!==allowed.password_binding)fail(403,setupUnavailable);
    return registrationOptions(who,reply,"first:"+digest);
  });
  async function saveRegistration(req:any,first:boolean){
    const flow=await consume(req,"register");
    const digest=browserDigest(req);
    const user=first?await firstKeyOwner(db,digest):await recentAdmin(req);
    if(!user || flow.owner!==user.id || flow.binding!==(first?"first:"+digest:hash(cookie(req,"nyp_staff"))))fail(403,"登录信息无效");
    const result=await verifyRegistrationResponse({response:req.body,expectedChallenge:flow.challenge,expectedOrigin:origin,
      expectedRPID:rpID,requireUserVerification:true,supportedAlgorithmIDs:[-7,-257]}).catch(()=>null);
    if(!result?.verified)fail(401,"通行密钥验证失败，请重试");
    const key=result.registrationInfo.credential;
    await db.transaction(async tx=>{
      const current=await one(tx,"SELECT password_hash FROM people WHERE id=$1 AND role='admin' AND realm='staff' FOR UPDATE",[user.id]);
      if(!current)fail(403,"登录信息无效");
      if(first){
        const grant=await one(tx,"DELETE FROM staff_first_key_setups WHERE owner=$1 AND proof=$2 AND phase='claimed' AND expires>$3 AND password_binding=$4 RETURNING owner",
          [user.id,digest,Date.now(),hash(current.password_hash)]);
        if(!grant || await one(tx,"SELECT id FROM staff_passkeys WHERE owner=$1 LIMIT 1",[user.id]))fail(403,setupUnavailable);
      }else{
        const valid=await one(tx,"SELECT user_id FROM sessions WHERE user_id=$1 AND digest=$2 AND expires>$3 AND authenticated>=$4 FOR SHARE",
          [user.id,flow.binding,Date.now(),Date.now()-5*60_000]);
        if(!valid)fail(403,"登录信息无效");
        await tx.query("DELETE FROM staff_first_key_setups WHERE owner=$1",[user.id]);
      }
      const created=await one(tx,"INSERT INTO staff_passkeys(id,owner,public_key,counter,created) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id",
        [key.id,user.id,Buffer.from(key.publicKey),key.counter,Date.now()]);
      if(!created)fail(409,"此通行密钥已添加");
      await audit(tx,user.id,"staff.passkey_added",{method:first?"first_mac_setup":"verified_session"});
    });
    return {ok:true};
  }
  app.post(base+"/register/verify",(req:any)=>saveRegistration(req,false));
  app.post(base+"/setup/verify",(req:any)=>saveRegistration(req,true));
  app.post(base+"/remove",async(req:any)=>{
    checkOrigin(req);const user=await recentAdmin(req);
    await db.transaction(async tx=>{
      const removed=await one(tx,"DELETE FROM staff_passkeys WHERE id=$1 AND owner=$2 RETURNING id",[req.body?.id,user.id]);
      if(!removed)fail(404,"找不到通行密钥");
      await audit(tx,user.id,"staff.passkey_removed");
    });
    return {ok:true};
  });

  app.post(base+"/login/options",async(req:any,reply:any)=>{
    checkOrigin(req);
    const who=await passwordCheck(req);
    const keys=await rows(db,"SELECT id FROM staff_passkeys WHERE owner=$1",[who.id]);
    if(who.role!=="admin" || !keys.length)fail(409,"此账号尚未设置通行密钥，请使用验证器代码");
    const options=await generateAuthenticationOptions({rpID,userVerification:"required",timeout:120000,
      allowCredentials:keys.map(k=>({id:k.id,transports:["internal"]}))});
    await begin(reply,who.id,"login",options.challenge,hash(who.password_hash));
    return options;
  });
  app.post(base+"/login/verify",async(req:any,reply:any)=>{
    const flow=await consume(req,"login");
    const identity=await db.transaction(async tx=>{
      const who=await one(tx,"SELECT id,username,role,password_hash FROM people WHERE id=$1 AND realm='staff' AND role='admin' FOR SHARE",[flow.owner]);
      if(!who || hash(who.password_hash)!==flow.binding)fail(401,"登录信息无效");
      const key=await one(tx,"SELECT id,public_key,counter FROM staff_passkeys WHERE owner=$1 AND id=$2 FOR UPDATE",[who.id,req.body?.id]);
      const handle=req.body?.response?.userHandle;
      if(!key || (handle!=null && handle!==Buffer.from(who.id).toString("base64url")))return null;
      const result=await verifyAuthenticationResponse({response:req.body,expectedChallenge:flow.challenge,expectedRPID:rpID,
        expectedOrigin:origin,requireUserVerification:true,credential:{id:key.id,publicKey:new Uint8Array(key.public_key),counter:Number(key.counter)}}).catch(()=>null);
      if(!result?.verified){await audit(tx,who.id,"staff.mfa_failed");return null}
      await tx.query("UPDATE staff_passkeys SET counter=$1,last_used=$2 WHERE id=$3",[result.authenticationInfo.newCounter,Date.now(),key.id]);
      await signIn(tx,who,req,reply,"passkey");
      return {username:who.username,role:who.role};
    });
    if(!identity)fail(401,"通行密钥验证失败，请重试");
    return identity;
  });
}

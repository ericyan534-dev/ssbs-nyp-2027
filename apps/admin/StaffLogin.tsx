import { useEffect, useState, useSyncExternalStore } from "react";
import { api, Button, Feedback, Field, useAction } from "../../packages/ui/forms";
import { getLocale, subscribeLocale } from "../../packages/i18n/locale";
import { preferPasskey, signInWithPasskey, supportsPasskeys } from "./passkey-client";
import { StaffAccess } from "./StaffAccess";

export function StaffLogin({after,studentUrl,standalone=false}:{after:()=>void;studentUrl:string;standalone?:boolean}){
  const a=useAction();
  const en=useSyncExternalStore(subscribeLocale,getLocale,getLocale)==="en";
  const [ready,setReady]=useState(!standalone),[available,setAvailable]=useState(false),[passkey,setPasskey]=useState(false);
  const [authorized,setAuthorized]=useState("");
  useEffect(()=>{
    const support=supportsPasskeys();setAvailable(support);setPasskey(support && preferPasskey());setReady(true);
    if(!support)return;
    let active=true;
    api("/api/v1/admin/auth/passkey/setup/status").then(v=>{if(active)setAuthorized(v.username||"")}).catch(()=>{});
    return ()=>{active=false};
  },[]);
  return <StaffAccess studentUrl={studentUrl}><form className="access-form" aria-labelledby="staff-signin-title" method="post" onSubmit={e=>{
    e.preventDefault();const input=Object.fromEntries(new FormData(e.currentTarget));a.run(async()=>{
      if(passkey)await signInWithPasskey(input);
      else await api("/api/v1/admin/auth/login",input);
      after();
    });
  }}>
    <h1 id="staff-signin-title">{en?"Staff sign-in":"工作人员登录"}</h1>
    <Field label={en?"Staff username":"工作人员账号"} name="username" autoComplete="username" required/>
    <Field label={en?"Password":"密码"} name="password" type="password" autoComplete="current-password" required/>
    {available&&<fieldset className="access-method"><legend>{en?"Verify with":"验证方式"}</legend><div>
      <label><input type="radio" name="factor" value="passkey" checked={passkey} disabled={a.busy} onChange={()=>{setPasskey(true);a.clearError()}}/><span>Touch ID</span></label>
      <label><input type="radio" name="factor" value="code" checked={!passkey} disabled={a.busy} onChange={()=>{setPasskey(false);a.clearError()}}/><span>{en?"Authenticator code":"验证器代码"}</span></label>
    </div></fieldset>}
    {!passkey&&<Field label={en?"Six-digit code":"六位验证码"} name="code" autoComplete="one-time-code" inputMode="numeric" maxLength={6} pattern="[0-9]{6}" required/>}
    <Feedback a={a}/>
    <Button disabled={!ready||a.busy}>{a.busy?(en?"Signing in…":"正在登录…"):passkey?(en?"Sign in with Touch ID":"使用触控 ID 登录"):(en?"Sign in":"登录")}</Button>
    {available&&<a className="access-link" href={authorized?"/touch-id":"#security"} onClick={()=>{if(!authorized){setPasskey(false);a.setNote(en?"Sign in to open your passkey settings.":"登录后即可管理通行密钥。")}}}>
      {en?"Set up Touch ID":"设置触控 ID"}{authorized?" · "+authorized:""}
    </a>}
  </form></StaffAccess>;
}

import {useState} from "react";
import {api,useAction,useData,Feedback,Button} from "../../packages/ui/forms";
import {getLocale} from "../../packages/i18n/locale";
import {preferPasskey,registerPasskey,supportsPasskeys} from "./passkey-client";

type Key={id:string;created:number|string;last_used:number|string|null};
export function SignInSecurity(){
  const keys=useData("/api/v1/admin/auth/passkey/keys"),a=useAction();
  const [removing,setRemoving]=useState(""),[needsLogin,setNeedsLogin]=useState(false);
  const en=getLocale()==="en",text=(enText:string,zh:string)=>en?enText:zh;
  const date=(value:string|number)=>new Date(Number(value)).toLocaleString(en?"en-GB":"zh-CN",{dateStyle:"medium",timeStyle:"short"});
  return <section className="staff-security">
    <h1 className="security-heading">{text("Sign-in security","登录安全")}</h1>
    <h2>{text("Touch ID","触控 ID")}</h2>
    <p>{text("Use your Mac to verify your identity after entering your admin password.","输入管理员密码后，用 Mac 的触控 ID 验证身份。")}</p>
    {supportsPasskeys()?<Button disabled={a.busy} onClick={()=>a.run(async()=>{
      setNeedsLogin(false);
      try{await registerPasskey()}catch(error:any){setNeedsLogin(error.status===401 || error.rawMessage==="请重新登录后设置通行密钥");throw error}
      keys.refresh();a.setNote(text("Passkey added. Touch ID is ready for your next sign-in.","通行密钥已添加。下次登录即可使用触控 ID。"));
    })}>{text("Set up Touch ID","设置触控 ID")}</Button>:<p>{text("Open this page in a browser that supports passkeys, such as Safari on your Mac.","请使用支持通行密钥的浏览器，例如 Mac 上的 Safari。")}</p>}
    <Feedback a={a}/>
    {a.error&&needsLogin&&<button type="button" onClick={()=>a.run(async()=>{await api("/api/v1/admin/auth/logout",{});location.hash="security";location.reload()})}>{text("Sign in again","重新登录")}</button>}
    {!!keys.error&&<p role="alert">{keys.error} <button type="button" onClick={keys.refresh}>{text("Retry","重试")}</button></p>}
    {!!keys.data?.length&&<><h3>{text("Registered passkeys","已添加的通行密钥")}</h3><ul>{keys.data.map((k:Key)=><li key={k.id}>
      <div><strong>{text("Added ","添加于 ")}{date(k.created)}</strong>{k.last_used&&<small>{text("Last used ","最近使用于 ")}{date(k.last_used)}</small>}</div>
      {removing===k.id?<div><button disabled={a.busy} onClick={()=>a.run(async()=>{
        await api("/api/v1/admin/auth/passkey/remove",{id:k.id});if(keys.data.length===1)preferPasskey(false);
        setRemoving("");keys.refresh();a.setNote(text("Passkey removed.","通行密钥已移除。"));
      })}>{text("Confirm removal","确认移除")}</button> <button disabled={a.busy} onClick={()=>setRemoving("")}>{text("Cancel","取消")}</button></div>:
      <button disabled={a.busy} onClick={()=>setRemoving(k.id)}>{text("Remove","移除")}</button>}
    </li>)}</ul></>}
    <div className="security-fallback"><h2>{text("Authenticator app","验证器")}</h2>
      <p>{text("Choose Authenticator code at sign-in to use your six-digit code.","登录时可选择验证器代码，输入六位数字即可。")}</p>
    </div>
  </section>;
}

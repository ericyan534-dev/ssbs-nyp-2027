import {useEffect,useState,useSyncExternalStore} from "react";
import {api,Button,Feedback,Field,useAction} from "../../packages/ui/forms";
import {getLocale,subscribeLocale} from "../../packages/i18n/locale";
import {registerPasskey,supportsPasskeys} from "./passkey-client";
import {StaffAccess} from "./StaffAccess";

const base="/api/v1/admin/auth/passkey/setup";
export function FirstPasskey(){
  const en=useSyncExternalStore(subscribeLocale,getLocale,getLocale)==="en", a=useAction();
  const [username,setUsername]=useState(""),[phase,show]=useState<"loading"|"ready"|"unavailable"|"failed"|"done">("loading");
  const [retry,reload]=useState(0);
  const [invitation]=useState(()=>new URLSearchParams(location.hash.slice(1)).get("invite"));
  const signin=location.hostname.startsWith("admin.")?"/":"/admin";
  useEffect(()=>{
    let active=true;
    history.replaceState(history.state,"",location.pathname+location.search);
    (async()=>{
      try{
        let user;
        if(invitation)try{user=await api(base+"/claim",{invitation})}catch(error:any){if(error.status!==403)throw error}
        user??=await api(base+"/status");
        if(active){setUsername(user.username||"");show(user.username?"ready":"unavailable")}
      }catch{if(active)show("failed")}
    })();
    return ()=>{active=false};
  },[invitation,retry]);
  return <StaffAccess showStudentLink={false} studentUrl={location.hostname.startsWith("admin.")?"https://ssbs.app/":"/"}>
    <div className="access-flow">
      <h1>{phase==="done"?(en?"Touch ID is ready":"触控 ID 已就绪"):(en?"Set up Touch ID":"设置触控 ID")}</h1>
      {phase==="loading"?<p role="status">{en?"Opening setup…":"正在打开设置…"}</p>:
      phase==="failed"?<><p role="alert">{en?"Couldn’t connect to the production office.":"暂时无法连接制作办公室。"}</p><Button onClick={()=>{show("loading");reload(n=>n+1)}}>{en?"Try again":"重试"}</Button></>:
      phase==="unavailable"?<><p>{en?"Open the private setup page in the browser authorized for your account. You can also manage passkeys after signing in.":"请在已获授权的浏览器中打开专用设置页面，也可登录后管理通行密钥。"}</p><a className="access-action" href={signin+"#security"}>{en?"Go to sign-in":"前往登录"}</a></>:
      phase==="done"?<><p role="status">{en?"Your passkey is saved. Sign in to ":"通行密钥已保存。下次登录 "}<b>{username}</b>{en?" using your password and Touch ID.":" 时即可使用密码和触控 ID。"}</p><a className="access-action" href={signin}>{en?"Continue to sign-in":"前往登录"}</a></>:
      supportsPasskeys()?<form className="access-form" onSubmit={e=>{
        e.preventDefault();const input=e.currentTarget.elements.namedItem("password") as HTMLInputElement;
        a.run(async()=>{await registerPasskey({username,password:input.value});input.value="";show("done")});
      }}>
        <p>{en?"Enter the password for ":"输入 "}<b>{username}</b>{en?", then follow the Touch ID prompt on your Mac.":" 的密码，然后按 Mac 提示使用触控 ID。"}</p>
        <input type="text" hidden name="username" autoComplete="username" value={username} readOnly/>
        <Field label={en?"Admin password":"管理员密码"} name="password" type="password" autoComplete="current-password" required/>
        <Feedback a={a}/>
        <Button disabled={a.busy}>{a.busy?(en?"Waiting for your Mac…":"正在等待 Mac 确认…"):(en?"Continue with Touch ID":"使用触控 ID 继续")}</Button>
        <a className="access-link" href={signin}>{en?"Back to sign-in":"返回登录"}</a>
      </form>:<p>{en?"This browser can’t create passkeys. Use the authenticator at sign-in or open setup in a supported Mac browser.":"当前浏览器不支持通行密钥。请使用验证器登录，或在支持的 Mac 浏览器中设置。"}</p>}
    </div>
  </StaffAccess>;
}

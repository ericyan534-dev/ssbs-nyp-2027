import {api} from "../../packages/ui/forms";
import {getLocale} from "../../packages/i18n/locale";

const endpoint="/api/v1/admin/auth/passkey";
export function preferPasskey(on?:boolean) {
  try{
    if(on!==undefined)localStorage.setItem("nyp:staff-signin-method",on?"passkey":"code");
    return localStorage.getItem("nyp:staff-signin-method")==="passkey";
  }catch{return false}
}
export function supportsPasskeys(){return window.isSecureContext && !!window.PublicKeyCredential}
function promptError(error:unknown) {
  const name=error instanceof Error ? error.name : "";
  if(name==="InvalidStateError")return new Error(getLocale()==="en"?"This passkey is already registered.":"此通行密钥已添加。");
  return new Error(getLocale()==="en"?"The passkey prompt didn’t complete. Try again or use your authenticator code.":"通行密钥验证未完成。请重试或使用验证器代码。");
}
export async function registerPasskey(first?:{username:string;password:string}){
  const path=endpoint+(first?"/setup":"/register");
  const {startRegistration}=await import("@simplewebauthn/browser");
  const options=await api(path+"/options",first||{});
  const credential=await startRegistration({optionsJSON:options}).catch(err=>{throw promptError(err)});
  await api(path+"/verify",credential);
  preferPasskey(true);
}
export async function signInWithPasskey(input:Record<string,FormDataEntryValue>){
  const {startAuthentication}=await import("@simplewebauthn/browser");
  const options=await api(endpoint+"/login/options",{username:input.username,password:input.password});
  const credential=await startAuthentication({optionsJSON:options}).catch(err=>{throw promptError(err)});
  await api(endpoint+"/login/verify",credential);
  preferPasskey(true);
}

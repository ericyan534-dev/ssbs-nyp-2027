import {useState} from "react";
import {getLocale} from "../../packages/i18n/locale";
import {api,Feedback,useAction} from "../../packages/ui/forms";

export function SalesExport(){
  const a=useAction(), en=getLocale()==="en";
  const [reauth,setReauth]=useState(false);
  async function download(){
    setReauth(false);
    const response=await fetch("/api/v1/admin/export/sales?lang="+getLocale(),{credentials:"same-origin",cache:"no-store"});
    if(!response.ok){
      const body=await response.json().catch(()=>({}));
      setReauth(response.status===401 || body.error==="请重新登录以确认此操作");
      throw new Error(body.error || (en?"Download failed. Try again.":"下载失败，请重试。"));
    }
    const link=document.createElement("a"),url=URL.createObjectURL(await response.blob());
    link.href=url;
    link.download="SSBS-sales-"+new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"}).format(Date.now())+".csv";
    document.body.append(link);link.click();link.remove();
    window.setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  return <div className="sales-export">
    <div><button type="button" disabled={a.busy} onClick={()=>a.run(download)}>{a.busy?(en?"Preparing CSV…":"正在生成 CSV…"):(en?"Export sales CSV":"导出销售明细 CSV")}</button>
      <span>{en?"Sales exclude disabled tickets.":"销售金额已扣除停用票。"}</span></div>
    <Feedback a={a}/>
    {reauth&&<button type="button" disabled={a.busy} onClick={()=>a.run(async()=>{await api("/api/v1/admin/auth/logout",{});location.reload()})}>{en?"Sign in again":"重新登录"}</button>}
  </div>;
}

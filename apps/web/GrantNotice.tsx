import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {getLocale} from "../../packages/i18n/locale";
import {api, useData} from "../../packages/ui/forms";
import {Fireworks} from "./Fireworks";
import "./grant-notice.css";

type Grant = {id:string; count:number; ranges:[number,number][]};
const endpoint="/api/v1/me/ticket-grants";
const pad=(n:number)=>String(n).padStart(8,"0");
const receiptKey="nyp:unconfirmed-grant-dismissals";
const dismissed=new Set<string>();
try {
  const stored=JSON.parse(sessionStorage.getItem(receiptKey)||"[]");
  if(Array.isArray(stored))for(const id of stored)if(typeof id==="string")dismissed.add(id);
}catch{}
function remember(){try{sessionStorage.setItem(receiptKey,JSON.stringify([...dismissed].slice(-100)))}catch{}}
async function acknowledge(ids:string[]){
  try{
    const response=await fetch(endpoint+"/seen",{method:"POST",credentials:"same-origin",cache:"no-store",keepalive:true,
      headers:{"Content-Type":"application/json"},body:JSON.stringify({ids})});
    if(response.ok){for(const id of ids)dismissed.delete(id);remember()}
  }catch{/* Retry only when the server returns these still-unread IDs to their owner. */}
}

function Offer({grants,onClose}:{grants:Grant[];onClose:(view:boolean)=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const en=getLocale()==="en", count=grants.reduce((total,g)=>total+g.count,0);
  useLayoutEffect(()=>{const d=ref.current;d?.showModal();d?.querySelector<HTMLButtonElement>(".grant-view")?.focus({preventScroll:true});return ()=>d?.close()},[]);
  return <dialog className="grant-offer" ref={ref} aria-labelledby="grant-offer-title" onCancel={e=>{e.preventDefault();onClose(false)}}>
    <div className="grant-admission"><img className="grant-print" src="/programme/theatre-poster.webp" alt=""/>
      <div className="grant-invite"><div className="grant-edition"><img src="/mark.svg" alt=""/>{en?"New Year Party 2027":"2027 新年晚会"}</div>
        <button className="grant-close" aria-label={en?"Close":"关闭"} onClick={()=>onClose(false)}>×</button>
        <h2 id="grant-offer-title">{en?"You’ve received "+count+(count===1?" ticket.":" tickets."):"你收到了 "+count+" 张抽奖券。"}</h2>
        <p>{en?"The student government has added these raffle tickets to your account.":"学生会已将这些抽奖券发放至你的账户。"}</p>
        <div className="grant-ranges">{grants.flatMap(g=>g.ranges.map(([first,last])=><div key={first}>{pad(first)}{last!==first&&" – "+pad(last)}</div>))}</div>
        <div className="grant-controls"><button autoFocus className="grant-view" onClick={()=>onClose(true)}>{en?"View my tickets":"查看我的抽奖券"} →</button>
        <button className="grant-later" onClick={()=>onClose(false)}>{en?"Later":"稍后查看"}</button></div>
      </div></div><Fireworks className="grant-sky"/>
  </dialog>;
}

export function GrantNotice({path}:{path:string}){
  const [offer,setOffer]=useState<Grant[]>([]), [version,refresh]=useState(0);
  useEffect(()=>{
    let active=true;
    const controller=new AbortController();let busy=false;
    async function load(){
      if(document.hidden||busy)return;
      busy=true;
      try{
        const items:Grant[]=await api(endpoint,undefined,"GET",undefined,controller.signal);
        if(!active)return;
        const retry=items.filter(g=>dismissed.has(g.id)).map(g=>g.id);
        if(retry.length)void acknowledge(retry);
        setOffer(items.filter(g=>!dismissed.has(g.id)));
      }catch(e:any){if(active&&e.status===401)setOffer([])}
      finally{busy=false}
    }
    void load();
    const timer=setInterval(load,60000);
    document.addEventListener("visibilitychange",load);window.addEventListener("online",load);
    return ()=>{active=false;controller.abort();clearInterval(timer);document.removeEventListener("visibilitychange",load);window.removeEventListener("online",load)};
  },[path,version]);
  if(!offer.length)return null;
  return <Offer grants={offer} onClose={view=>{
    const ids=offer.map(g=>g.id);ids.forEach(id=>dismissed.add(id));remember();setOffer([]);
    void acknowledge(ids).then(()=>{if(!view)refresh(v=>v+1)});
    if(view&&path!=="/tickets")location.assign("/tickets");
  }}/>;
}

export function ReplayGrant(){
  const latest=useData(endpoint+"?latest=1");
  const [open,setOpen]=useState(false);
  if(!latest.data?.length)return null;
  return <><button type="button" className="grant-replay" onClick={()=>setOpen(true)}>
    {getLocale()==="en"?"Replay ticket notification":"重看赠票通知"}</button>
    {open&&<Offer grants={latest.data} onClose={()=>setOpen(false)}/>}</>;
}

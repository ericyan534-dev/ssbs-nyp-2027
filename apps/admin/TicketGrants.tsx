import { useEffect, useRef, useState } from "react";
import { getLocale } from "../../packages/i18n/locale";
import { api, useData } from "../../packages/ui/forms";

type Recipient = {id:string; name:string; room:string; hint:string};
type Issued = {id:string; count:number; first:number; last:number};
type Recent = {id:string; name:string; room:string; count:number};
const endpoint="/api/v1/admin/ticket-grants";
const pad=(n:number)=>String(n).padStart(8,"0");

export function TicketGrants({operator}:{operator:string}) {
  const en=getLocale()==="en", copy=(english:string,chinese:string)=>en?english:chinese;
  const tickets=(n:number)=>en?n+(n===1?" ticket":" tickets"):n+" 张抽奖券";
  const [query,search]=useState(""),[lookup,setLookup]=useState("");
  const [person,select]=useState<Recipient|null>(null),[quantity,setQuantity]=useState("1");
  const [review,setReview]=useState(false),[issued,setIssued]=useState<Issued|null>(null);
  const [busy,working]=useState(false),[error,setError]=useState("");
  const key=useRef(""),lock=useRef(false),title=useRef<HTMLHeadingElement>(null);
  const history=useData(endpoint);
  const results=useData(lookup?"/api/v1/admin/grant-recipients?q="+encodeURIComponent(lookup):"");
  const matching=lookup===query.trim() ? results.data as Recipient[]|null : null;
  const count=Number(quantity), storage="nyp:grant-confirmation:"+operator;
  useEffect(()=>{const timer=setTimeout(()=>setLookup(query.trim()),170);return ()=>clearTimeout(timer)},[query]);
  useEffect(()=>{if(review||issued)title.current?.focus()},[review,issued]);

  function prepare() {
    if(!person){setError(copy("Select the recipient before continuing.","请先选择收票人。"));return}
    if(!Number.isInteger(count)||count<1||count>500)return;
    const fingerprint=person.id+"/"+count;
    let previous;
    try {previous=JSON.parse(sessionStorage.getItem(storage)||"null")}catch{}
    key.current=previous?.fingerprint===fingerprint ? previous.key : crypto.randomUUID();
    try {sessionStorage.setItem(storage,JSON.stringify({fingerprint,key:key.current}))}catch{}
    setError("");setReview(true);
  }
  async function confirm(){
    if(lock.current||!person)return;
    lock.current=true;working(true);setError("");
    try {
      const result=await api(endpoint,{recipient:person.id,count},"POST",key.current);
      setIssued(result);setReview(false);history.refresh();
      try {sessionStorage.removeItem(storage)}catch{}
    }catch(e:any){setError(e.message)}
    finally{lock.current=false;working(false)}
  }
  function reset(){setIssued(null);select(null);setQuantity("1");search("");setError("")}

  return <div className="grant-desk"><section>
    {issued&&person ? <>
      <h2 tabIndex={-1} ref={title}>{copy("Tickets issued","赠票已发放")}</h2>
      <p>{person.name} · {person.room}</p><strong>{tickets(issued.count)}</strong>
      <p className="grant-numbers">{pad(issued.first)}{issued.first!==issued.last && " – "+pad(issued.last)}</p>
      <p>{copy("The tickets are in the account. One email receipt covers this issue.","赠票已存入账户，本次发放共一封凭证邮件。")}</p>
      <button className="grant-primary" onClick={reset}>{copy("Issue more tickets","继续发放")}</button>
    </> : review&&person ? <>
      <h2 tabIndex={-1} ref={title}>{copy("Review this issue","核对发放信息")}</h2>
      <p><strong>{tickets(count)}</strong><br/>{person.name} · {person.room}<br/>{person.hint}</p>
      <p>{copy("Issuing adds eligible tickets to this account and sends one email receipt.","确认后，抽奖券将存入该账户并参与正式抽奖，系统会发送一封凭证邮件。")}</p>
      <div className="grant-actions"><button className="grant-primary" disabled={busy} onClick={confirm}>{busy?copy("Issuing…","正在发放…"):copy("Issue "+tickets(count),"确认发放 "+tickets(count))}</button>
      <button disabled={busy} onClick={()=>{setReview(false);setError("")}}>{copy("Edit","修改")}</button></div>
    </> : <form onSubmit={e=>{e.preventDefault();prepare()}}>
      <label htmlFor="grant-find">{copy("Recipient","收票人")}</label>
      <input id="grant-find" type="search" autoComplete="off" maxLength={100} placeholder={copy("Search by name or class / office","按姓名或班级／办公室查找")} value={query} onChange={e=>{search(e.target.value);select(null);setError("")}}/>
      {query.trim() && <div aria-label={copy("Matching accounts","匹配的账户")}>
        {results.error && lookup===query.trim()?<p role="alert">{results.error} <button type="button" onClick={results.refresh}>{copy("Retry","重试")}</button></p>:!matching?<p role="status">{copy("Searching…","正在查找…")}</p>:!matching.length?<p role="status">{copy("No matching account. Try another name or class.","未找到匹配的账户，请更换姓名或班级。")}</p>:
        matching.map(u=><button key={u.id} type="button" className="grant-result" aria-pressed={person?.id===u.id} onClick={()=>{select(u);setError("")}}>
          <span>{u.name}<small>{u.hint}</small></span><span>{u.room}{person?.id===u.id?" ✓":""}</span>
        </button>)}
      </div>}
      <label htmlFor="grant-qty">{copy("Number of tickets","发放张数")}</label>
      <input id="grant-qty" type="number" inputMode="numeric" min={1} max={500} step={1} required value={quantity} onChange={e=>setQuantity(e.target.value)}/>
      <button className="grant-primary" type="submit">{copy("Review issue","核对发放信息")} →</button>
    </form>}
    {error && <p role="alert">{error}</p>}
  </section><aside><h2>{copy("Recent issues","最近发放")}</h2>{history.error?<p role="alert">{history.error} <button onClick={history.refresh}>{copy("Retry","重试")}</button></p>:!history.data?<p role="status">{copy("Loading…","正在打开…")}</p>:history.data.length?history.data.map((g:Recent)=><a key={g.id} href={"#orders?order="+g.id}><span>{g.name}<small>{g.room}</small></span><b>{tickets(g.count)}</b></a>):<p>{copy("No tickets issued yet.","暂无赠票记录。")}</p>}</aside></div>;
}

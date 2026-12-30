import {DrawDoors,type Act} from "../../apps/draw/DrawDoors";
import {useEffect,useState,useRef} from "react";
import {DrawSlide,art,type Winner} from "../../apps/draw/DrawSlide";
import {programme,breakAfter} from "../../packages/awards/lineup";
import {getLocale} from "../../packages/i18n/locale";


type Snapshot={
 total:number;winners:Winner[];at:string;round:number;roundAt?:number;digest?:string;
 status:"ready"|"waiting"|"unavailable"|"invalid"|"drawn";
};
async function requestDraw(previous?:number):Promise<Snapshot>{
 const headers={Authorization:"Bearer "+sessionStorage.getItem("local-rehearsal")};
 const response=previous===undefined
   ? await fetch("/private-show",{headers,cache:"no-store",signal:AbortSignal.timeout(6000)})
   : await fetch("/private-show/run",{method:"POST",headers:{...headers,"Content-Type":"application/json"},
       body:JSON.stringify({previous}),signal:AbortSignal.timeout(6000)});
 if(!response.ok)throw Error("Stage unavailable");
 return response.json();
}

function Countdown({pool,lang}:{pool:Snapshot;lang:number}){
 const [now,tick]=useState(Date.now);
 useEffect(()=>{
   const timer=window.setInterval(()=>tick(Date.now()),100);
   return ()=>clearInterval(timer);
 },[]);
 const seconds=Math.max(0,Math.ceil(((pool.roundAt||0)-now)/1000));
 const title=pool.status==="invalid"?(lang?"核验失败":"Verification failed"):
   pool.status==="unavailable"?(lang?"暂时无法连接信标":"Beacon unavailable"):
   seconds?seconds:(lang?"正在核验":"Verifying");
 return <div className="overture draw-countdown">
   <h1 key={title} className={typeof title==="number"?"seconds":""}>{title}</h1>
   <p>{lang?"随机信标轮次":"drand round"} {pool.round}</p>
 </div>;
}

function Deck({initial}:{initial:Snapshot}){
 const lang=getLocale()==="en"?0:1;
 const [pool,setPool]=useState(initial),[posting,setPosting]=useState(false),[offline,setOffline]=useState(false);
 const [act,enter]=useState<Act|null>(null);
 const [count,progress]=useState(()=>initial.status==="drawn"?Math.max(0,Math.min(10,Number(sessionStorage.getItem("seen-"+initial.round))||0)):0);
 const [pos,go]=useState(-1),[take,replay]=useState(0);
 const screen=useRef<HTMLDivElement>(null);
 const drawn=pool.status==="drawn", waiting=pool.status==="waiting", busy=posting||waiting;
 const grand=act==="grand",first=grand?breakAfter:0,last=grand?programme.length-1:breakAfter-1;
 function fullscreen(){if(document.fullscreenElement)void document.exitFullscreen();else void screen.current?.requestFullscreen?.()}
 function open(act:Act){enter(act);go(-1)}
 function show(i:number){
   if(!drawn||i<first||i>last||i>count)return;
   go(i);progress(n=>Math.max(i+1,n));
 }
 useEffect(()=>{if(drawn)sessionStorage.setItem("seen-"+pool.round,String(count))},[drawn,pool.round,count]);
 async function run(){
   if(busy)return;
   setPosting(true);
   try{
     const next=await requestDraw(offline?undefined:pool.round);
     setOffline(false);setPool(next);
     if(next.status==="waiting"){progress(0);go(-1);enter("special")}
   }catch{setOffline(true)}finally{setPosting(false)}
 }
 useEffect(()=>{
   if(!waiting)return;
   let stopped=false,timer:number;
   async function check(){
     try{
       const next=await requestDraw();
       if(stopped)return;
       setOffline(false);
       if(next.status!=="waiting"){setPool(next);if(next.status==="drawn"){progress(1);go(0);enter("special")}return}
       timer=window.setTimeout(check,260);
     }catch{if(!stopped){setOffline(true);timer=window.setTimeout(check,1500)}}
   }
   timer=window.setTimeout(check,Math.max(0,pool.roundAt!-Date.now()+150));
   return ()=>{stopped=true;clearTimeout(timer)};
 },[waiting,pool.round,pool.roundAt]);
 function begin(){
   if(!drawn)void run();
   else show(Math.max(first,count-1));
 }
 function next(){
   if(!drawn||pos<0)return;
   if(pos===last){enter(null);go(-1)}else show(pos+1);
 }
 useEffect(()=>{
   function press(e:KeyboardEvent){
     if(e.repeat||e.altKey||e.ctrlKey||e.metaKey)return;
     const k=e.key.toLowerCase();
     if(k==="f")fullscreen();
     else if(busy||!act)return;
     else if(k==="home"){enter(null);go(-1)}
     else if(k==="r")replay(t=>t+1);
     else if(pos<0 && (k==="d"||k==="enter"))begin();
     else if(k==="arrowleft" && pos>first)show(pos-1);
     else if(["arrowright","pagedown"," "].includes(k)&&pos>=0)next();
     else return;
     e.preventDefault();
   }
   window.addEventListener("keydown",press);return ()=>window.removeEventListener("keydown",press)
 });
 useEffect(()=>{const prize=programme[pos<0?first:pos+1];if(prize){const image=new Image();image.src=art(prize.file)}},[first,pos]);
 const retry=pool.status==="invalid"||pool.status==="unavailable";
 return <div className="theatre official-projector" ref={screen}>
  {!act?<main className="draw-lobby">
    <header><h1>{lang?"抽奖":"Draw"}</h1><p>{pool.total.toLocaleString("en")} {lang?"张有效票":"eligible tickets"} · {count} / 10 {lang?"已揭晓":"revealed"}</p></header>
    <DrawDoors lang={lang} count={count} enter={open} busy={busy}/>
    <footer>
     <button onClick={fullscreen}>{lang?"全屏":"Full screen"} (F)</button>
     {drawn&&<button onClick={()=>{progress(0);go(-1);enter("special");void run()}} disabled={busy}>{lang?"重新彩排":"New rehearsal"}</button>}
     <a href={"?lang="+(lang?"en":"zh-CN")}>{lang?"EN":"中文"}</a>
    </footer>
  </main>:<>
   <DrawSlide key={pool.round+"-"+pos+"-"+take} special={!grand} total={pool.total} lang={lang}
    index={pos<0&&grand?breakAfter:pos} winner={pos>=0&&drawn?pool.winners[pos]:undefined}>
    {waiting||retry?<Countdown pool={pool} lang={lang}/>:null}
   </DrawSlide>
   {pos<0&&!busy&&<div className="draw-start">
    <button className="roll-button" onClick={begin}>{offline?(lang?"重新连接":"Reconnect"):retry?(lang?"重试本轮":"Retry same round"):count>first?(lang?"继续揭晓":"Resume"):grand?(lang?"开始大奖抽奖":"Start Grand Awards"):(lang?"开始特别奖抽奖":"Start Special Awards")}</button>
   </div>}
   <nav className="transport stage-transport">
    <button disabled={busy} onClick={()=>{go(-1);enter(null)}}>{lang?"返回抽奖":"Back to Draw"}</button>
    {pos>=0&&<><button onClick={()=>replay(t=>t+1)}>{lang?"重播":"Replay"}</button>
    <button onClick={next}>{pos===last?(lang?"完成":"Finish stage"):(lang?"下一个":"Next")} →</button></>}
    <button onClick={fullscreen}>{lang?"全屏":"Full screen"} (F)</button>
   </nav>
  </>}
 </div>
}
export function Draw(){
 const [pool,set]=useState<Snapshot>(),[error,fail]=useState(false);
 useEffect(()=>{
  if(location.hash){sessionStorage.setItem("local-rehearsal",location.hash.slice(1));history.replaceState(null,"",location.pathname+location.search)}
  requestDraw().then(set).catch(()=>fail(true));
 },[]);
 return pool?<Deck initial={pool}/>:<div className="lab-message">{error?<>Open the private rehearsal link on this Mac. <a href="/activities">Activities</a></>:"Preparing stage…"}</div>;
}

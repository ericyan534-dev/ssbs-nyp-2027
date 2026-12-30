import {DrawDoors,type Act} from "../draw/DrawDoors";
import {useEffect, useRef, useState} from "react";
import {getLocale} from "../../packages/i18n/locale";
import {api,requestId,useData} from "../../packages/ui/forms";
import {roundTime} from "../../packages/lottery-verifier";
import {DrawSlide,art} from "../draw/DrawSlide";
import {awardSlots,breakAfter,programme} from "../../packages/awards/lineup";

export function DrawScreen({venue=false}:{venue?:boolean}={}) {
  const [act,choose]=useState<Act|null>(()=>new URLSearchParams(location.search).get("act")==="special"?"special":
    new URLSearchParams(location.search).get("act")==="grand"?"grand":null);
  const ref=useRef<HTMLDivElement>(null);
  const screen=useData(venue?"/live/v1/admin/draw-screen":"/api/v1/admin/draw-screen",1200,true);
  const data=screen.data;
  const lang=getLocale()==="en"?0:1;
  const [submitting,send]=useState(false);
  const [take,replay]=useState(0);
  const [message,setMessage]=useState("");
  const [armed,arm]=useState(0);
  const busy=useRef(false), last=useRef(0);
  const count=(data?.index??-1)+1;
  const grand=act==="grand";
  const title=grand && count===breakAfter;
  const index=title?breakAfter:(data?.index??-1);
  const inMenu=!!data?.matches && (data.phase==="FROZEN" || data.phase==="DRAWN") &&
    (!act || (grand && count<breakAfter) || (!grand && (count>breakAfter || data.interlude)));
  function enter(next:Act|null){
    const url=new URL(location.href);
    if(next)url.searchParams.set("act",next);else url.searchParams.delete("act");
    history.replaceState(null,"",url);
    arm(0);setMessage("");choose(next);
  }
  const key=index+"-"+!!data?.interlude;
  function fullscreen(){
    if(document.fullscreenElement)void document.exitFullscreen();
    else void ref.current?.requestFullscreen?.();
  }
  useEffect(()=>{
    if(!message)return;
    const id=window.setTimeout(()=>{arm(0); setMessage("")},armed?10000:4500);
    return ()=>clearTimeout(id);
  },[armed,message]);
  useEffect(()=>{arm(0); setMessage("")},[key,data?.phase]);
  const controls=data?.matches && !screen.error && data.authority===(venue?"venue":"central");
  const ready=controls && data.phase==="FROZEN" && (venue?data.prepared:Date.now()>=roundTime(data.round));
  async function dispatch(action:string,body:{slot?:string;callSeconds?:number}={}){
    if(!venue)return api("/api/v1/admin/event/"+action,body);
    if(action==="draw")return api("/live/v1/admin/draw",{digest:data.digest});
    return api("/live/v1/admin/cue",action==="interlude"
      ? {action:"grand-title",digest:data.digest}
      : {action:"award",id:body.slot,callSeconds:body.callSeconds},"POST",requestId());
  }
  async function cue(action:string,body:object={},first=false){
    if(busy.current)return;
    busy.current=true;send(true);
    arm(0);
    setMessage(action==="draw"?(lang?"正在核验开奖签名…":"Verifying the draw…"):"");
    try{
      await dispatch(action,body);
      if(first)await dispatch("reveal",{slot:awardSlots[action==="interlude"?breakAfter:0].id,callSeconds:120});
      setMessage("");
    }catch{
      setMessage(lang?"请在主持人控制台检查当前进度，再重试。":"Check the host console before trying again.");
    }finally{
      last.current=Date.now();
      busy.current=false;send(false);
      screen.refresh();
    }
  }
  function startGrand(){
    if(!title||!controls||data.phase!=="DRAWN")return;
    if(data.interlude)void cue("reveal",{slot:awardSlots[breakAfter].id,callSeconds:120});
    else void cue("interlude",{},true);
  }
  useEffect(()=>{
    function keyboard(e:KeyboardEvent){
      if(e.metaKey||e.ctrlKey||e.altKey||e.isComposing)return;
      const k=e.key.toLowerCase();
      if(e.target instanceof HTMLButtonElement && (k==="enter"||k===" "))return;
      if(!["home","f","h","?","d","enter","arrowright"," ","pagedown","r","escape"].includes(k))return;
      if(k!=="escape")e.preventDefault();
      if(e.repeat)return;
      if(k==="f")return fullscreen();
      if(busy.current)return;
      if(k==="home"){enter(null);return}
      if(inMenu)return;
      if(k==="escape"){arm(0);setMessage("");return}
      if(k==="h"||k==="?"){
        arm(0);
        setMessage(message?"":lang?"F 全屏　D 开奖　→ 下一张　R 重播　H 隐藏":"F  Full screen   ·   →  Next   ·   Home  Draw menu   ·   R  Replay   ·   H  Hide");
        return;
      }
      if(k==="r"){arm(0);setMessage("");replay(n=>n+1);return}
      if(!controls){
        setMessage(lang?"请检查主持人控制台。":"Check the host console.");
        return;
      }
      if(title){
        if(k==="enter")startGrand();
        return;
      }
      if(data.phase==="FROZEN"){
        if(k==="enter" && ready && armed===data.round)return void cue("draw",{},true);
        if(k!=="d")return;
        const seconds=Math.ceil((roundTime(data.round)-Date.now())/1000);
        if(seconds>0){setMessage(lang?seconds+" 秒后可开奖":"Draw available in "+seconds+"s");return}
        if(!ready)return;
        arm(data.round);
        setMessage(lang?"按 Enter 确认开奖，立即通知 6 位特别奖获奖者。":"Press Enter to draw and notify the six Special Award winners.");
        return;
      }
      if(data.phase!=="DRAWN" || !["arrowright"," ","pagedown"].includes(k) || Date.now()-last.current<350)return;
      const next=data.index+1, slot=awardSlots[next];
      if(!slot)return;
      if(next===breakAfter)enter(null);
      else void cue("reveal",{slot:slot.id,callSeconds:120});
    }
    function cancel(){arm(0);setMessage("")}
    window.addEventListener("keydown",keyboard);
    window.addEventListener("blur",cancel);
    return ()=>{window.removeEventListener("keydown",keyboard);window.removeEventListener("blur",cancel)};
  });
  useEffect(()=>{
    if(!data?.matches)return;
    const next=programme[data.index+1];
    if(next){const image=new Image();image.src=art(next.file)}
  },[data?.index,data?.matches]);
  return <div className="theatre official-projector" ref={ref} onDoubleClick={fullscreen} tabIndex={0}
      aria-label={lang?"按 F 全屏，按 H 查看操作":"Press F for full screen and H for controls"}>
    {inMenu?<main className="draw-lobby" onDoubleClick={e=>e.stopPropagation()}>
      <header><h1>{lang?"抽奖":"Draw"}</h1><p>{data.total.toLocaleString("en")} {lang?"张有效票":"eligible tickets"} · {count} / 10 {lang?"已揭晓":"revealed"}</p></header>
      <DrawDoors lang={lang} count={count} enter={enter} busy={submitting || !controls}/>
      <footer><button onClick={fullscreen}>{lang?"全屏":"Full screen"} (F)</button></footer>
    </main>:<>
    <DrawSlide special={!grand} index={index} winner={title?undefined:data?.winner} key={key+"-"+take} lang={lang} total={data?.total??0}>
      {!data?.matches?<div className="overture"><h1>SSBS 2027</h1></div>:null}
    </DrawSlide>
    {title && controls && <div className="draw-start" onDoubleClick={e=>e.stopPropagation()}>
       <button disabled={submitting} onClick={startGrand}>{lang?"开始大奖抽奖":"Start Grand Awards"}</button>
    </div>}
    {!message && data?.phase==="FROZEN" && controls &&
      <div className="draw-start" onDoubleClick={e=>e.stopPropagation()}>
        {ready ? <>
          <button disabled={submitting} onClick={()=>void cue("draw",{},true)}>{lang?"开始特别奖抽奖":"Start Special Awards"}</button>
          {!venue && <span>{lang?"将立即通知 6 位特别奖获奖者":"The six Special Award winners will be notified immediately"}</span>}
        </> : <span>{lang?"正在等待签名信标，请保持联网":"Waiting for the signed round. Stay connected."}</span>}
      </div>}
    {controls && <nav className="transport stage-transport" onDoubleClick={e=>e.stopPropagation()}>
      <button disabled={submitting} onClick={()=>enter(null)}>{lang?"返回抽奖":"Back to Draw"}</button>
      {data.winner && !title && <button disabled={submitting} onClick={()=>{
        if(count===breakAfter || count===programme.length)enter(null);
        else void cue("reveal",{slot:awardSlots[count].id,callSeconds:120});
      }}>{count===breakAfter || count===programme.length?(lang?"完成":"Finish stage"):(lang?"下一个":"Next")} →</button>}
      <button onClick={fullscreen}>{lang?"全屏":"Full screen"} (F)</button>
    </nav>}
    </>}
    {venue && !message && (!controls || data?.phase==="EMPTY") && <div className="projector-message" role="status">{screen.error?
      (lang?"无法连接现场节点，请检查本机服务":"Venue connection lost. Check the local service."):
      (lang?"正在接收加密演出包，请保持联网":"Waiting for the encrypted show package. Stay connected.")}</div>}
    {message && <div className="projector-message" role="status">{message}</div>}
  </div>;
}

import {breakAfter,programme} from "../../packages/awards/lineup";
import "./draw.css";
export type Act="special"|"grand";
export function DrawDoors({lang,count,enter,busy=false}:{lang:number;count:number;enter:(act:Act)=>void;busy?:boolean}){
  const en=lang===0;
  return <nav className="draw-doors" aria-label={en?"Draw":"抽奖"}>
    {(["special","grand"] as const).map((act,i)=>{
      const grand=act==="grand",start=grand?breakAfter:0,end=grand?programme.length:breakAfter;
      const title=grand?(en?"Grand Award Draw":"大奖抽奖"):(en?"Special Awards Draw":"特别奖抽奖");
      const state=count<start?(en?"After all six Special Awards":"六项特别奖揭晓后开放"):count>=end?(en?"Complete":"已完成"):
        count>start?(en?"Resume":"继续揭晓"):(en?"Open projector":"打开投影");
      return <button key={act} type="button" className={"draw-door "+act} aria-label={title}
          disabled={busy || count<start || count>=end} onClick={()=>enter(act)}>
        <svg viewBox="0 0 160 160" aria-hidden="true">
          {Array.from({length:21},(_,j)=><path key={j} fill="none" stroke="currentColor" d="M80 138 L80 7" transform={"rotate("+((j-10)*7)+" 80 138)"}/>)}
          {[46,52,92,106,110].map(r=><circle key={r} cx="80" cy="138" r={r} fill="none" stroke="currentColor"/>)}
        </svg>
        <span className="door-title">{title}</span>
        <span className="door-caption">{en?(grand?"4 prizes · Third prize to iPad Air":"6 prizes · LEGO to Logitech"):(grand?"4 项 · 三等奖至 iPad Air 特等奖":"6 项 · 乐高至罗技")}</span>
        <span className="door-state">{state}{count>=start&&count<end?"  →":""}</span>
      </button>
    })}
  </nav>
}

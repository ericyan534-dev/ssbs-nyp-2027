import { type CSSProperties, useLayoutEffect, useRef, useState } from "react";
import { cutawayPoint, planPoint } from "../../packages/game-scoring/campus";
import { getLocale, t } from "../../packages/i18n/locale";
import { fromScreen, homeView, mapFrame, maxZoom, moveMap, toScreen, type Camera, type Point } from "./map-camera";
import "./campus-map.css";

type Props = {
  plan:string; cutaway:string; floor:string; pin:Point|null;
  readOnly:boolean; answer?:Point; onChange?:(pin:Point)=>void;
};
const origin={x:0,y:0};
function gesture(touches:Map<number,Point>){
  const [a,b=a]=touches.values();
  return {
    center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},
    span:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y))
  };
}
const paths={
  turn:"M3 11a9 9 0 0 1 15-6l2 2m0-5v5h-5M6 15l6-6 7 7-6 6z",
  fit:"M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  minus:"M5 12h14",plus:"M5 12h14M12 5v14"
};
function Tool({icon,label,disabled,run}:{icon:keyof typeof paths;label:string;disabled?:boolean;run:()=>void}){
  return <button type="button" aria-label={label} title={label} disabled={disabled} onClick={run}>
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[icon]}/></svg>
  </button>;
}
export function CampusMap({plan,cutaway,floor,pin,readOnly,answer,onChange}:Props){
  const en=getLocale()==="en";
  const [angled,angle]=useState(()=>!answer && location.pathname!=="/activities" &&
    !matchMedia("(max-width:810px),(max-width:1000px) and (max-height:540px)").matches);
  const [broken,fail]=useState(""),[attempt,retry]=useState(0);
  const [loaded,ready]=useState(""), [turn,rotate]=useState(false);
  const tilted=angled && broken!==cutaway;
  const url=tilted?cutaway:plan;
  const [size,resize]=useState({width:1,height:1});
  const frame=mapFrame(size.width,size.height,turn);
  const viewport=useRef<HTMLDivElement>(null);
  const camera=useRef<Camera>(homeView);
  const [view,render]=useState(homeView);
  const fingers=useRef(new Map<number,Point>());
  const tap=useRef<Point|null>(null);
  const raf=useRef(0);
  const previousMode=useRef(tilted);
  const position=pin && (tilted?cutawayPoint(pin):pin);
  const marker=position && toScreen(position,frame,view);
  const target=answer && (tilted?cutawayPoint(answer):answer);
  const correct=target && toScreen(target,frame,view);
  const center=toScreen(homeView.center,frame,view);

  function update(next:Camera){
    camera.current=next;
    if(!raf.current)raf.current=requestAnimationFrame(()=>{
      raf.current=0;render(camera.current);
    });
  }
  function relative(e:{clientX:number;clientY:number}):Point{
    const box=viewport.current!.getBoundingClientRect();
    return {x:e.clientX-box.left-box.width/2,y:e.clientY-box.top-box.height/2};
  }
  function resetGestures(){ fingers.current.clear();tap.current=null; }
  useLayoutEffect(()=>{
    const pane=viewport.current!;
    // Cached floor images can paint before the first ResizeObserver delivery.
    // Measure the panel now so the answer marker never starts in the corner.
    const initial=pane.getBoundingClientRect();
    if(initial.width&&initial.height)resize({width:initial.width,height:initial.height});
    const observer=new ResizeObserver(([entry])=>{
      const {width,height}=entry.contentRect;
      if(width&&height){resetGestures();resize({width,height})}
    });
    observer.observe(pane);
    return ()=>{observer.disconnect();cancelAnimationFrame(raf.current);raf.current=0};
  },[]);
  useLayoutEffect(()=>{
    resetGestures();
    if(previousMode.current!==tilted){
      const current=camera.current;
      const c=tilted?cutawayPoint(current.center):planPoint(current.center);
      const next={...current,center:{x:Math.min(1,Math.max(0,c.x)),y:Math.min(1,Math.max(0,c.y))}};
      previousMode.current=tilted;
      camera.current=next;render(next);
    }
    const pane=viewport.current!;
    function wheel(e:WheelEvent){
      if(e.deltaY===0)return;
      e.preventDefault();
      const anchor=relative(e);
      update(moveMap(frame,camera.current,anchor,anchor,Math.exp(-e.deltaY*(e.deltaMode ? .04 : .002))));
    }
    pane.addEventListener("wheel",wheel,{passive:false});
    return ()=>pane.removeEventListener("wheel",wheel);
  },[size,turn,url,tilted]);

  function zoom(factor:number){
    const current=camera.current;
    // Centre a visible pin on zoom in. After a pan, keep exploring the new area.
    const focus=target || position;
    const anchor=focus && factor>1?toScreen(focus,frame,current):origin;
    const visible=Math.abs(anchor.x)<size.width/2 && Math.abs(anchor.y)<size.height/2;
    update(moveMap(frame,current,visible?anchor:origin,origin,factor));
  }
  function put(point:Point){
    if(readOnly || loaded!==url)return;
    const p=tilted?planPoint(point):point;
    if(p.x<0 || p.x>1 || p.y<0 || p.y>1)return;
    const screen=toScreen(point,frame,camera.current);
    // Nudge only as far as needed to keep the whole marker visible.
    const safe={
      x:Math.max(17-size.width/2,Math.min(screen.x,size.width/2-17)),
      y:Math.max(42-size.height/2,Math.min(screen.y,size.height/2-3))
    };
    if(screen.x!==safe.x || screen.y!==safe.y)
      update(moveMap(frame,camera.current,screen,safe));
    onChange?.(p);
  }
  const busy=loaded!==url && broken!==url;
  return <section className="pin-map model-map">
    <div ref={viewport} className="map-viewport" tabIndex={0} role="group" aria-busy={busy}
      style={{
        "--spacing":frame.width*view.zoom*5/112+"px",
        "--offset-x":size.width/2+center.x+"px",
        "--offset-y":size.height/2+center.y+"px"
      } as CSSProperties}
      aria-label={readOnly?(en?"Floor map":"楼层地图"):t("点按地图放置标记。按回车键居中放置，用方向键微调。")}
      onPointerDown={e=>{
        if(e.button!==0)return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const p=relative(e);
        fingers.current.set(e.pointerId,p);
        tap.current=fingers.current.size===1?p:null;
      }}
      onPointerMove={e=>{
        const points=fingers.current;
        if(!points.has(e.pointerId))return;
        const p=relative(e);
        if(tap.current && Math.hypot(p.x-tap.current.x,p.y-tap.current.y)<6)return;
        tap.current=null;
        const before=gesture(points);
        points.set(e.pointerId,p);
        const after=gesture(points);
        update(moveMap(frame,camera.current,before.center,after.center,after.span/before.span));
      }}
      onPointerUp={e=>{
        if(!fingers.current.delete(e.pointerId))return;
        const start=tap.current, end=relative(e);
        tap.current=null;
        if(start && Math.hypot(end.x-start.x,end.y-start.y)<6)
          put(fromScreen(end,frame,camera.current));
      }}
      onPointerCancel={resetGestures}
      onLostPointerCapture={e=>{if(fingers.current.delete(e.pointerId))tap.current=null}}
      onKeyDown={e=>{
        if(e.key==="+"||e.key==="="||e.key==="-"){e.preventDefault();zoom(e.key==="-"?1/1.5:1.5);return}
        if(e.key==="Home"){e.preventDefault();update(homeView);rotate(false);return}
        if(readOnly||!["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Enter"," "].includes(e.key))return;
        e.preventDefault();
        const step=e.shiftKey?16:3;
        const next=fromScreen({
          x:(marker?.x??0)+step*(Number(e.key==="ArrowRight")-Number(e.key==="ArrowLeft")),
          y:(marker?.y??0)+step*(Number(e.key==="ArrowDown")-Number(e.key==="ArrowUp"))
        },frame,view);
        put(next);
      }}>
      <img className="floor-model" key={url+attempt} alt={floor+(en?" floor map":" 楼层地图")} src={url} draggable={false}
        onLoad={()=>ready(url)} onError={()=>{ready("");fail(url)}}
        style={{width:1792,height:1088,visibility:busy||broken===url?"hidden":"visible",
          transform:"translate3d("+center.x+"px,"+center.y+"px,0) translate(-50%,-50%) rotate("+(frame.sideways?90:0)+"deg) scale("+frame.width*view.zoom/1792+")"}}/>
      {correct && loaded===url && <svg className="answer-overlay" width="100%" height="100%" aria-label={en?"Correct location":"正确位置"}>
        <g transform={"translate("+size.width/2+" "+size.height/2+")"}>
          {marker && <line x1={marker.x} y1={marker.y} x2={correct.x} y2={correct.y}
            stroke="#932c23" strokeWidth="2.5" strokeDasharray="5 4"/>}
          <circle cx={correct.x} cy={correct.y} r="12" fill="#135544" stroke="white" strokeWidth="2.5"/>
          <circle cx={correct.x} cy={correct.y} r="4" fill="#fff4df"/>
        </g>
      </svg>}
      {marker && pin && loaded===url && <b className="map-pin" style={{left:"calc(50% + "+marker.x+"px)",top:"calc(50% + "+marker.y+"px)"}}>
        <svg aria-hidden="true" viewBox="0 0 32 42" width="32" height="42">
          <path fill="#c63622" stroke="#fffaea" strokeWidth="2" d="M16 40C13 35 2 24 2 16a14 14 0 1 1 28 0c0 8-11 19-14 24Z"/>
          <circle fill="#fffaea" cx="16" cy="16" r="5.4"/>
        </svg>
        <span className="sr-only" role="status">{t("标记位置 {x}% × {y}%",{x:Math.round(pin.x*1000)/10,y:Math.round(pin.y*1000)/10})}</span>
      </b>}
    </div>
    {busy && <small className="map-message" role="status">{en?"Loading floor…":"正在加载楼层…"}</small>}
    {broken===url && <button className="map-message" type="button" onClick={()=>{fail("");retry(n=>n+1)}}>{en?"Reload map":"重新加载地图"}</button>}
    {broken===cutaway && <small className="map-fallback" role="status">{en?"Showing the plan. Tap 3D to retry.":"已显示平面图，点按 3D 重试。"}</small>}
    <div className="map-tools">
      {[false,true].map(mode=><button key={String(mode)} className="lens-mode" type="button" aria-pressed={mode===tilted}
        aria-label={mode?(en?"3D view":"三维视图"):(en?"Floor plan":"平面图")}
        onClick={()=>{if(mode!==tilted){fail("");angle(mode)}}}>{mode?"3D":"2D"}</button>)}
      <Tool icon="turn" label={en?"Rotate map":"旋转地图"} run={()=>rotate(!turn)}/>
      <Tool icon="minus" label={t("缩小")} run={()=>zoom(1/1.5)} disabled={view.zoom<=1}/>
      <Tool icon="fit" label={en?"Fit whole floor":"显示整个楼层"} run={()=>{rotate(false);update(homeView)}}/>
      <Tool icon="plus" label={t("放大")} run={()=>zoom(1.5)} disabled={view.zoom>=maxZoom}/>
    </div>
  </section>;
}

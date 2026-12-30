import {useState,useRef,useEffect} from "react";
import {createRoot} from "react-dom/client";
import {CampusMap} from "../../apps/web/CampusMap";
import {campusFloors,campusSize} from "../../packages/game-scoring/campus";
import {clueDiagonal,geoScore} from "../../packages/game-scoring/index";
import {floorCredit} from "../../packages/game-scoring/floors";
import {getLocale,switchLanguage} from "./locale";
import "./style.css";

declare const __MEDIA__:string;
declare const __MAP__:string;
type Level=typeof campusFloors[number];
type Pin={x:number;y:number;floor:Level};
const {width,height}=campusSize;
function camera(floor:Level,east:number,north:number){
  return {floor,x:.5+east/width,y:.5-north/height};
}
// Practice cameras only. The official answer key stays at the venue.
const stops=[camera("2F",-44.94,16.497),camera("B1",1.5,-8.2),camera("3F",50.18,12.62)];
const diagonal=clueDiagonal(stops,width,height);
const mapFile=(file:string)=>__MAP__+file+".webp";
const answerFor=(pin:Pin,target:Pin)=>{
  const credit=floorCredit(pin.floor,target.floor);
  return {...geoScore(pin.x,pin.y,target.x,target.y,width,height,diagonal,credit),credit};
};

function CluePhoto({src,en}:{src:string;en:boolean}){
  const [state,setState]=useState<"loading"|"ready"|"failed">("loading");
  const full=useRef<HTMLDialogElement>(null);
  const alt=en?"Campus location":"校园地点";
  return <div className="clue">
    {state!=="failed"&&<img src={src} alt={alt} draggable={false} fetchPriority="high"
      onLoad={()=>setState("ready")} onError={()=>setState("failed")}/>}
    {state==="loading"&&<span role="status">{en?"Loading photo…":"照片加载中…"}</span>}
    {state==="failed"&&<button onClick={()=>setState("loading")}>{en?"Reload photo":"重新加载照片"}</button>}
    {state==="ready"&&<>
      <button className="expand" aria-label={en?"Enlarge photo":"放大照片"} onClick={()=>full.current?.showModal()}>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
          <path d="M2 8V2H8M12 2H18V8M18 12V18H12M8 18H2V12"/>
        </svg>
      </button>
      <dialog ref={full} aria-label={alt}>
        <img src={src} alt={alt} draggable={false}/>
        <button className="collapse" aria-label={en?"Close photo":"关闭照片"} onClick={()=>full.current?.close()}>×</button>
      </dialog>
    </>}
  </div>;
}

function Game(){
  const [lang,setLang]=useState(getLocale);
  const en=lang==="en";
  const [round,advance]=useState(0);
  const [score,total]=useState(0);
  const [floor,choose]=useState<Level>("1F");
  const [pin,place]=useState<Pin|null>(null);
  const [revealed,reveal]=useState(false);
  const [panel,show]=useState<"map"|"photo">("photo");
  const [seen,visit]=useState(false);
  useEffect(()=>{
    const split=matchMedia("(min-width:801px), (min-width:620px) and (orientation:landscape)");
    function adapt(){if(split.matches)visit(true)}
    adapt();
    split.addEventListener("change",adapt);
    return ()=>split.removeEventListener("change",adapt);
  },[]);
  const section=useRef<HTMLHeadingElement>(null);
  const target=stops[round];
  const result=pin&&revealed ? answerFor(pin,target):null;
  const final=round===stops.length-1;
  const shown=result?target.floor:floor;
  const right=pin?.floor===shown;
  const title=en?"Campus Hunt":"校园寻踪";
  const points=score+(result?.score??0);
  const board=useRef<HTMLElement>(null);
  function go(to:"map"|"photo"){
    if(to==="map")visit(true);
    show(to);
    requestAnimationFrame(()=>{
      const focus=to==="map" ? board.current : section.current;
      (focus?.offsetWidth ? focus : board.current)?.focus({preventScroll:true});
    });
  }
  function next(){
    total(final?0:points);
    advance(final?0:round+1);place(null);choose("1F");reveal(false);go("photo");
  }
  useEffect(()=>{document.title=title+" · SSBS";document.documentElement.lang=lang},[lang,title]);
  const viewMap=panel==="map";
  const action=result ? (final?(en?"Play again":"再玩一次"):(en?"Next location":"下一处")):
    pin&&!right?(en?"Back to "+pin.floor:"返回 "+pin.floor):
    pin?(en?"Confirm "+pin.floor:"确认 "+pin.floor):(en?"Tap the map to place a pin":"轻点地图放置标记");
  return <main className={"practice play-campus "+panel+(result?" answered":"")}>
    <header>
      <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.7" aria-hidden="true">
        <path d="M8 48V31l8-5V16l8 7V8l8 9 8-9v15l8-7v10l8 5v17L32 58Z M8 31l24 20 24-20M16 26l16 15 16-15M24 23l8 8 8-8"/>
      </svg>
      <h1>{title}</h1>
      <span className="round">{en?"Round ":"第 "}{round+1} / 3{!en&&" 轮"}</span>
      <button className="language" onClick={()=>{switchLanguage();setLang(getLocale())}}>{en?"中文":"EN"}</button>
    </header>
    <div className="desk">
      <section className="scene">
        <CluePhoto key={round} src={__MEDIA__+(round+1)+".webp"} en={en}/>
        <div className="question">
          <div>
            <h2 ref={section} tabIndex={-1}>{result?(en?"Taken on "+shown:"拍摄于 "+shown):(en?"Where was this taken?":"这是学校的哪里？")}</h2>
            <p>{result?(en?"Your guess":"你的选择")+" · "+pin?.floor:en?"Choose a floor and pin the camera’s position.":"选择楼层，标出相机所在的位置。"}</p>
          </div>
          <button className="primary mobile" onClick={()=>go("map")}>{result?(en?"See result":"查看结果"):(en?"Open map":"打开地图")}<span aria-hidden="true">→</span></button>
        </div>
      </section>
      <section ref={board} tabIndex={-1} className="board" aria-label={en?"Campus map":"校园地图"}>
        <div className="rail">
          <button className="mobile back" onClick={()=>go("photo")}>← {en?"Photo":"照片"}</button>
          {result?<strong>{en?"Camera on ":"相机位置 "}{shown}</strong>:<nav aria-label={en?"Choose floor":"选择楼层"}>
            {campusFloors.map(level=><button key={level} aria-pressed={level===floor}
              className={pin?.floor===level?"marked":""} onClick={()=>choose(level)}>{level}</button>)}
          </nav>}
        </div>
        {(seen||viewMap)&&
          <CampusMap key={round+(result?"answer":"guess")} plan={mapFile("plan-"+shown)} cutaway={mapFile("view-"+shown)} floor={shown}
            pin={right?pin:null} readOnly={!!result} answer={result?target:undefined}
            onChange={p=>place({...p,floor})}/>}
        <div className="decision">
          {result&&<div role="status" className="outcome">
            <strong>{result.score.toLocaleString(lang)} <small>{en?"pts":"分"}</small></strong>
            <span>{right?(en?"Correct floor":"楼层正确"):(en?"You chose ":"你选了 ")+pin!.floor+" · "+Number((result.credit*100).toFixed(2))+(en?"% credit":"% 得分")}<br/>
            {en?result.distance.toFixed(1)+(right?" m away":" m horizontally"): "水平距离 "+result.distance.toFixed(1)+" 米"}</span>
          </div>}
          <button className="primary" disabled={!pin} onClick={()=>{
            if(result)next();else if(pin&&!right)choose(pin.floor);else if(pin){reveal(true);go("map")}
          }}>{action}{pin&&<span aria-hidden="true">→</span>}</button>
        </div>
      </section>
    </div>
    <footer><small className="model-credit">{en?"Model by ":"模型制作 "}<strong translate="no">Indie Quest LTD</strong></small><span aria-live="polite">{final&&result?(en?"Final score":"最终得分"):(en?"Total":"总分")} <b>{points.toLocaleString(lang)}</b> / 15,000</span></footer>
  </main>;
}
createRoot(document.getElementById("root")!).render(<Game/>);

// Cache after the first view is interactive. A failed cache fill never blocks play.
if("serviceWorker" in navigator && !(navigator as any).connection?.saveData){
  window.addEventListener("load",()=>navigator.serviceWorker.register("./offline.js",{scope:"./"}).catch(()=>{}),{once:true});
}

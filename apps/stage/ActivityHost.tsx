import { Panorama, ModelCredit, huntQuestion } from "../web/Panorama";
import { MapInput } from "../web/MapInput";
import { FloorPicker } from "../web/FloorPicker";
import type { Floor } from "../../packages/game-scoring/floors";
import { useRef, useState } from "react";
import { getLocale } from "../../packages/i18n/locale";
import { api, Feedback, requestId, useAction } from "../../packages/ui/forms";
import { VenueParticipation } from "../web/Live";
import { Scene, TimeLeft, roundStates } from "./Scene";
import "./activity-host.css";
declare const __SHOW_LAB__: boolean;

type Tools = {
  data: any;
  connected: boolean;
  refresh?: () => void;
  initialHunt?:string;
  prepareMap?: () => void;
  more: () => void;
  demo?: (route:string, body:any)=>Promise<any>;
};

function MobileMonitor({round:r}:{round:any}){
  const poll=r.mode==="poll", revealed=r.state==="REVEALED";
  return <section className="mobile-monitor">
    <header><span>{roundStates[r.state]}</span>
      {r.count!=null && <span>{r.count} 人已提交</span>}
      {["OPEN","PAUSED"].includes(r.state) && <TimeLeft until={r.deadline} remaining={r.remaining}/>}
    </header>
    <h1 translate="no">{r.views?huntQuestion():r.title}</h1>
    {r.image && (!revealed||poll) && (r.panorama?<Panorama key={r.id} src={r.image} stage heading={r.heading}/>:<img src={r.image} alt="本轮题图"/>)}
    {poll && r.choices?.map((label:string,i:number)=><div className="host-answer" key={i}>
      <span translate="no">{label}</span>
      {r.result?.counts && <strong>{r.result.counts[i]}{r.chart&&r.count ? " · "+Math.round(100*r.result.counts[i]/r.count)+"%" : ""}</strong>}
    </div>)}
    {r.views&&<><ModelCredit/>{revealed&&<p>{r.result.floor}</p>}</>}
    {!poll&&revealed&&<div className="campus">
      <img src={r.plans?.[r.result.floor] || r.map} alt="校园地图"/>
      <b style={{left:r.result.x*100+"%",top:r.result.y*100+"%"}}>◎</b>
    </div>}
  </section>;
}

function ActivityIcon({map}:{map:boolean}){
  return <svg viewBox="0 0 32 32" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
    {map ? <><path d="M3 9l8-3 10 4 8-3v18l-8 3-10-4-8 3zM11 15v9m10-7v11"/>
      <path fill="var(--show-bg)" d="M16 17Q10 11 10 8a6 6 0 0 1 12 0q0 3-6 9Z"/><circle cx="16" cy="8" r="2"/></> :
      <path d="M2 27h28M5 24V14h4v10m5 0V4h4v20m5 0V9h4v15"/>}
  </svg>;
}

export function ActivityHost({data,connected,refresh,prepareMap,more,demo:rehearsal,initialHunt}:Tools){
  const demo=typeof __SHOW_LAB__!=="undefined" && __SHOW_LAB__ ? rehearsal : undefined;
  const en=getLocale()==="en", txt=(a:string,b:string)=>en?a:b;
  const r=data?.round, active=r && r.state!=="FINISHED";
  const [mode,choose]=useState<"poll"|"geo">(initialHunt || r?.mode==="geo"?"geo":"poll");
  const [level,setLevel]=useState("2F");
  const heading=useRef(.5);
  const [photo,setPhoto]=useState(""), [photoFloor,setPhotoFloor]=useState<Floor>("1F");
  const [pin,place]=useState<{x:number;y:number}|null>(null);
  const custom=level==="photo";
  function loadPhoto(file:File){
    setPhoto("");place(null);
    return action.run(async()=>{
      if(!file.size || file.size>6*1024*1024 || !["image/jpeg","image/png","image/webp"].includes(file.type))
        throw Error(txt("Choose a JPEG, PNG or WebP up to 6 MB.","请选择不超过 6 MB 的 JPG、PNG 或 WebP 图片。"));
      const data=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result).split(",")[1]);
        reader.onerror=()=>reject(Error(txt("Choose the photo again.","请重新选择照片。")));
        reader.readAsDataURL(file);
      });
      const payload={data,name:"Campus Hunt",source:"Event host"};
      const uploaded=demo?await demo("photo",payload):await send("assets",payload);
      setPhoto(uploaded.url);
    });
  }
  const [chart,setChart]=useState("ring"), [duration,time]=useState(60);
  const [question,ask]=useState(demo?txt("Which would you rather discover?","你更想发现什么？"):"");
  const [left,setLeft]=useState(demo?txt("New species","新物种"):"");
  const [right,setRight]=useState(demo?txt("New planet","新行星"):"");
  const [saved,pick]=useState(initialHunt || ""),[seeded,seed]=useState(""),[phone,seePhone]=useState(true);
  const action=useAction(),busy=action.busy||!connected;
  const ready=(data?.rounds||[]).filter((item:any)=>item.state==="READY" && item.config.mode===mode && (mode==="geo"||(item.config.format==="single" && item.config.choices?.length===2)));
  const hasCampus=!!data?.campusClues;
  const chosen=ready.find((x:any)=>x.id===saved) || (mode==="geo"&&!hasCampus?ready[0]:null);
  const poll=mode==="poll", livePoll=r?.mode==="poll";
  const pending=useRef<{config:string;key:string;id?:string}|undefined>(undefined);
  const send=(path:string,body:any,key=requestId())=>api("/live/v1/admin/"+path,body,"POST",key);
  const start=()=>action.run(async()=>{
    if(busy || active)return;
    if(poll&&!chosen&&(!question.trim()||!left.trim()||!right.trim()||left.trim()===right.trim()))
      throw Error(txt("Enter a question and two different answers.","填写题目和两个不同的选项。"));
    if(!poll&&!chosen&&custom&&(!photo||!pin))
      throw Error(txt("Choose a photo and pin where it was taken.","请上传照片，并标记拍摄位置。"));
    const locationData=poll?{}:custom?{photo:{image:photo,...pin}}:{heading:heading.current};
    const campusLevel=custom?photoFloor:level;
    if(demo){
      await demo("start",{kind:poll?chart:"geo",lang:en?"en":"zh",level:campusLevel,...locationData,duration,question:question.trim(),a:left.trim(),b:right.trim()});
    }else{
      let id=chosen?.id;
      if(!id){
        if(!poll&&!hasCampus)return;
        const body=!poll?{campusLevel,...locationData,lang:en?"en":"zh",duration}:{mode:"poll",format:"single",title:question.trim(),choices:[left.trim(),right.trim()],duration,chart,showLiveCounts:true};
        const config=JSON.stringify(body);
        // Reuse a prepared round if the venue lost the reply to Open.
        if(pending.current?.config!==config)pending.current={config,key:requestId()};
        const draft=pending.current;
        if(!draft.id) draft.id=(await send("rounds",body,draft.key)).id;
        id=draft.id;
      }
      await send("cue",{action:"open",id});
      pending.current=undefined;
    }
    heading.current=.5;
    if(!poll && custom){setPhoto("");place(null)}
    pick("");seePhone(true);refresh?.();
  });
  const cue=async(name:string)=>demo?demo("cue",{action:name}):send("cue",{action:name,roundId:r.id});
  const run=(name:string)=>action.run(async()=>{
    if(busy||!active)return;
    if(name==="reveal" && r.state!=="LOCKED")await cue("lock");
    await cue(name);
    if(name==="finish"){choose(livePoll?"poll":"geo");if(!demo&&livePoll){ask("");setLeft("");setRight("")}}
    refresh?.();
  });
  const demoLink=demo?"/audience":"/live";
  const lang=en?"en":"zh-CN";
  const incompatible=active&&(!["geo","poll"].includes(r.mode)||data.scene!=="round");
  return <main className="show-host">
    <header className="host-head">
      <strong>SSBS <span>/</span> {txt("Live activities","现场互动")}</strong>
      <a href={"/stage?lang="+lang} target="_blank" rel="noreferrer">{txt("Projector ↗","投影 ↗")}</a>
      <details>
        <summary>{txt("More","更多")} ▾</summary>
        <nav>
          <a href={demoLink+"?lang="+lang} target="_blank" rel="noreferrer">{txt("Audience view ↗","观众视角 ↗")}</a>
          <button type="button" onClick={more}>{txt("Full controls","完整导播台")}</button>
          {demo && <a href="/draw">{txt("Draw","抽奖")}</a>}
          <a href={"?lang="+(en?"zh-CN":"en")}>{en?"中文":"English"}</a>
        </nav>
      </details>
    </header>
    {!connected && <p role="status">{txt("Connecting to the venue…","正在连接现场…")}</p>}
    <Feedback a={action}/>
    {incompatible?<div className="show-setup"><p translate="no">{r.title}</p><button onClick={more}>{txt("Open full controls","打开完整导播台")}</button></div>:
    !active?<section className="show-setup">
      <nav aria-label={txt("Activity","活动")}>
        {(["poll","geo"] as const).map(kind=><button key={kind} aria-pressed={mode===kind}
          onClick={()=>{choose(kind);pick("");action.clearError()}}>
          <ActivityIcon map={kind==="geo"}/>{kind==="poll"?txt("Live poll","现场投票"):txt("Campus hunt","校园寻踪")}
        </button>)}
      </nav>
      <form className={!poll&&hasCampus&&!chosen?"campus-form":""} onSubmit={e=>{e.preventDefault();void start()}}>
        {ready.length>0 && <label>{txt("Prepared rounds","已准备的节目")}
          <select value={chosen?.id||""} onChange={e=>pick(e.target.value)}>
            {!poll&&hasCampus&&<option value="">{txt("New campus hunt","新建校园寻踪")}</option>}
            {poll&&<option value="">{txt("New poll","新建投票")}</option>}
            {ready.map((x:any)=><option value={x.id} key={x.id}>{x.config.views?x.config.floor+" · ":""}{x.config.title}</option>)}
          </select></label>}
        {poll&&!chosen&&<>
          <label className="ask">{txt("Question","问题")}
            <input required value={question} maxLength={100} placeholder={txt("Ask the audience…","向观众提问…")} onChange={e=>ask(e.target.value)}/>
          </label>
          <div className="poll-pair">
            <label><span>A</span><input required aria-label={txt("Choice A","选项 A")} maxLength={35} value={left} placeholder={txt("First choice","选项一")} onChange={e=>setLeft(e.target.value)}/></label>
            <label><span>B</span><input required aria-label={txt("Choice B","选项 B")} maxLength={35} value={right} placeholder={txt("Second choice","选项二")} onChange={e=>setRight(e.target.value)}/></label>
          </div>
        </>}
        {!poll&&hasCampus&&!chosen&&<>
          <div className="hunt-setup">
          <label>{txt("Projector image","大屏题图")}
            <select value={level} onChange={e=>{setLevel(e.target.value);heading.current=.5;action.clearError()}}>
              <option value="photo">{txt("Upload a photo…","上传照片…")}</option>
              <option value="B1">{txt("B1 · Science gallery","B1 · 科学长廊")}</option>
              <option value="1F">{txt("1F · Southeast stairs","1F · 东南楼梯")}</option>
              <option value="2F">{txt("2F · North classroom","2F · 北翼教室")}</option>
              <option value="3F">{txt("3F · Northeast stair tower","3F · 北楼东侧中央梯厅")}</option>
              <option value="4F">{txt("4F · South corridor","4F · 南翼走廊")}</option>
              <option value="5F">{txt("5F · Central gallery","5F · 中央连廊")}</option>
            </select>
          </label>
          </div>
        </>}
        {!chosen && (poll||hasCampus) && <div className="round-options">
          <label>{txt("Time","时间")}
            <select value={duration} onChange={e=>time(+e.target.value)}>
              {[30,60,120,180,300].map(n=><option key={n} value={n}>{n===30?txt("30 sec","30 秒"):n/60+txt(" min"," 分钟")}</option>)}
            </select>
          </label>
          {poll&&<label>{txt("Chart","图表")}
            <select value={chart} onChange={e=>setChart(e.target.value)}>
              <option value="ring">{txt("Doughnut","环形图")}</option>
              <option value="columns">{txt("Columns","柱状图")}</option>
              <option value="dots">{txt("Dots","点阵图")}</option>
            </select>
          </label>}
        </div>}
        {!poll&&hasCampus&&!chosen&&<>
          {custom ? <div className="photo-setup">
            <label>{txt("Projector photo","大屏照片")}
              <input type="file" accept="image/jpeg,image/png,image/webp" disabled={action.busy}
                onChange={e=>{const file=e.currentTarget.files?.[0];if(file)void loadPhoto(file)}}/>
            </label>
            {photo&&<img src={photo} alt={txt("Projector preview","大屏预览")}/>}
            <strong>{txt("Where was it taken?","拍摄位置")}</strong>
            <FloorPicker plans={data.campusPlans} floor={photoFloor} choose={next=>{
              if(next!==photoFloor){setPhotoFloor(next);place(null)}
            }}/>
            <MapInput key={photoFloor} src={data.campusPlans[photoFloor]} value={pin} onChange={place}/>
            <ModelCredit/>
          </div>:<div className="host-look">
            <Panorama key={level} src={data.campusClues[level]} heading={heading.current} onTurn={a=>heading.current=a}/>
            <ModelCredit/>
          </div>}
        </>}
        {(hasCampus||chosen||poll)&&<button className="host-primary" type="submit" disabled={busy||(!chosen&&!poll&&custom&&(!photo||!pin))}>{poll?txt("Start poll","开始投票"):txt("Start hunt","开始寻踪")}</button>}
        {!poll&&!demo&&<button className="setup-custom" type="button" onClick={prepareMap}>{txt("Set up a new map","设置新地图")}</button>}
      </form>
    </section>:<section className="host-live">
      <div className="host-cues">
        {demo&&<button className="view-switch" onClick={()=>seePhone(!phone)}>{phone?txt("Show stage","查看舞台"):txt("Join in","参与互动")}</button>}
        {demo&&r.chart&&r.state==="OPEN"&&seeded!==r.id&&<button className="sample-votes" disabled={busy} onClick={()=>action.run(async()=>{
          await demo("simulate",{id:r.id});seed(r.id)})}>{txt("Add 100 test votes","加入 100 张测试票")}</button>}
        {["OPEN","PAUSED"].includes(r.state)&&<button disabled={busy} onClick={()=>run(r.state==="OPEN"?"pause":"resume")}>
          {r.state==="OPEN"?txt("Pause","暂停"):txt("Resume","继续")}</button>}
        {r.state==="REVEALED"?<button disabled={busy} className="host-primary" onClick={()=>run("finish")}>{txt("Next round","下一轮")}</button>:
          <button className="host-primary" disabled={busy} onClick={()=>run("reveal")}>
            {livePoll?(r.state==="LOCKED"?txt("Show results","公布结果"):txt("End poll","结束投票")):txt("Reveal location","公布位置")}</button>}
      </div>
      <div className={"show-views"+(demo?" has-player":"")+(phone?" phone-view":" stage-view")}>
        <div className="host-monitor"><Scene mini state={data}/></div>
        {!demo&&<MobileMonitor round={r}/>}
        {demo&&<aside><VenueParticipation/></aside>}
      </div>
    </section>}
  </main>;
}

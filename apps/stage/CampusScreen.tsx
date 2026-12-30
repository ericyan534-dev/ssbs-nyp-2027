import { cutawayPoint } from "../../packages/game-scoring/campus";
import { getLocale } from "../../packages/i18n/locale";
import { ModelCredit, Panorama, huntQuestion } from "../web/Panorama";

export function CampusScreen({round:r, clock, status}:any) {
  const en=getLocale()==="en";
  const answer=r.result?.floor ? r.result : null;
  const target=answer && cutawayPoint(answer);
  const total=answer && (answer.points.length + answer.otherFloors);
  return <div className="round-layout hunt-screen">
    <header>
      <span className="scene-mode">{en?"Campus hunt":"校园寻踪"}<i/>{status}</span>
      <span className="round-gauges">
        {r.count!=null && <span>{en?r.count+(r.count===1?" pin":" pins"):r.count+" 人已提交"}</span>}{clock}
      </span>
    </header>
    {answer ? <div className="hunt-reveal">
      <div>
        <h1 translate="no">{answer.floor}</h1>
        <p>{en?answer.points.length+" of "+total+" picked this floor":total+" 人中有 "+answer.points.length+" 人选对楼层"}</p>
        <ModelCredit/>
      </div>
      <div className="hunt-answer-map">
        <img src={r.views[answer.floor]} alt={en?"Correct location":"正确位置"}/>
        <svg viewBox="0 0 112 68" aria-hidden="true">
          {answer.points.map((point:any,i:number)=>{
            const p=cutawayPoint(point);
            return <circle key={i} cx={p.x*112} cy={p.y*68} r={total > 150 ? .6 : 1}/>;
          })}
        </svg>
        <i style={{left:target.x*100+"%",top:target.y*100+"%"}}/>
      </div>
    </div>:<>
      <h1 translate="no">{huntQuestion()}</h1>
      {r.panorama
        ? <Panorama key={r.id} src={r.image} stage heading={r.heading}/>
        : <div className="hunt-photo"><img src={r.image} alt={en?"Location clue":"地点线索"}/></div>}
    </>}
  </div>;
}

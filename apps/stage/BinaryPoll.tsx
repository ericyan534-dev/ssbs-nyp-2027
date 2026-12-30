import { type ReactNode } from "react";
import { t } from "../../packages/i18n/locale";
import "./binary-poll.css";

// The same fixed scale is used on both sides. One dot represents one ballot.
function Cluster({count, total}: {count:number; total:number}) {
  const pitch = 88 / Math.sqrt(Math.max(12,total));
  return <svg viewBox="0 0 100 100" aria-hidden="true">
    {Array.from({length:count},(_,i)=>{
      const a = i*2.399963, r=pitch*.54*Math.sqrt(i+.5);
      return <circle key={i} cx={50+Math.cos(a)*r} cy={50+Math.sin(a)*r} r={pitch*.395} fill="currentColor"/>;
    })}
  </svg>;
}

export function BinaryPoll({round:r,status,clock}:{round:any;status:string;clock:ReactNode}) {
  const counts:number[]|undefined=r.result?.counts;
  const total=counts ? counts[0]+counts[1] : 0;
  const first=total ? Math.round(100*counts![0]/total) : 0;
  const percentages=[first,total ? 100-first : 0];
  const kind=r.chart || "ring";
  return <section className={"auditorium vote-"+kind}>
    <header>
      <span>{t("现场投票")} · {status}</span>
      {clock}
      {r.count!=null && <span>{t(r.count===1?"共 1 人投票":"共 {n} 人投票",{n:r.count})}</span>}
    </header>
    <h1 translate="no" className={r.title.length>58 ? "extended" : ""}>{r.title}</h1>
    <div className="tally-art">
      {kind==="ring" && <div className="split-ring">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="38" stroke={total?"var(--b)":"#dedbd2"}/>
          <circle cx="50" cy="50" r="38" stroke="var(--a)" transform="rotate(-90 50 50)" pathLength="100"
            strokeDasharray={(total?100*counts![0]/total:0)+" 100"}/>
        </svg>
      </div>}
      <div className="answer-pair">
        {r.choices.map((label:string,i:number)=><div key={i} className="answer-side">
          {kind==="dots" && <Cluster count={counts?.[i]||0} total={total}/>}
          {kind==="columns" && <div className="pillar"><i style={{height:(total?counts![i]*100/total:0)+"%"}}/></div>}
          <div className="choice-label">
            <span>{i ? "B":"A"}</span><strong translate="no">{label}</strong>
          </div>
          {counts && <div className="choice-stat"><b>{total ? percentages[i]+"%" : "—"}</b><small>{t(counts[i]===1?"1 票":"{n} 票",{n:counts[i]})}</small></div>}
        </div>)}
      </div>
    </div>
    <footer>{!counts ? "投票结束后公布结果" : !total ? "等待第一票" : kind==="dots" ? "每个点代表一票" : ""}</footer>
  </section>;
}

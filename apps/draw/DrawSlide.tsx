import type {CSSProperties,ReactNode} from "react";
import {programme,breakAfter} from "../../packages/awards/lineup";
import "./draw.css";

export type Winner={number:string;name:string;room:string};
export const art=(file:string)=>"/programme/regular-2027/"+file;
function Fanlight(){
 return <svg aria-hidden="true" className="fanlight" viewBox="0 0 1600 900" preserveAspectRatio="none">
 <defs>
  <linearGradient id="foil"><stop stopColor="#80613a"/><stop offset=".23" stopColor="#f1cc84"/><stop offset=".48" stopColor="#fff0c0"/><stop offset=".77" stopColor="#d7a559"/><stop offset="1" stopColor="#946030"/></linearGradient>
  <g id="corner" fill="none" stroke="url(#foil)">
    <path d="M0 276V0H276M20 280V129H41V69H69V41H129V20H280" strokeWidth="2"/>
    {Array.from({length:13},(_,i)=><path key={i} d={`M12 12 L${12+Math.cos(i*Math.PI/24)*(i%2?116:134)} ${12+Math.sin(i*Math.PI/24)*(i%2?116:134)}`} />)}
    <path d="M33 263V140H54V82H82V54H140V33H263"/>
  </g>
  <path id="star" d="M0 -13Q1 -2 8 0Q1 2 0 13Q-1 2 -8 0Q-1 -2 0 -13Z" fill="#ffe2a0"/>
 </defs>
 {[0,1,2,3].map(i=><use key={i} href="#corner" transform={`translate(${i%2?1600:0} ${i>1?900:0}) scale(${i%2?-1:1} ${i>1?-1:1})`}/>)}
 <g stroke="url(#foil)" fill="none"><path d="M279 20H1321M279 880H1321M20 279V621M1580 279V621"/></g>
 {Array.from({length:32},(_,i)=><use key={i} href="#star" className="glint" style={{animationDelay:(i*1.23%3)+"s"}} transform={`translate(${i%2?1524-(i*37%54):76+(i*37%54)} ${160+(i*113%590)}) scale(${i%3===0?.85:.39})`}/>)}
 </svg>;
}
function Roll({number}:{number:string}){
 return <div className="reel" aria-label={number}>
  {number.split("").map((digit,i)=><span aria-hidden="true" key={i}>
   <i style={{"--digit":i} as CSSProperties}>{["✧","•","✦","•","✧",digit].map((s,j)=><b key={j}>{s}</b>)}</i>
  </span>)}
 </div>
}

export function DrawSlide({index, winner, lang, total, children, special}:{
  index:number; winner?:Winner; lang:number; total:number; children?:ReactNode; special?:boolean;
}){
 const prize=programme[index];
 const transition=index===breakAfter && !winner;
 return <div className="screen-stock" aria-live="polite" data-cue={transition?"interlude":winner?prize.tier:"opening"}>
  <Fanlight/>
  <header className="festival-line">SSBS &nbsp; / &nbsp; NYP 2027</header>
  {children ?? (winner && prize ? <div className="tribute solo">
    <div className="alcove"><img src={art(prize.file)} alt={prize.name[lang]} /></div>
    <div className="inscription">
      <h1>{prize.rank[lang]}</h1><h2>{prize.name[lang]}</h2>
      <div className="honoree" style={{"--index":0} as CSSProperties}>
        <div className="identity" translate="no">
          <strong style={{fontSize:`min(6cqw, ${72/Math.max(1,[...winner.name].reduce((n,c)=>n+(c.charCodeAt(0)>255?1.6:1),0))}cqw)`}}>{winner.name}</strong>
          <span>{winner.room}</span>
        </div>
        <Roll number={winner.number}/>
      </div>
    </div>
  </div> : <div className="overture">
    <div className="sun" aria-hidden="true">{Array.from({length:41},(_,j)=><i key={j} style={{transform:"rotate("+(j-20)*4.5+"deg)"}}/>)}</div>
    {transition ? <>
      <h1>{lang?"大奖揭晓":"Grand Awards"}</h1>
      <p>{lang?"三等奖 · 二等奖 · 一等奖 · 特等奖":"Third prize · Second prize · First prize · Grand prize"}</p>
    </> : <>
      <h1>{special?(lang?"特别奖抽奖":"Special Awards Draw"):(lang?"新年晚会抽奖":"The New Year Draw")}</h1>
      <p>{total.toLocaleString("en")} {lang?"张有效抽奖券":"eligible tickets"} &nbsp; · &nbsp; {special?breakAfter:programme.length} {lang?"个奖项":"awards"}</p>
    </>}
  </div>)}
 </div>;
}

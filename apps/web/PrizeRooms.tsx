import { useEffect, useRef, useState } from "react";
import { getLocale } from "../../packages/i18n/locale";
import { stages } from "./prize-rooms";

const art = (id: number) => "/programme/prize-2027/" + id + ".png";
const featured = [
  { index: 1, width: 748, height: 934 }, { index: 1, width: 1200, height: 1200 },
  { index: 1, width: 720, height: 720 }, { index: 0, width: 2048, height: 790 },
];

export function PrizeRooms({ programme, checking }: {programme: any; checking: boolean}) {
  const en = getLocale() === "en", locale = en ? 0 : 1;
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [failed, setFailed] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const current: number = programme?.grandPrize?.stage;
  const exhibit = stages[current - 1];
  useEffect(() => { if (detailsOpen && !dialog.current?.open) dialog.current?.showModal(); }, [detailsOpen, exhibit]);
  useEffect(() => { const retry = () => setFailed(""); window.addEventListener("online",retry); return () => window.removeEventListener("online",retry); }, []);
  if (!exhibit) return <section>
    
    <p role="status">{checking ? (en ? "Loading…" : "正在打开…") : programme ? (en ? "The first prize room will open here." : "第一阶段的候选奖品将在这里揭晓。") : (en ? "Reconnect to see the current prizes." : "请联网查看当前候选奖品。")}</p>
    {!checking && <a className="lr-buy" href="/lottery">{en ? "Buy tickets" : "购票"}<span aria-hidden="true">→</span></a>}
  </section>;
  const photo = featured[current - 1];
  const src = art(exhibit.images[photo.index]), name = (en ? exhibit.art : exhibit.zhArt)[photo.index];
  return <section className="lr-spread" aria-labelledby="prize-room-title">
    <a className={"lr-photo "+(current === 1 ? "lr-room-photo" : "lr-studio-photo")} href={src} aria-label={en ? "View original photograph of "+name : "查看"+name+"原图"}>
      {failed !== src ? <img key={src} src={src} width={photo.width} height={photo.height} alt={name} fetchPriority="high" onError={()=>setFailed(src)} /> :
        <span className="lr-photo-error">{en ? "Reconnect to load the photograph." : "重新连接网络即可查看图片。"}</span>}</a>
    <div className="lr-editorial"><div className="lr-copy">
      <div className="lr-heading"><p className="lr-event">{en ? "New Year Party 2027" : "2027 新年晚会"}</p>
      <h1 id="prize-room-title">{exhibit.title[locale]}</h1></div>
      <p className="lr-description">{exhibit.description[locale]}</p>
      <div className="lr-phone-summary"><h2>{name}</h2><p>{exhibit.phoneDescription[locale]}</p></div>
      {checking ? <p role="status">正在打开…</p> : <a className="lr-buy" href="/lottery">{en ? "Buy tickets" : "购票"}<span aria-hidden="true">→</span></a>}
    </div>
    <div className="lr-links"><button type="button" disabled={checking} onClick={()=>setDetailsOpen(true)}>{en ? "Prize shortlist" : "候选奖品"} <span aria-hidden="true">↗</span></button></div></div>
    <dialog className="lr-dialog" ref={dialog} aria-labelledby="shortlist-title" onClose={()=>setDetailsOpen(false)} onClick={e=>{if(e.target===dialog.current)dialog.current?.close();}}>
      {detailsOpen && <div><div className="lr-dialog-heading"><button className="lr-close" type="button" onClick={()=>dialog.current?.close()}>{en ? "Close" : "关闭"} ×</button>
        <h2 id="shortlist-title">{exhibit.title[locale]}</h2></div>
        <p>{exhibit.description[locale]}</p><div className="lr-plates">{exhibit.images.map((id,i)=><img key={id} src={art(id)} alt={(en?exhibit.art:exhibit.zhArt)[i]}/>)}</div>
        <strong>{en ? "Candidate prizes" : "候选奖品"}</strong><ul>{exhibit.names[locale].map(prize=><li key={prize}>{prize}</li>)}</ul>
        <p>{en ? "SSBS will announce the final models and quantities." : "最终型号与数量以校方公告为准。"}</p></div>}
    </dialog>
  </section>;
}

import {DrawDoors,type Act} from "../draw/DrawDoors";
import {useEffect,useState} from "react";
import {programme,breakAfter,awardSlots} from "../../packages/awards/lineup";
import {currentRound,roundTime} from "../../packages/lottery-verifier";
import {getLocale} from "../../packages/i18n/locale";
import {api,Button,Feedback,useAction} from "../../packages/ui/forms";
import {BeaconField,readBeacon} from "./BeaconField";
import {Panel,Flag,word} from "./Desk";
import "./show-desk.css";

export function ShowDesk({data:s,error,refresh}:{data:any;error:string;refresh:()=>void}){
  const en=getLocale()==="en", lang=en?0:1;
  const a=useAction();
  const [now,time]=useState(Date.now);
  useEffect(()=>{const id=setInterval(()=>time(Date.now()),1000);return ()=>clearInterval(id)},[]);
  const count=s.index+1, next=programme[count], slot=awardSlots[count];
  const transition=count===breakAfter && !s.interlude;
  const waiting=s.approval && s.approval.expires>now ? s.approval : null;
  const seconds=s.round?Math.max(0,Math.ceil((roundTime(s.round)-now)/1000)):0;
  const venue=s.authority==="venue", done=s.phase==="PUBLISHED";
  const action=s.phase==="OPEN"?"close":s.phase==="CLOSED"?(s.pending?"review":"freeze"):
    s.phase==="FROZEN"?(venue?"venue":"draw"):done?"":!next?"publish":venue?"venue":transition?"interlude":"reveal";
  const dual=action==="publish";
  const needsLogin=(dual||action==="freeze") && s.freshUntil<=now;
  const blocked=!!error||a.busy||!action||action==="venue"||action==="draw"&&!!seconds||
    needsLogin||dual&&waiting?.mine||action==="freeze"&&s.unresolved>0;
  const copy:Record<string,string[]>={
    close:en?["Close ticket sales","New orders will stop. Check unpaid orders before freezing the pool."]:["结束销售","将停止新订单。冻结号码池前需核对所有未付款订单。"],
    review:en?["Check unpaid orders","Wait five minutes after closing. Check the entire Jinshuju ledger and close confirmed unpaid or never-submitted orders. No issued tickets will change."]:["核对未付款订单","结束销售五分钟后，核对金数据全部流水，关闭确认未付款或未提交的订单。不影响已出票号码。"],
    freeze:en?["Freeze ticket pool","Freeze the reconciled tickets and commit to a future Quicknet round. Each account can win only once across all ten awards."]:["冻结号码池","核对订单后，锁定号码池和未来信标轮次。十个奖项中每个购票账户最多中奖一次。"],
    draw:en?["Start Special Awards","Notify six Special Award winners now. The other four will be notified when Grand Awards begin."]:["开始特别奖抽奖","立即通知六位特别奖获奖者。大奖抽奖开始时再通知其余四位。"],
    interlude:en?["Show Grand Awards slide","Hold the title on screen until the host is ready."]:["显示大奖过场","过场画面会停留到主持人准备好。"],
    reveal:en?["Reveal "+next?.name[0],"Show the name, class or office and ticket on the projector."]:["揭晓 "+next?.name[1],"投影显示姓名、班级或办公室和票号。"],
    venue:en?["Venue has control","Use the event Mac to run the draw and advance the slides."]:["现场节点已接管","请在现场 Mac 上打开离线投影进行开奖和翻页。"],
    publish:en?["Publish draw proof","Two administrators must approve publication of the anonymous entry list and verified results."]:["公示开奖凭据","两位管理员确认后公示匿名号码池和获奖结果。"],
    "":en?["Draw published","All prizes have been revealed."]:["公示完成","所有奖项已揭晓。"],
  };
  const [label,hint]=copy[action];
  async function submit(form:HTMLFormElement) {
    const body:Record<string,unknown>={};
    if(action==="freeze")body.round=currentRound(Date.now())+40;
    if(action==="review")body.confirm=true;
    if(action==="draw" && s.round){
      const file=await readBeacon(new FormData(form).get("beacon"),s.round);
      if(file)body.beacon=file;
    }
    if(action==="reveal"){body.slot=slot.id;body.callSeconds=120}
    if(action!=="draw" && action!=="interlude" && !confirm(label+"?"+(body.round?"  #"+body.round:"")+"\n"+hint))return;
    try{
      const result=await api(action==="review"?"/api/v1/admin/draw-reconcile":"/api/v1/admin/event/"+action,body);
      if(action==="review")a.setNote(en?result.expired+" unpaid orders closed.":"已关闭 "+result.expired+" 笔未付款订单。");
    }finally{refresh()}
  }
  async function offlineProjector(act:Act){
    const link=await api("/api/v1/admin/event-pass",{});
    if(!venue)await api("/api/v1/admin/show-pack");
    const url=new URL("/control",link.venue);
    url.searchParams.set("projector","1");
    url.searchParams.set("act",act);
    url.searchParams.set("lang",en?"en":"zh-CN");
    url.hash="pass="+encodeURIComponent(link.pass);
    location.assign(url.href);
  }
  const proof="/api/v1/draw/proof";
  return <div className="show-desk">
    <header className="show-tools">
      <div><Flag active>{word(s.phase)}</Flag> <span>{s.total.toLocaleString()} {en?"eligible tickets":"张有效票"} · {count} / {programme.length} {en?"revealed":"已揭晓"}</span></div>
    </header>
    {(s.phase==="FROZEN" || s.phase==="DRAWN") && <DrawDoors lang={lang} count={count} busy={a.busy||!!error} enter={act=>{
      if(venue)void a.run(()=>offlineProjector(act));
      else window.open("?act="+act+"&lang="+(en?"en":"zh-CN")+"#draw-screen","_blank","popup,noopener,noreferrer,width=1280,height=720");
    }}/>}
    <div className="show-columns">
      <div>
        <Panel title={en?"Host controls":"主持人控制"}>
          {s.phase==="FROZEN" && !venue && <div className="desk-form">
            {!venue&&<p>{en?"Use the event Mac while online. This transfers draw control to the venue. Stay online until the start button appears.":"请在联网的现场 Mac 上操作。接管后只能在现场开奖。显示开始按钮后即可断网。"}</p>}
            {!venue && s.freshUntil<=now ? <a href="#draw-login" className="desk-link">{en?"Sign in again to transfer control":"重新登录后交接"}</a> :
              <Button disabled={a.busy||!!error} onClick={()=>void a.run(()=>offlineProjector("special"))}>{venue?(en?"Open offline projector":"打开离线投影"):(en?"Transfer to offline projector":"交接到离线投影")}</Button>}
          </div>}
          <form className="desk-form" onSubmit={e=>{e.preventDefault();const form=e.currentTarget;if(!blocked)void a.run(()=>submit(form))}}>
            {!done && <p className="desk-note">{s.phase==="FROZEN"?(en?"Select Special Awards Draw above. F full screen · → next · Home returns to Draw.":"请选择上方「特别奖抽奖」。F 全屏 · → 下一张 · Home 返回抽奖页"):(en?"F full screen · → next · R replay · H help":"F 全屏 · → 下一张 · R 重播 · H 帮助")}</p>}
            {s.winner && <div className="show-current">
              <div>{en?"On screen":"正在投影"} · {programme[s.index].name[lang]}</div>
              <strong translate="no">{s.winner.name}</strong>
              <span translate="no">{s.winner.room} · {s.winner.number}</span>
            </div>}
            {s.interlude&&<p className="show-current">{en?"On screen · Grand Awards":"正在投影 · 大奖揭晓"}</p>}
            {s.unresolved>0 && <p><a className="desk-link" href={s.pending?"#orders?status=AWAITING_PAYMENT":"#orders?status=REVIEW_REQUIRED"}>{s.unresolved} {en?"orders to check":"笔订单待核对"}</a></p>}
            {action==="draw" && <div>
              <p className="show-clock">Quicknet #{s.round} {seconds>0?" · "+seconds+"s":" ✓"}</p>
              <details><summary>{en?"Backup signed file":"备用签名文件"}</summary><BeaconField round={s.round} optional/></details>
            </div>}
            <p>{hint}</p>
            {dual && <p className="desk-note">{s.freshUntil<=now ?
              en?"Sign in again for approval. Use separate browsers for the two admins.":"请重新登录后审批。两位管理员请使用不同浏览器。" :
              waiting ? (waiting.round?"#"+waiting.round+" · ":"")+(waiting.mine?(en?"Waiting for another admin":"等待另一名管理员确认"):(en?"First approval recorded":"已收到首位管理员确认"))+" · "+Math.ceil((waiting.expires-now)/1000)+"s":
              en?"Both admins must have signed in within five minutes.":"两位管理员均需在五分钟内登录。"}</p>}
            {needsLogin && <a className="desk-link" href="#draw-login">{en?"Sign in again":"重新登录"}</a>}
            {error&&<p role="alert">{error}</p>}
            {action==="venue"?null:!done?<Button disabled={blocked}>{a.busy?(en?"Working…":"处理中…"):label}</Button>:
              <a className="desk-link" href={done?"#claims":"#stage"}>{done?(en?"Collection desk":"奖品核销"):(en?"Stage direction":"现场制作")}</a>}
            <Feedback a={a}/>
            {!!s.round && <a className="desk-link" href={proof} download={done?"nyp-published.json":"nyp-record.json"}>
              {done?(en?"Download final proof":"下载公示凭据"):(en?"Save draw record":"保存开奖凭据")}</a>}
          </form>
        </Panel>
        <div className="show-mail"><a href="#mail">{en?"Winner emails":"获奖通知"} ↗</a>
          <span>{s.mail.queued ? s.mail.accepted+" / "+s.mail.queued+(en?" accepted by mail service":" 邮件服务已接收") : en?"Sent when each stage starts":"每轮开始时发送"}</span>
          {!!s.mail.problems && <strong role="alert">{s.mail.problems} {en?"need attention":"封异常"}</strong>}
        </div>
      </div>
      <Panel title={en?"Reveal order":"揭晓顺序"}>
        <ol className="show-order">{programme.map((prize,i)=><li key={prize.file}>
          {i===breakAfter&&<div className="show-break" aria-current={s.interlude?"step":undefined}>{en?"Grand Awards · Title slide":"大奖揭晓 · 过场"}</div>}
          <div className="show-item" aria-current={s.index===i&&!s.interlude?"step":undefined}>
            <span>{i<count?"✓":String(i+1).padStart(2,"0")}</span>
            <b>{prize.name[lang]}</b><small>{prize.rank[lang]}</small>
          </div>
        </li>)}</ol>
      </Panel>
    </div>
  </div>
}

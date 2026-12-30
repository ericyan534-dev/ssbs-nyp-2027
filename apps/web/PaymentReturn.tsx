import { Fireworks } from "./Fireworks";
import { DisabledTickets } from "../../packages/ui/TicketEligibility";
import { useEffect, useRef, useState } from "react";
import { api } from "../../packages/ui/forms";
import { getLocale } from "../../packages/i18n/locale";
import { finishReturn, returnPage, returnReference } from "./checkout-return";
import "./payment-return.css";

type Receipt = { state:"issued"; id:string; fen:number; count:number; first:number; last:number; disabled_ranges?:[number,number][]; downloadable?:boolean };
type State = Receipt | {state:"pending"|"offline"|"login"|"missing"|"review"|"closed"};
const number = (n:number) => String(n).padStart(8,"0");

export default function PaymentReturn() {
  const [ref] = useState(returnReference);
  const [owner,setOwner]=useState(false);
  const paying=owner && new URLSearchParams(location.search).get("pay")==="1";
  const [opened,setOpened]=useState(false);
  const [manual, setManual]=useState(0);
  const [shareState,setShareState]=useState<"ready"|"shared"|"unavailable">("ready");
  const handheld = /Android|iPhone|iPod|iPad|Mobile/i.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const insideWeChat = /MicroMessenger/i.test(navigator.userAgent)
    && !/miniProgram/i.test(navigator.userAgent);
  const needsWeChat = handheld && !insideWeChat;
  const canShare = typeof navigator.share === "function" && shareState !== "unavailable";
  const formUrl=new URL("/api/v1/hosted-checkouts/"+ref+"/open",location.origin).href;
  const [result,set] = useState<State>({state:ref ? "pending":"missing"});
  const [attempt,retry] = useState(0);
  const english = getLocale()==="en";
  const copy=(zh:string,en:string)=>english ? en : zh;
  useEffect(()=>{
    if (!ref) return;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>, busy=false, finished=false, checks=0;
    // Pin the receipt across reloads. Other student pages are now free to navigate.
    const url=new URL(location.href); url.searchParams.set("ref",ref);
    history.replaceState(history.state,"",url);
    const leave=(event:MouseEvent)=>{
      const anchor=event.target instanceof Element && event.target.closest("a[href]");
      if (anchor instanceof HTMLAnchorElement && new URL(anchor.href).origin===location.origin &&
          anchor.href!==formUrl && !anchor.href.includes("payment=return") && !anchor.pathname.includes("/login")) finishReturn(ref);
    };
    document.addEventListener("click",leave,true);
    async function check() {
      if (controller.signal.aborted || busy || finished || document.hidden) return;
      clearTimeout(timer); busy=true;
      try {
        if (!navigator.onLine) { set({state:"offline"}); return; }
        const response=await api("/api/v1/hosted-checkouts/"+ref+"/status",{wait:checks>0,prepare:checks===0 && !manual && url.searchParams.get("pay")==="1",priority:manual>0 && checks===0},"POST",undefined,controller.signal) as State;
        if (!controller.signal.aborted) {
          setOwner(true); set(response); finished=response.state!=="pending";
          if (response.state==="issued") {
            finishReturn(ref);
          }
        }
      } catch (error:any) {
        if (!controller.signal.aborted) {
          if (error.status===401 || error.status===404) setOwner(false);
          finished=error.status===401 || error.status===404;
          set({state:error.status===401 ? "login" : error.status===404 ? "missing" : "offline"});
        }
      } finally {
        busy=false;
        if (!finished && !controller.signal.aborted) timer=setTimeout(check,(checks++ < 24 ? 350 : 3500));
      }
    }
    check(); window.addEventListener("online",check);window.addEventListener("pageshow",check);document.addEventListener("visibilitychange",check);
    return ()=>{document.removeEventListener("click",leave,true);controller.abort();clearTimeout(timer);window.removeEventListener("online",check);window.removeEventListener("pageshow",check);document.removeEventListener("visibilitychange",check);};
  },[ref,attempt,manual]);
  async function shareCheckout() {
    try {
      await navigator.share({title:copy("SSBS 微信购票","SSBS WeChat checkout"),url:formUrl});
      setShareState("shared");
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) setShareState("unavailable");
    }
  }
  const qrUrl = "/api/v1/hosted-checkouts/"+ref+"/qr";
  const qrAlt = copy("此订单的微信购票二维码","Personal WeChat checkout QR code");
  const phoneQr = <figure className="box-phone-qr">
    <img src={qrUrl} width="160" height="160" alt={qrAlt}/>
    <figcaption>{copy("先截屏，再打开微信「扫一扫」，从相册选择截图付款。","Take a screenshot, then open WeChat. In Scan, choose the screenshot from your album to pay.")}</figcaption>
    <a className="box-primary" href="weixin://">{copy("打开微信扫一扫","Open WeChat to scan")}</a>
  </figure>;
  const title = result.state==="issued" ? (result.disabled_ranges?.length ? copy("抽奖券状态","Ticket status") : copy("购票成功","Your tickets are here."))
    : result.state==="pending" && paying && !opened ? copy("微信购票","Pay with WeChat")
    : result.state==="pending" ? copy("正在确认付款","Confirming your payment")
    : result.state==="offline" ? copy("正在等待连接","Waiting for a connection")
    : result.state==="login" ? copy("登录查看抽奖券","Sign in to see your tickets")
    : result.state==="review" ? copy("订单正在核对中","Your payment is under review")
    : result.state==="closed" ? copy("本次支付已关闭","This payment has closed")
    : copy("查看我的抽奖券","Find your tickets");
  return <section className="box-receipt" aria-labelledby="box-title">
    {result.state==="issued" && !result.disabled_ranges?.length && <Fireworks order={result.id}/>}
    <div className="box-receipt-inner">
      <div className="box-title-rule" aria-hidden="true"><i/></div>
      <h1 id="box-title" aria-live="polite">{title}</h1>
      {result.state==="issued" ? <>
        <div className="box-admission">
          <header><span>SSBS</span><span>{copy("新年晚会","New Year Party")} · 2027</span></header>
          <div className="box-numbers"><span>{copy(result.count===1?"抽奖号码":"抽奖号码范围",result.count===1?"Ticket number":"Ticket numbers")}</span>
          <strong>{number(result.first)}{result.count>1 && <><em>–</em>{number(result.last)}</>}</strong></div>
          <footer><span>{copy("共 "+result.count+" 张",result.count+(result.count===1?" ticket":" tickets"))}</span><span>{copy("微信已支付","Paid with WeChat")} · ¥{(result.fen/100).toFixed(2)}</span></footer>
        </div>
        <DisabledTickets ranges={result.disabled_ranges} total={result.count} />
        {result.downloadable !== false && <a className="box-primary" href={"/api/v1/me/download/"+result.id+"/pdf"} download>{copy("下载抽奖券","Download tickets")}</a>}
      </> : <>
        {paying && result.state==="pending" && <div className="box-pay-tools">
          {needsWeChat ? <>
            {canShare && <>
              <p>{copy("在分享菜单中选择微信，发送给「文件传输助手」，再在微信中点开链接付款。","Choose WeChat in the share menu, send the link to File Transfer, then open it in WeChat to pay.")}</p>
              {shareState==="shared" && <a className="box-primary" href="weixin://">{copy("打开微信","Open WeChat")}</a>}
              <button type="button" className={shareState==="shared" ? "box-check-now" : "box-primary"} onClick={shareCheckout}>
                {copy("将购票链接发到微信","Send checkout link to WeChat")}
              </button>
            </>}
            {canShare ? <details>
              <summary>{copy("使用二维码付款","Use a QR code instead")}</summary>
              {phoneQr}
            </details> : phoneQr}
          </> : <>
            <figure><img src={qrUrl} width="160" height="160" alt={qrAlt}/><figcaption>{copy("使用微信扫码购票","Scan with WeChat to buy tickets")}</figcaption></figure>
            <a className="box-primary" href={formUrl} onClick={()=>setOpened(true)}>{copy(opened?"查看微信收银台":"打开微信收银台",opened?"View WeChat checkout":"Open WeChat checkout")}</a>
          </>}
        </div>}
        <p>{result.state==="pending" && paying && needsWeChat ? copy("付款后切回此浏览器查看票号。","After paying in WeChat, switch back to this browser to see your tickets.")
          : result.state==="pending" && paying ? copy("微信付款后将返回此处查看票号。购票凭证也会发送到你的邮箱。","After you pay, return here to see your ticket numbers. We’ll also email your receipt.")
          : result.state==="pending" ? copy("正在向金数据查询。付款成功后，票号会自动出现在这里，请勿重复付款。","We’re checking with Jinshuju. Your numbers will appear here automatically. Please pay only once.")
          : result.state==="offline" ? copy("恢复连接后会自动查询你的票号。","Your tickets will be checked automatically when the connection returns.")
          : result.state==="review" ? copy("工作人员会核对这笔付款，请勿再次支付。","Staff will check this transaction. Please keep your WeChat receipt.")
          : result.state==="closed" ? copy("此笔交易未出票。","No tickets were issued for this transaction.")
          : copy("请使用购票时的账号查看已出的票。","Use the account you bought with to find your issued numbers.")}</p>
        {result.state==="pending" && <button className="box-check-now" onClick={()=>setManual(n=>n+1)}>{copy("已付款？查询票号","Already paid? Check tickets")}</button>}
        {result.state==="login" && <a className="box-primary" href={"/login?next="+encodeURIComponent(returnPage+"&ref="+ref)}>{copy("登录","Sign in")}</a>}
        {result.state==="offline" && <button className="box-primary" onClick={()=>retry(n=>n+1)}>{copy("重新查询","Check again")}</button>}
      </>}
      <a className="box-wallet" href="/tickets">{copy("查看所有抽奖券","View all my tickets")}</a>
    </div>
  </section>;
}

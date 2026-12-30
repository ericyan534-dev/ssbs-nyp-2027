import { getLocale, t } from "../../packages/i18n/locale";
import { useEffect, useState } from "react";
import { api, Button, Feedback, Field, Resource, useAction, useData } from "../../packages/ui/forms";
import { currentRound } from "../../packages/lottery-verifier";
import { EmptyLine, Flag, Panel, Rows, word } from "./Desk";
import { BeaconField, readBeacon } from "./BeaconField";
import { ShowDesk } from "./ShowDesk";
import { Timeline } from "./Ledger";

const actions: Record<string, [string, string][]> = {
  DRAFT: [["open", "开始售票"]],
  OPEN: [["close", "结束销售"]],
  CLOSED: [["freeze", "冻结号码池"]],
  FROZEN: [["draw", "验证信标并分配奖项"]],
  DRAWN: [["reveal", "揭晓下一奖项"], ["end-call", "结束上台邀请"], ["publish", "公示延后奖项"]],
};
const guidance: Record<string, string> = {
  open: "开始售票将锁定奖项的顺序。请核对奖项和截止时间。",
  close: "结束后将停止新订单，已付款及待核对的订单仍需对账。",
  freeze: "登录后五分钟内选择未来的信标轮次并冻结号码池。",
  draw: "系统验证已承诺轮次的 Quicknet 签名，并按奖项顺序一次分配号码。",
  reveal: "本次仅揭晓排在首位的未公布现场奖项。已交接至现场节点时，请在导播台揭晓。",
  "end-call": "选择要结束邀请的现场奖项，领奖记录仍然保留。",
  publish: "两位管理员分别确认后，完整号码清单、随机输入和获奖结果将公开。",
};
type Prize = { id: string; title: string; mode: string; seq: number };
type Proof = { phase: string; round?: number; digest?: string; total?: number };
type Result = { id: string; call_until?: number };

function FreezeOrders() {
  const states = ["AWAITING_PAYMENT", "REVIEW_REQUIRED", "CANCELLING"];
  return <div className="reconcile-links">{states.map(status =>
    <a key={status} href={"#orders?status=" + status}>{t("{state}订单", {state: word(status)})}</a>)}</div>;
}

function StageAction({ proof, prizes, results, refresh }: { proof: Proof; prizes: Prize[]; results: Result[]; refresh: () => void }) {
  const a = useAction(), programme = useData("/api/v1/programme", 15000);
  const [requested, choose] = useState(""), [handoff, setHandoff] = useState(""),
    [copied, setCopied] = useState(false), [clock, tick] = useState(Date.now);
  const fromLink = Number(new URLSearchParams(location.hash.split("?")[1]).get("round"));
  const [round, setRound] = useState(String(Number.isSafeInteger(fromLink) && fromLink > 0 ? fromLink : currentRound(Date.now()) + 200));
  const selectedRound = round;
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!["CLOSED", "FROZEN", "DRAWN"].includes(proof.phase)) return;
    const timer = setInterval(() => tick(Date.now()), 2000);
    return () => clearInterval(timer);
  }, [proof.phase]);
  const byId = new Map(results.map(item => [item.id, item]));
  const live = prizes.filter(item => item.mode === "LIVE");
  const next = live.find(item => !byId.has(item.id));
  const invites = live.filter(item => Number(byId.get(item.id)?.call_until) > clock);
  const options = (actions[proof.phase] || []).filter(([key]) =>
    key === "reveal" ? !!next : key === "end-call" ? invites.length > 0 : key === "publish" ? !next : true);
  const action = options.find(([key]) => key === requested)?.[0] || options[0]?.[0];
  const label = options.find(([key]) => key === action)?.[1] || "";
  if (!action) return <Panel title="公示完成"><p>全部奖项已公示，可下载凭据独立核验获奖号码。</p><a className="desk-link" href="#claims">前往奖品核销</a></Panel>;
  const minRound = currentRound(clock) + 2;
  const blocker = action === "open" && !prizes.length ? "请先添加至少一个奖项。" :
    action === "open" && !programme.data?.channels.length ? programme.error || (programme.data ? "支付渠道尚未启用，完成商户配置后可开始售票。" : "正在核对支付渠道…") :
    action === "open" && !programme.data?.packages.length ? "请先启用至少一个可售套餐。" :
    action === "freeze" && (!Number.isSafeInteger(Number(selectedRound)) || Number(selectedRound) < minRound) ? "所选轮次已过或过近，请改选未来轮次。" :
    action === "draw" && Number(proof.round) > currentRound(clock) ? "正在等待已承诺的信标轮次。" : "";
  async function copyHandoff() {
    try { await navigator.clipboard.writeText(handoff); setCopied(true); }
    catch { document.querySelector<HTMLInputElement>(".approval-handoff input")?.select(); }
  }
  return <Panel title="本阶段操作">
    <p className="action-lead">{guidance[action]}</p>
    <form className="desk-form" onSubmit={event => {
      event.preventDefault();
      if (blocker) return;
      const values = new FormData(event.currentTarget);
      if (!confirm(t("确认{action}？", {action: t(label)}) + "\n" + t(guidance[action]))) return;
      a.run(async () => {
        const body: Record<string, unknown> = {};
        if (action === "open") {
          body.cutoff = Date.parse(String(values.get("cutoff")));
          if (Number(body.cutoff) <= Date.now() + 1000) throw Error("截止时间须晚于当前时间。");
          if (values.get("starts")) body.starts = Date.parse(String(values.get("starts")));
        }
        if (action === "freeze") body.round = Number(selectedRound);
        if (action === "draw" && proof.round) {
          const beacon = await readBeacon(values.get("beacon"), proof.round);
          if (beacon) body.beacon = beacon;
        }
        if (action === "reveal") { body.slot = next?.id; body.callSeconds = Number(values.get("callSeconds")); }
        if (action === "end-call") body.slot = values.get("slot");
        const result = await api("/api/v1/admin/event/" + action, body);
        if (result.pending) {
          const url = new URL(location.href);
          url.hash = "draw";
          setHandoff(url.href); setCopied(false);
          a.setNote("已记录第一位管理员的确认，请交给另一位管理员审批。");
        } else {
          setHandoff("");
          a.setNote(t("已完成：{action}。", {action: t(label)}));
        }
        refresh();
      });
    }}>
      {options.length > 1 && <label className="field">操作<select value={action} onChange={e => {choose(e.target.value); setHandoff(""); a.setNote("");}}>
        {options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>}
      {action === "open" && <>
        <Field label="截止时间（本机时间）" name="cutoff" type="datetime-local" required />
        <Field label="开场时间（本机时间，选填）" name="starts" type="datetime-local" />
        <div className="reconcile-links"><a href="#slots">核对奖项顺序</a>
          {!programme.data?.packages.length && <a href="#packages">套餐管理</a>}
        </div>
      </>}
      {action === "freeze" && <>
        <FreezeOrders />
        <Field label="未来信标轮次" name="round" type="number" value={selectedRound} min={minRound} required
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => {setRound(e.target.value); setTouched(true); setHandoff(""); a.setNote("");}} />
        {fromLink > 0 && !touched && <p className="desk-note">已带入交接链接中的轮次，请核对后确认。</p>}
        {blocker && <button type="button" onClick={() => {setRound(String(currentRound(Date.now()) + 200)); setTouched(true); setHandoff(""); a.setNote("");}}>选用新的未来轮次</button>}
      </>}
      {action === "draw" && proof.round && <BeaconField round={proof.round} optional />}
      {action === "reveal" && <>
        <p className="next-prize">下一奖项 <strong>{next?.title}</strong></p>
        <Field label="上台邀请时长（秒，0 表示不邀请）" name="callSeconds" type="number" min={0} max={600} defaultValue={120} />
        <a className="desk-link" href="#stage">前往现场制作</a>
      </>}
      {action === "end-call" && <label className="field">现场奖项<select name="slot" required>{invites.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>}
      {blocker && <p className="action-blocker" role="status">{blocker}</p>}
      <Button disabled={a.busy || !!blocker}>{a.busy ? "正在提交…" : t("确认{action}", {action: t(label)})}</Button>
      <Feedback a={a} />
      {handoff && action === "publish" && <div className="approval-handoff">
        <Field label="第二位管理员的审批链接" value={handoff} readOnly onFocus={(e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select()} />
        <button type="button" onClick={copyHandoff}>{copied ? "链接已复制" : "复制审批链接"}</button>
      </div>}
    </form>
  </Panel>;
}
function GeneralDesk() {
  const state = useData("/api/v1/draw/proof", 8000), prizes = useData("/api/v1/prizes", 8000),
    results = useData("/api/v1/results", 8000);
  return <Resource r={state}>{(p: Proof) => <>
    <section className="draw-track"><Flag active>{word(p.phase)}</Flag><Timeline phase={p.phase} /></section>
    <div className="desk-columns">
      <Resource r={prizes}>{(list: Prize[]) => <Resource r={results}>{(published: Result[]) =>
        <StageAction key={p.phase} proof={p} prizes={list} results={published}
          refresh={() => { state.refresh(); results.refresh(); prizes.refresh(); }} />}</Resource>}</Resource>
      <Panel title="开奖凭据" variant="proof-register">
        <Rows items={[
          ["Quicknet 轮次", p.round ? "#" + p.round : "待冻结"],
          ["有效号码", p.total?.toLocaleString(getLocale()) ?? "待冻结"],
          ["公示奖项", (results.data?.length ?? "—") + " / " + (prizes.data?.length ?? "—")],
        ]} />
        {p.digest ? <div className="proof-digest"><span>冻结承诺 · SHA-256</span><code>{p.digest}</code></div> :
          <EmptyLine>冻结后可保存承诺摘要，开奖后用它核对原始号码池。</EmptyLine>}
        {p.digest && <a className="desk-link" href="/api/v1/draw/proof"
          download={p.phase === "PUBLISHED" ? "nyp-proof.json" : "nyp-frozen.json"}>
          {p.phase === "PUBLISHED" ? "下载完整公示数据" : "保存冻结凭据"}</a>}
      </Panel>
    </div>
  </>}</Resource>;
}

export function Draw(){
  const show=useData("/api/v1/admin/draw-screen",2500,true);
  if(!show.data) return <div role="status">{show.error|| (getLocale()==="en"?"Loading draw…":"正在读取开奖数据…")}
    {show.error&&<button onClick={()=>location.reload()}>{getLocale()==="en"?"Reload":"刷新"}</button>}</div>;
  if(!show.data.matches || show.data.phase==="DRAFT")return <GeneralDesk/>;
  return <ShowDesk data={show.data} error={show.error} refresh={show.refresh}/>;
}

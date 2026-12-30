import { getLocale, t } from "../../packages/i18n/locale";
import { useEffect, useState } from "react";
import { api, Button, date, Feedback, Field, Resource, useAction, useData } from "../../packages/ui/forms";
import { Panel, Rows, Table } from "./Desk";

type Template = { kind: string; subject: string; body: string; revision: number; fields: string[] };
type Job = { id: string; delivered: string | null; stop_reason: string | null; failure: string | null };
const names: Record<string, string> = { receipt: "购票凭证", winner: "中奖通知" };
const fieldNames: Record<string, string> = { code:"验证码", link:"登录链接", order:"订单号", prize:"奖品名称", number:"中奖号码", numbers:"号码范围", package:"套餐", count:"张数", pdf:"凭证下载链接" };
const jobState = (j: Job) => j.delivered ? "已受理" : j.stop_reason === "suppressed" ? "地址已停发" : j.stop_reason === "expired" ? "凭证已过期" : j.failure ? "等待重试" : "待发送";

function TemplateEditor({ template, refresh }: { template: Template; refresh: () => void }) {
  const [base, setBase] = useState(template);
  const [subject, setSubject] = useState(template.subject);
  const [body, setBody] = useState(template.body);
  const a = useAction();
  return <form className="desk-form" onSubmit={e => {
    e.preventDefault();
    a.run(async () => {
      await api("/api/v1/admin/mail/templates/" + template.kind, { subject, body, revision: base.revision });
      setBase({ ...base, subject, body, revision: base.revision + 1 });
      a.setNote("模板已保存，新邮件将使用此版本。");
      refresh();
    });
  }}>
    <Field label="邮件主题" required maxLength={120} value={subject} onChange={e => setSubject(e.target.value)}/>
    <label className="field"><span>邮件正文</span><textarea required rows={5} maxLength={2200} value={body} onChange={e => setBody(e.target.value)}/></label>
    <small>保留这些字段：{template.fields.map(f => "{{" + f + "}} " + t(fieldNames[f])).join(getLocale() === "en" ? ", " : "、")}</small>
    {template.revision > base.revision && <p role="status">已有新版本。<button type="button" onClick={() => { setBase(template); setSubject(template.subject); setBody(template.body); }}>载入最新模板</button></p>}
    <div className="desk-toolbar"><Button disabled={a.busy || template.revision > base.revision || (body === base.body && subject === base.subject)}>保存模板</Button><span>版本 {base.revision}</span></div>
    <Feedback a={a}/>
  </form>;
}

function Templates({ templates: all, refresh }: { templates: Template[]; refresh: () => void }) {
  // Attendee accounts have no passwords or codes; only receipt and winner mail remain in use.
  const templates = all.filter(t => t.kind !== "reset" && t.kind !== "verify");
  const [kind, select] = useState("receipt");
  const template = templates.find(t => t.kind === kind);
  return <><label className="field"><span>邮件类型</span><select value={kind} onChange={e => select(e.target.value)}>
    {templates.map(t => <option key={t.kind} value={t.kind}>{names[t.kind]}</option>)}
  </select></label>{template && <TemplateEditor key={template.kind} template={template} refresh={refresh}/>}</>;
}

function History() {
  const a = useAction();
  const [input, setInput] = useState("");
  const [results, setResults] = useState<{ email: string; jobs: Job[]; next: string | null } | null>(null);
  function load(email: string, after?: string) {
    a.run(async () => {
      if (!after) setResults(null);
      const page = await api("/api/v1/admin/mail/history", { email, before: after });
      setResults(previous => ({ email, jobs: [...(after ? previous?.jobs || [] : []), ...page.jobs], next: page.next }));
    });
  }
  return <><form className="ledger-tools" onSubmit={e => { e.preventDefault(); load(input.trim()); }}>
    <Field label="学生邮箱" type="email" required autoComplete="off" value={input} onChange={e => setInput(e.target.value)}/>
    <Button disabled={a.busy}>查询通知</Button>
  </form><Feedback a={a}/>{results && <>
    <p>{t("{name} 的通知", {name: results.email})}</p>
    <Table items={results.jobs} empty="该账号暂无通知记录。" cols={[
      ["subject","主题"], ["recipient","收件地址"], ["delivered","状态",(_, j) => jobState(j)],
      ["due","时间",(value,j) => date(j.delivered || value)],
      ["provider_request_id","服务商回执", v => v || "—"],
    ]}/>
    {results.next && <button type="button" disabled={a.busy} onClick={() => load(results.email, results.next!)}>查看更多通知</button>}
  </>}</>;
}

type Blocked = { address: string; reason: string; created: string };
function Suppressions({ refresh }: { refresh: () => void }) {
  const a = useAction();
  const [address, setAddress] = useState(""), [reason, setReason] = useState("");
  const [filter, setFilter] = useState(""), [query, setQuery] = useState("");
  const [after, setAfter] = useState<string | null>(null), [revision, reload] = useState(0);
  const [page, show] = useState<{ entries: Blocked[]; next: string | null } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    show(null); setError("");
    api("/api/v1/admin/mail/suppressions", { address: query, after }, "POST", undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) show(result); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [after, query, revision]);
  function change(action: "block" | "release", target: string) {
    a.run(async () => {
      await api("/api/v1/admin/mail/suppression", { action, address: target, reason });
      setAfter(null); reload(n => n + 1); refresh();
      if (action === "block") { setAddress(""); setReason(""); }
      a.setNote(action === "block" ? "已停发，此地址的待发邮件已取消。" : "已恢复此地址后续邮件的发送。");
    });
  }
  return <>
    <form className="desk-form" onSubmit={e => { e.preventDefault(); change("block", address.trim()); }}>
      <fieldset><Field label="停发地址" required type="email" maxLength={254} value={address} onChange={e => setAddress(e.target.value)}/>
        <Field label="停发原因" required maxLength={160} value={reason} onChange={e => setReason(e.target.value)}/></fieldset>
      <div className="desk-toolbar"><Button disabled={a.busy}>停发此地址</Button><small>该地址的待发邮件将取消。</small></div>
    </form><Feedback a={a}/>
    <form className="ledger-tools" onSubmit={e => { e.preventDefault(); setQuery(filter.trim()); setAfter(null); }}>
      <Field label="查找停发地址" type="email" value={filter} onChange={e => setFilter(e.target.value)}/>
      <button>筛选名单</button>
      {(query || after) && <button type="button" onClick={() => { setQuery(""); setFilter(""); setAfter(null); }}>查看全部</button>}
    </form>
    {error ? <p role="alert">{error} <button onClick={() => reload(n => n+1)}>重新读取</button></p> : !page ? <p role="status">正在读取名单…</p> :
      <><Table items={page.entries} empty={query ? "此地址未停发。" : "停发名单为空。"} cols={[
        ["address","邮箱"], ["reason","原因"], ["created","登记时间",date],
        ["action","操作",(_, item) => <button type="button" disabled={a.busy} onClick={() => change("release", item.address)}>恢复发送</button>],
      ]}/>{page.next && <button type="button" onClick={() => setAfter(page.next)}>下一页地址</button>}</>}
  </>;
}

export function MailOperations() {
  const r = useData("/api/v1/admin/mail/operations", 10000);
  const [tool, select] = useState("history");
  return <Resource r={r}>{(v: any) => <>
    <Panel title="通知查询与设置" action={<span>{v.transport === "capture" ? "本地预览" : "阿里云邮件推送"}</span>}>
      <div className="desk-toolbar" aria-label="邮件工具">{[["history","学生通知"],["templates","邮件模板"],["block","停发名单"]].map(([id,title]) =>
        <button type="button" aria-pressed={tool === id} key={id} onClick={() => select(id)}>{title}{id === "block" ? " · " + v.blocked : ""}</button>
      )}</div>
      {tool === "history" ? <History/> : tool === "templates" ? <Templates templates={v.templates} refresh={r.refresh}/> : <Suppressions refresh={r.refresh}/>}
    </Panel>
    <Panel title="邮件通道"><Rows items={[
      ["发送地址",v.sender || (v.transport === "capture" ? "本地预览" : "待配置")],
      ["最近服务商受理",v.last_accepted ? date(v.last_accepted) : "暂无受理回执"],
      ["排队邮件",v.queued], ["失败待重试",v.failed],
    ]}/></Panel>
  </>}</Resource>;
}

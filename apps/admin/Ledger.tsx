import { DisabledTickets, disabledLabel } from "../../packages/ui/TicketEligibility";
import { reportMetrics } from "../../packages/i18n/report-metrics.ts";
import { getLocale, t } from "../../packages/i18n/locale";
import { useEffect, useRef, useState } from "react";
import {
  date,
  yuan,
  Field,
  Button,
  Resource,
  useData,
} from "../../packages/ui/forms";
import {
  Icon,
  Panel,
  Metrics,
  Rows,
  Table,
  Flag,
  EmptyLine,
  useStaffCommand,
  word,
} from "./Desk";
import { SalesExport } from "./SalesExport";
import { MailOperations } from "./MailOperations";
const fmt = (v: unknown) => Number(v || 0).toLocaleString(getLocale());
type LedgerOrder = {
  disabled_count?: number;
  id: string;
  buyer_name?: string;
  buyer_class?: string;
  buyer_username?: string;
  package_name: string;
  entries: number;
  fen: number;
  status: string;
  created: number;
};
function OrderRegister({ orders, empty, onOpen }: {
  orders: LedgerOrder[];
  empty: string;
  onOpen?: (order: string, trigger: HTMLAnchorElement) => void;
}) {
  if (!orders.length) return <EmptyLine>{empty}</EmptyLine>;
  return <div className="order-register">
    <table role="table">
      <caption className="staff-sr-only">订单与抽奖券</caption>
      <thead role="rowgroup"><tr role="row">
        {["购票人", "套餐", "号码数", "订单金额", "状态", "下单时间"].map(title =>
          <th scope="col" role="columnheader" key={title}>{title}</th>)}
      </tr></thead>
      <tbody role="rowgroup">{orders.map(order => {
        const name = order.buyer_name || order.buyer_username || order.id;
        return <tr key={order.id} role="row">
          <td role="cell" className="register-buyer"><a className="order-buyer"
            href={"#orders?order=" + encodeURIComponent(order.id)}
            aria-label={t("查看 {name} 的订单 {order}", {name, order: order.id})}
            onClick={event => {
              if (onOpen && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                event.preventDefault();
                onOpen(order.id, event.currentTarget);
              }
            }}>
            <span translate="no">{name}</span><Icon name="arrow" />
            {order.buyer_class && <small translate="no">{order.buyer_class}</small>}
          </a></td>
          <td role="cell" className="register-package">{order.package_name}</td>
          <td role="cell" className="register-entries">{fmt(order.entries)}<span aria-hidden="true"> {Number(order.entries) === 1 ? "张票" : "张抽奖券"}</span></td>
          <td role="cell" className="register-amount">{yuan(+order.fen)}</td>
          <td role="cell" className="register-status"><Flag active={!order.disabled_count && order.status === "ENTRIES_ISSUED"}>{order.disabled_count ? disabledLabel(order.disabled_count, Number(order.entries)) : word(order.status)}</Flag></td>
          <td role="cell" className="register-date">{date(order.created)}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}
const phaseSteps = [
  ["DRAFT", "筹备"],
  ["OPEN", "售票"],
  ["CLOSED", "封账"],
  ["FROZEN", "冻结"],
  ["DRAWN", "开奖"],
  ["PUBLISHED", "公示"],
];
export function Timeline({ phase }: { phase: string }) {
  const now = phaseSteps.findIndex(([key]) => key === phase);
  return (
    <ol className="desk-timeline" aria-label="活动进度">
      {phaseSteps.map(([key, title], i) => (
        <li
          className={i < now ? "done" : i === now ? "current" : ""}
          aria-current={i === now ? "step" : undefined}
          key={key}
        >
          <i />
          {title}
        </li>
      ))}
    </ol>
  );
}
const nextAction: Record<string, [string, string, string]> = {
  DRAFT: ["开售前核对奖项", "确认奖项数量、揭晓顺序和领取地点。开始售票后，奖项顺序将锁定。", "slots"],
  OPEN: ["核对售票流水", "按订单、姓名或抽奖号码查询。需要人工核对的付款可从订单列表处理。", "orders"],
  CLOSED: ["核对账目后冻结号码", "处理待支付、退款中和待核对的订单，然后冻结号码池。", "draw"],
  FROZEN: ["等待信标，核验开奖", "号码池已锁定。保存冻结凭据，待约定的信标发布后分配奖项。", "draw"],
  DRAWN: ["按顺序揭晓奖项", "先完成现场奖项的揭晓，再由两位管理员确认晚会后的公示。", "draw"],
  PUBLISHED: ["核对领奖记录", "所有奖项已公示。凭领取凭证核验身份，登记领取与例外处理。", "claims"],
};
function overviewPhase(v: { phase: string; ticketSalesOpen: boolean }) {
  return v.phase === "DRAFT" && v.ticketSalesOpen ? "OPEN" : v.phase;
}
function shiftTask(v: any, role: string) {
  return role === "admin" ? nextAction[overviewPhase(v)] :
    role === "finance" ? ["核对售票流水", "通过购票人、订单号或抽奖号码查账。核对支付结果后，可在订单详情重发收据。", "orders"] :
    role === "claims" ? ["核验领取凭证", "扫描或输入领奖凭证，核对奖项后登记领取。", "claims"] :
    role === "moderator" ? ["进入现场审核", "在现场主机打开导播台，审阅待发弹幕并管理已放行的留言。", "stage"] :
    ["进入现场制作", "在现场主机打开导播台，检查下一条提示和投影画面。", "stage"];

}
function ShiftLinks({ v, role, allowed }: { v: any; role: string; allowed: (key: string) => boolean }) {
  const primary = shiftTask(v, role);
  const links = [
    primary,
    ...[
      ["核对订单", "搜索购票人、订单或抽奖号码", "orders"],
      ["管理开奖", "冻结号码池，按顺序公示奖项", "draw"],
      ["核验领取凭证", "查验奖项并登记领取", "claims"],
      ["打开现场制作", "进入导播台或投影画面", "stage"],
    ].filter(([, , target]) => target !== primary[2] && allowed(target)),
  ];
  return links.map(([title, note, target]) => <a key={target} className="desk-task" href={"#" + target}>
    <Icon name={target} /><span><strong>{title}</strong><small>{note}</small></span><Icon name="arrow" />
  </a>);
}
export function Overview({
  navigate,
  allowed,
  role,
}: {
  navigate: (key: string) => void;
  allowed: (key: string) => boolean;
  role: string;
}) {
  const r = useData("/api/v1/admin/overview", 5000);
  return (
    <Resource r={r}>
      {(v: any) => (
        <>
          <section className="sales-board">
            <div>
              <p>净收入</p>
              <strong>{yuan(Number(v.income_fen))}</strong>
            </div>
            <div className="sales-state">
              <span>销售状态</span>
              <Flag active={v.ticketSalesOpen}>{v.ticketSalesOpen ? t("正在售票") : v.phase === "OPEN" ? t("暂停售票") : word(v.phase)}</Flag>
            </div>
            <Timeline phase={overviewPhase(v)} />
          </section>
          {allowed("orders") && <SalesExport/>}
          <Metrics
            items={[
              ["已发号码", fmt(v.entries)],
              ["订单", fmt(v.orders)],
              ["下单账号", fmt(v.buyers)],
              ["待发邮件", fmt(v.mail_pending)],
            ]}
          />
          {allowed("orders") && (
            <Panel title="最近订单" action={<a className="desk-link" href="#orders">查看全部</a>}>
              <OrderRegister orders={v.recentOrders ?? []} empty="尚无订单。" />
            </Panel>
          )}
          <div className="desk-columns">
            <Panel title="工作入口">
              <ShiftLinks v={v} role={role} allowed={allowed} />
            </Panel>
            <div className="desk-stack">
              <Panel title="晚会日程">
                <Rows
                  items={[
                    ["售票截止", date(v.cutoff)],
                    ["晚会开场", date(v.starts)],
                  ]}
                />
              </Panel>
              {allowed("health") && <StatusSummary navigate={navigate} />}
              {!!v.incidents?.length && (
                <Panel title="最近提醒">
                  <Table items={v.incidents} cols={[
                    ["action", "事件", action => t(incidentNames[action] || action)],
                    ["at", "时间", at => date(at)],
                  ]} />
                </Panel>
              )}
            </div>
          </div>
        </>
      )}
    </Resource>
  );
}
const incidentNames: Record<string, string> = {
  "operations.incident": "服务异常", "operations.recovered": "服务恢复",
  "staff.new_device": "新设备登录", "staff.mfa_failed": "验证器校验失败",
  "payment.review": "支付待核对", "claim.rejected": "领取核验未通过",
};
function StatusSummary({ navigate }: { navigate: (id: string) => void }) {
  const h = useData("/api/v1/admin/health", 8000);
  return (
    <Panel
      title="运行摘要"
      action={
        <button className="table-action" onClick={() => navigate("health")}>
          系统健康
        </button>
      }
    >
      <Resource r={h}>
        {(v: any) => (
          <Rows
            items={[
              ["数据库", v.database === "online" ? "在线" : "未知"],
              [
                "现场最近同步",
                v.last_edge_event ? date(v.last_edge_event) : "等待现场节点",
              ],
              ["待发邮件", fmt(v.mail_backlog)],
              ["服务检查", checkStatus(v)],
            ]}
          />
        )}
      </Resource>
    </Panel>
  );
}
function Detail({
  id,
  role,
  changed,
  close,
}: {
  id: string;
  role: string;
  changed: () => void;
  close: () => void;
}) {
  const r = useData("/api/v1/admin/order/" + encodeURIComponent(id)),
    op = useStaffCommand(() => {
      r.refresh();
      changed();
    });
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [id]);
  return (
    <section className="desk-panel order-detail">
      <header className="panel-heading">
        <h2 ref={heading} tabIndex={-1}>订单详情</h2>
        <button type="button" onClick={close}>返回订单列表</button>
      </header>
      <Resource r={r}>
        {(o: any) => (
          <>
            <div className="detail-title">
              <span>{o.package_name}</span>
              <strong>{yuan(+o.fen)}</strong>
            </div>
            <Rows
              items={[
                ["订单号", o.id],
                ...(o.provider === "jinshuju" ? [["支付渠道", o.wallet || "—"], ["交易号", o.txn || "—"]] as [string,string][] : []),
                ["状态", word(o.status)],
                ["抽奖号码数", fmt(o.entries)],
                ["购票人", <span translate="no">{o.profile?.realName}</span>],
                ["账号编号", <span translate="no">{o.buyer_username}</span>],
                ["班级／办公室", <span translate="no">{o.profile?.className}</span>],
                ["收件邮箱", <span translate="no">{o.profile?.email}</span>],
                ["下单时间", date(o.created)],
              ]}
            />
            <DisabledTickets ranges={o.disabled_ranges} total={Number(o.entries)} />
            <div className="desk-toolbar">
              {o.status === "ENTRIES_ISSUED" && (
                <a
                  className="desk-link"
                  href={
                    "/api/v1/admin/order/" + encodeURIComponent(id) + "/pdf"
                  }
                  download
                >
                  下载号码凭证 PDF
                </a>
              )}
              {[
                ["reconcile", "查询支付方"],
                ["receipt", "重发收据"],
                ["expire", "关闭待付订单"],
                ["refund", "申请或审批全额退款"],
              ]
                .filter(
                  ([key]) =>
                    (key === "reconcile" && o.provider !== "complimentary") ||
                    (key === "receipt" && o.status === "ENTRIES_ISSUED") ||
                    (key === "expire" && o.status === "AWAITING_PAYMENT") ||
                    (key === "refund" && o.provider !== "jinshuju" && o.provider !== "complimentary" &&
                      role === "admin" &&
                      [
                        "ENTRIES_ISSUED",
                        "REVIEW_REQUIRED",
                        "CANCELLING",
                      ].includes(o.status)),
                )
                .map(([k, label]) => (
                  <button
                    key={k}
                    disabled={op.a.busy}
                    onClick={() => {
                      if (
                        (k !== "refund" && k !== "expire") ||
                        confirm(t("确认{action}？", {action: t(label)}))
                      )
                        op.command(
                          "orders/" + id + "/" + k,
                          {},
                          "订单操作已完成。",
                        );
                    }}
                  >
                    {label}
                  </button>
                ))}
            </div>
          </>
        )}
      </Resource>
      {op.feedback}
    </section>
  );
}
export function Orders({ role, initialStatus = "", initialOrder = "" }: { role: string; initialStatus?: string; initialOrder?: string }) {
  const [term, search] = useState(""),
    [query, submit] = useState(""),
    [id, choose] = useState(initialOrder),
    [status, setStatus] = useState(["AWAITING_PAYMENT", "REVIEW_REQUIRED", "CANCELLING"].includes(initialStatus) ? initialStatus : ""),
    filters = "?" + new URLSearchParams({ q: query, status }),
    r = useData("/api/v1/admin/orders" + filters, 5000);
  const origin = useRef<HTMLAnchorElement | null>(null);
  const searchField = useRef<HTMLFormElement>(null);
  const filtered = !!(query || status);
  function clear() {
    search("");
    submit("");
    setStatus("");
    choose("");
    searchField.current?.querySelector("input")?.focus();
  }
  function closeDetail() {
    choose("");
    requestAnimationFrame(() => {
      if (origin.current?.isConnected) origin.current.focus();
      else searchField.current?.querySelector("input")?.focus();
    });
  }
  return (
    <>
      <form ref={searchField} className="order-filters" role="search" aria-label="搜索订单"
        onSubmit={event => { event.preventDefault(); submit(term.trim()); choose(""); }}>
        <Field label="搜索订单" type="search" autoComplete="off" enterKeyHint="search"
          placeholder="姓名、班级／办公室或编号" value={term} onChange={event => search(event.target.value)} />
        <label className="field">订单状态
          <select value={status} onChange={event => { setStatus(event.target.value); choose(""); }}>
            <option value="">全部状态</option>
            {["AWAITING_PAYMENT", "ENTRIES_ISSUED", "REVIEW_REQUIRED", "CANCELLING", "REFUNDED", "EXPIRED", "CANCELLED"]
              .map(value => <option key={value} value={value}>{word(value)}</option>)}
          </select>
        </label>
        <Button>查询</Button>
      </form>
      {id && <Detail key={id} id={id} role={role} changed={r.refresh} close={closeDetail} />}
      <Panel title={filtered ? "查询结果" : "最近订单"} action={
        <a className="desk-link" href={"/api/v1/admin/export/orders" + filters} download>导出订单 CSV</a>
      }>
        <div className="register-filter-state">
          <span role="status">
            {r.data && (r.data.length === 200 ? t("最近 200 笔") : r.data.length === 1 ? t("1 笔订单") : t("{count} 笔", {count: r.data.length}))}
            {query && <> · <bdi translate="no">{query}</bdi></>}
            {status && <> · {word(status)}</>}
          </span>
          {filtered && <button className="table-action" type="button" onClick={clear}>清除筛选</button>}
        </div>
        <Resource r={r}>{(orders: LedgerOrder[]) =>
          <OrderRegister orders={orders} empty={filtered ? "没有符合条件的订单。" : "尚无订单。"}
            onOpen={(order, trigger) => {
              origin.current = trigger;
              if (order === id) document.querySelector<HTMLElement>(".order-detail h2")?.focus();
              else choose(order);
            }} />
        }</Resource>
      </Panel>
    </>
  );
}
export function Mail() {
  const [queue, setQueue] = useState("all");
  const r = useData("/api/v1/admin/mail", 10000),
    op = useStaffCommand(r.refresh);
  return (
    <Resource r={r}>
      {(jobs: any[]) => (
        <>
          <Metrics
            items={[
              ["本页邮件", fmt(jobs.length)],
              ["已受理", fmt(jobs.filter((x) => x.delivered).length)],
              [
                "等待发送",
                fmt(jobs.filter((x) => !x.delivered && !x.stop_reason && !x.failure).length),
              ],
              [
                "需要重试",
                fmt(
                  jobs.filter(
                    (x) => x.failure && !x.delivered && !x.stop_reason,
                  ).length,
                ),
              ],
            ]}
          />
          <MailOperations />
          <Panel title="发送记录" action={<label className="queue-filter">
            <span className="staff-sr-only">筛选发送记录</span>
            <select value={queue} onChange={e => setQueue(e.target.value)}>
              <option value="all">全部发送状态</option>
              <option value="failed">等待重试</option>
              <option value="queued">等待发送</option>
              <option value="accepted">已受理</option>
              <option value="stopped">已停止发送</option>
            </select></label>}>
            <Table
              items={jobs.filter(j => queue === "all" || queue === (
                j.delivered ? "accepted" : j.stop_reason ? "stopped" : j.failure ? "failed" : "queued"
              ))}
              empty={queue === "all" ? "尚未产生邮件。购票收据和获奖通知会出现在这里。" : "当前记录中没有此状态的邮件。"}
              cols={[
                ["subject", "邮件主题"],
                [
                  "delivered",
                  "状态",
                  (v, j) => (
                    <Flag active={!!v}>
                      {v
                        ? "提供方已受理"
                        : j.stop_reason === "expired"
                          ? "凭证已过期"
                          : j.stop_reason === "suppressed"
                            ? "地址已停发"
                            : j.failure ? "等待重试" : "待发送"}
                    </Flag>
                  ),
                ],
                ["attempts", "尝试次数", fmt],
                ["due", "安排时间", date],
                ["failure", "反馈", (v) => v || "—"],
                [
                  "id",
                  "操作",
                  (id, j) =>
                    j.delivered ? (
                      date(j.delivered)
                    ) : j.stop_reason ? (
                      "—"
                    ) : (
                      <button
                        className="table-action"
                        disabled={op.a.busy}
                        onClick={() =>
                          op.command(
                            "mail/" + id + "/retry",
                            {},
                            "已重新排入发送队列。",
                          )
                        }
                      >
                        重新排队
                      </button>
                    ),
                ],
              ]}
            />
          </Panel>
          {op.feedback}
        </>
      )}
    </Resource>
  );
}
const auditNames: Record<string, string> = {
  "staff.login": "工作人员登录",
  "staff.created": "添加工作人员",
  "staff.revoked": "撤销工作人员",
  "slot.saved": "保存奖项",
  "package.saved": "保存套餐",
  "asset.saved": "保存素材",
  "profile.updated": "更新购票资料",
  "event.open": "开启售票",
  "event.close": "结束销售",
  "event.freeze": "冻结号码池",
  "event.draw": "分配奖项",
  "event.publish": "公示奖项",
  "event.reveal": "揭晓奖项",
  "claim.redeemed": "核销奖品",
  "tickets.issued": "发放抽奖号码",
  "buyer.viewed": "查看购票资料",
  "receipt.resent": "重发收据",
  "order.reconciled": "订单对账",
  "order.closed": "关闭订单",
  "approval.requested": "发起双人审批",
  "refund.requested": "申请退款",
  "refund.authorised": "批准退款",
  "refund.completed": "完成退款",
  "report.export": "导出报表",
};
export function Audit() {
  const [query, search] = useState(""),
    r = useData("/api/v1/admin/audit" + query);
  return (
    <>
      <details className="desk-disclosure">
        <summary>筛选审计记录</summary>
        <form
          className="desk-form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget),
              params = new URLSearchParams();
            for (const [key, val] of f) {
              const text = String(val).trim();
              if (text)
                params.set(
                  key,
                  ["from", "to"].includes(key)
                    ? String(Date.parse(text))
                    : text,
                );
            }
            search("?" + params);
          }}
        >
          <fieldset>
            <Field label="操作人编号" name="actor" />
            <Field
              label="操作事件代码"
              name="action"
              placeholder="例如 staff.login"
            />
            <Field
              label="起始时间（本机时间）"
              name="from"
              type="datetime-local"
            />
            <Field
              label="截止时间（本机时间）"
              name="to"
              type="datetime-local"
            />
            <Button>筛选记录</Button>
            <button type="reset" onClick={() => search("")}>
              重置
            </button>
          </fieldset>
        </form>
      </details>
      <Panel
        title="操作时间线"
        action={
          <a className="desk-link" href={"/api/v1/admin/export/audit" + query} download>
            下载签名记录
          </a>
        }
      >
        <Resource r={r}>
          {(rows: any[]) =>
            rows.length ? (
              <ol className="audit-list">
                {rows.map((x) => (
                  <li key={x.id}>
                    <time>{date(x.at)}</time>
                    <div>
                      <strong>{auditNames[x.action] || x.action}</strong>
                      <small>操作人 {x.actor}</small>
                      <details>
                        <summary>记录明细</summary>
                        <pre>{JSON.stringify(x.detail, null, 2)}</pre>
                      </details>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <EmptyLine>暂无匹配的操作记录。</EmptyLine>
            )
          }
        </Resource>
      </Panel>
    </>
  );
}
function checkStatus(v: any) {
  if (!v.latest_check) return t("等待首次检查");
  if (Number(v.server_time) - Number(v.latest_check.at) > 15 * 60000) return t("检查已过期");
  return v.latest_check.detail.issues.length ? v.latest_check.detail.issues.join(", ") : t("正常");
}
export function Health() {
  const r = useData("/api/v1/admin/health", 8000);
  return (
    <Resource r={r}>
      {(v: any) => (
        <>
          <Metrics
            items={[
              ["数据库", v.database === "online" ? "在线" : "未知"],
              ["后台运行", t("{count} 分钟", {count: Math.floor(v.uptime_seconds / 60)})],
              ["邮件积压", fmt(v.mail_backlog)],
            ]}
          />
          <div className="desk-columns">
            <Panel title="现场同步">
              <Rows
                items={[
                  [
                    "最近同步",
                    v.last_edge_event
                      ? date(v.last_edge_event)
                      : "等待现场节点",
                  ],
                  ["已接收序号", v.edge_sequence ?? "—"],
                ]}
              />
            </Panel>
            <Panel title="事务服务">
              <Rows
                items={[
                  ["服务器时钟", date(v.server_time)],
                  ["服务检查", checkStatus(v)],
                  ["最近检查", v.latest_check ? date(v.latest_check.at) : "—"],
                  ["最近成功备份", v.latest_check?.detail.backup ? date(v.latest_check.detail.backup) : "—"],
                  ["最近恢复验证", v.restore_verified ? date(v.restore_verified.at) : "—"],
                  ["可用磁盘空间", (v.storage_available_bytes / (1024 ** 3)).toFixed(1) + " GiB"],
                  [
                    "最早待发邮件",
                    v.oldest_due ? date(v.oldest_due) : "队列为空",
                  ],
                  ...(v.wal_archived == null
                    ? []
                    : ([
                        ["WAL 归档数", fmt(v.wal_archived)],
                        ["归档失败数", fmt(v.wal_failed)],
                        [
                          "最近成功归档",
                          v.wal_last_archived
                            ? new Date(v.wal_last_archived).toLocaleString(
                                getLocale(),
                              )
                            : "尚无归档",
                        ],
                      ] as [string, string][])),
                ]}
              />
            </Panel>
          </div>
          {v.latest_check?.detail.origins?.length > 0 && (
            <Panel title="站点和证书">
              <Table items={v.latest_check.detail.origins} cols={[
                ["host", "站点", (host, origin) => host + origin.path],
                ["ok", "服务状态", ok => ok ? t("正常") : t("无法连接")],
                ["latency", "响应时间", ms => ms == null ? "—" : ms + " ms"],
                ["expires", "证书到期", expires => expires ? date(expires) : "—"],
              ]} empty="等待首次检查" />
            </Panel>
          )}
        </>
      )}
    </Resource>
  );
}
export function Reports() {
  const r = useData("/api/v1/admin/analytics", 8000);
  return (
    <Resource r={r}>
      {(v: any) => (
        <>
          <Metrics
            items={[
              ["净收入", yuan(+v.sales.income_fen)],
              ["订单", fmt(v.sales.orders)],
              ["有效号码", fmt(v.tickets.eligible)],
              ["购票人数", fmt(v.sales.buyers)],
            ]}
          />
          <SalesExport/>
          <div className="desk-columns">
            <Panel title="各套餐出票数">
              {v.packages.length ? (
                <div className="sales-bars">
                  {v.packages.map((p: any) => (
                    <div key={p.package_name}>
                      <span>{p.package_name}</span>
                      <b>{t("{count} 张", { count: fmt(p.entries) })}</b>
                      <meter
                        min={0}
                        max={Math.max(
                          1,
                          ...v.packages.map((a: any) => +a.entries),
                        )}
                        value={+p.entries} aria-label={t(p.package_name)}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyLine>有已出票订单后显示套餐分布。</EmptyLine>
              )}
            </Panel>
            <Panel title="奖品领取">
              <Table
                items={v.prizes}
                cols={[
                  ["tier", "类别", word],
                  ["slots", "设置"],
                  ["revealed", "公布"],
                  ["claimed", "已领"],
                ]}
              />
            </Panel>
          </div>
          <Panel title="分时销售">
            <Table
              items={v.sales_by_hour}
              cols={[
                ["utc_hour", "时间", (v) => date(Number(v) * 3600000)],
                ["orders", "订单", fmt],
                ["income_fen", "净收入", (v) => yuan(+v)],
              ]}
            />
          </Panel>
          <div className="desk-columns">
            <Panel title="来信与出票">
              <Rows
                items={[
                  ["已出票号码", fmt(v.tickets.issued)],
                  ["已作废号码", fmt(v.tickets.voided)],
                  ["已退金额", yuan(+v.sales.refunds_fen)],
                  ["待付订单", fmt(v.sales.pending)],
                  ["邮件提供方已受理", fmt(v.mail.accepted)],
                  ["失败待重试", fmt(v.mail.failed)],
                ]}
              />
            </Panel>
            <Panel title="现场参与">
              <Table
                items={v.live}
                empty="现场节点同步后显示活动记录。"
                cols={[
                  ["type", "事件"],
                  ["events", "数量"],
                  ["actors", "参与人"],
                ]}
              />
            </Panel>
          </div>
          {v.metrics?.length > 0 && <MetricIndex metrics={v.metrics} />}
        </>
      )}
    </Resource>
  );
}
function MetricIndex({ metrics }: { metrics: any[] }) {
  const [q, search] = useState("");
  const seen = reportMetrics(metrics, q, getLocale());
  return (
    <Panel
      title="统计口径与明细"
      action={
        <a className="desk-link" href={"/api/v1/admin/export/metrics" + "?" + new URLSearchParams({ q, lang: getLocale() })} download>
          导出统计 CSV
        </a>
      }
    >
      <Field
        label="查找指标"
        placeholder="销售、兑奖、参与人数…"
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      {[...new Set(seen.map((m) => m.domain))].map((domain) => (
        <details className="metric-domain" key={domain}>
          <summary>{domain}</summary>
          <div>
            {seen
              .filter((m) => m.domain === domain)
              .map((m) => (
                <article key={m.key}>
                  <span>{m.label}</span>
                  <strong>
                    {m.value ?? "待采集"} {m.unit}
                  </strong>
                  <small>{m.source}</small>
                </article>
              ))}
          </div>
        </details>
      ))}
      {!seen.length && <EmptyLine>没有符合条件的指标。</EmptyLine>}
    </Panel>
  );
}

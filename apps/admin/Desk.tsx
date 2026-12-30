import { eventPhases } from "../../packages/ui/event-phase";
import { getLocale, t } from "../../packages/i18n/locale";
import type { ReactNode } from "react";
import { api, useAction, Feedback } from "../../packages/ui/forms";
export const fields = {
  ...eventPhases,
  READY: "待播",
  PAUSED: "已暂停",
  LOCKED: "已截止",
  REVEALED: "已揭晓",
  FINISHED: "已结束",
  ENTRIES_ISSUED: "已出票",
  AWAITING_PAYMENT: "待支付",
  PAID: "已支付",
  REVIEW_REQUIRED: "待核对",
  CANCELLING: "退款处理中",
  REFUND_PENDING: "退款中",
  PAYMENT_FAILED: "支付失败",
  REFUNDED: "已退款",
  EXPIRED: "已关闭",
  CANCELLED: "已取消",
  TOP: "特等奖",
  FIRST: "一等奖",
  SECOND: "二等奖",
  THIRD: "三等奖",
  SPECIAL: "特别奖",
  LIVE: "现场揭晓",
  POST_EVENT: "晚会后公示",
  admin: "管理员",
  finance: "财务",
  claims: "兑奖员",
  operator: "导播",
  moderator: "审核员",
  revoked: "已撤销",
};
export const word = (key: string) =>
  t((fields as Record<string, string>)[key] || key);
export const icons: Record<string, string> = {
  settings: "M3 7h6m4 0h8M3 17h10m4 0h4M9 4h4v6H9zM13 14h4v6h-4z",
  search: "M16.5 16.5 21 21M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0",
  overview: "M3 4h18v16H3zM3 9h18M9 9v11",
  orders: "M4 5h16v5a2 2 0 0 0 0 4v5H4v-5a2 2 0 0 0 0-4zM15 7v2m0 2v2m0 2v2",
  packages: "M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4m-8 4v9",
  slots:
    "M8 4h8v6a4 4 0 0 1-8 0zM8 6H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 2v4m-4 2h8",
  draw: "m12 2 9 10-9 10-9-10zM12 6l4 6-4 6-4-6z",
  claims: "M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5m4-3 3 3 5-6",
  stage: "M3 19V7h3V4h12v3h3v12zM7 17l5-9 5 9M2 22h20",
  mail: "M3 5h18v14H3zM3 6l9 7 9-7",
  audit: "M6 3h12v18H6zM9 8h6m-6 4h6m-6 4h4",
  analytics: "M3 3v18h18M7 16v-5m5 5V6m5 10V9",
  people:
    "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7m-6 9v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5",
  assets: "M3 4h18v16H3zM3 16l5-6 4 4 3-3 6 6M15 8h.01",
  health: "M2 12h5l3-7 4 14 3-7h5",
  exit: "M13 4H5v16h8m-2-8h10m-4-4 4 4-4 4",
  arrow: "M4 12h15m-6-6 6 6-6 6",
  menu: "M3 6h18M3 12h18M3 18h18",
  close: "M5 5l14 14M19 5 5 19",
};
export function Icon({ name }: { name: string }) {
  return (
    <svg
      aria-hidden="true"
      className="desk-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name === "grants" ? "orders" : name] || icons.overview} />
    </svg>
  );
}
export function Brand({
  title = "ASB 工作台",
  detail = "Production Office",
}: {
  title?: string;
  detail?: string;
}) {
  return (
    <div className="desk-brand">
      <img src="/mark.svg" alt="" />
      <span>
        <strong>{title}</strong>
        <small lang="en">{detail}</small>
      </span>
    </div>
  );
}
export function Crest({ type = "stage" }: { type?: string }) {
  return (
    <svg
      className="desk-crest"
      viewBox="0 0 260 120"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
    >
      <g opacity=".56">
        <path d="M5 100h64v-7h9m103 0h9v7h65M18 106h52m120 0h52M34 112h36m120 0h36M2 77h57m143 0h55" />
        {[-1, 1].map((sign) => (
          <g key={sign} transform={"translate(130 66) scale(" + sign + " 1)"}>
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <path
                key={i}
                d={
                  "M38 " +
                  (24 - i * 3) +
                  " L" +
                  (75 + i * 6) +
                  " " +
                  (29 - i * 8)
                }
              />
            ))}
          </g>
        ))}
      </g>
      <path d="M81 89V47h9V36h10V25h13v-9h34v9h13v11h10v11h9v42l-49 22z" />
      <path d="M87 85V52h9V41h10V30h13v-8h22v8h13v11h10v11h9v33l-43 19z" />
      <g transform="translate(110 41) scale(1.7)" strokeWidth=".8">
        <path d={icons[type] || icons.stage} />
      </g>
      <path d="m126 7 4-5 4 5-4 5z" />
    </svg>
  );
}
export function PageHead({
  name,
  english,
  icon,
  children,
}: {
  name: string;
  english: string;
  icon: string;
  children?: ReactNode;
}) {
  return (
    <header className="desk-pagehead">
      <div>
        <div className="dept-line" lang="en">
          {english}
        </div>
        <h1>{name}</h1>
        {children}
      </div>
      <Crest type={icon} />
    </header>
  );
}
export function Panel({
  title,
  action,
  children,
  variant = "",
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  variant?: string;
}) {
  return (
    <section className={"desk-panel " + variant}>
      <header className="panel-heading">
        <h2>{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}
export function Metrics({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="desk-metrics">
      {items.map(([key, v]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
export function Flag({
  children,
  active = false,
}: {
  children: ReactNode;
  active?: boolean;
}) {
  return (
    <span className={"desk-flag " + (active ? "is-active" : "")}>
      <i />
      {children}
    </span>
  );
}
export function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="desk-empty">{children}</p>;
}
type Column = [string, string, ((value: any, item: any) => ReactNode)?];
export function Table({
  items,
  cols,
  empty = "暂无记录。",
}: {
  items: any[];
  cols: Column[];
  empty?: string;
}) {
  return items.length ? (
    <div
      className="desk-table"
      role="region"
      aria-label={cols
        .map((c) => t(c[1]))
        .slice(0, 2)
        .join(getLocale() === "en" ? ", " : "、")}
      tabIndex={0}
    >
      <table>
        <thead>
          <tr>
            {cols.map(([key, label]) => (
              <th key={key} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((r, i) => (
            <tr key={r.id ?? i}>
              {cols.map(([k, , render]) => (
                <td key={k}>
                  {render ? render(r[k], r) : String(r[k] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <EmptyLine>{empty}</EmptyLine>
  );
}
export function Rows({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="desk-rows">
      {items.map(([label, v]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
export function useStaffCommand(refresh: () => void) {
  const a = useAction();
  return {
    a,
    feedback: <Feedback a={a} />,
    command: (path: string, body: any, note = "已保存") =>
      a.run(async () => {
        const response = await api("/api/v1/admin/" + path, body);
        a.setNote(
          response.pending
            ? "需要另一位管理员独立登录并确认。"
            : response.processing
              ? "支付平台正在处理退款。"
              : note,
        );
        refresh();
      }),
  };
}

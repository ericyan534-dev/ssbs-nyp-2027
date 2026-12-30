import {isProgramme} from "../../packages/awards/lineup";
import { lazy as lazyGrant, Suspense as GrantBoundary } from "react";
import { DisabledTickets } from "../../packages/ui/TicketEligibility";
import { openTicketDesk } from "./checkout-return";
import { RegularCatalogue, BuyerGifts } from "./RegularAwards";

import { RoomHead, RoomPrint } from "../../packages/ui/TheatreRoom";
import { getLocale, t } from "../../packages/i18n/locale";
import { ticketSalesStatus } from "../../packages/ui/event-phase";
import { useEffect, useState, useRef, useId } from "react";
import {
  requestId,
  api,
  Resource,
  useData,
  useAction,
  Feedback,
  Field,
  Button,
  Empty,
  yuan,
  date,
  LinkButton,
  nextLogin,
} from "../../packages/ui/forms";
import { ProgrammeHead } from "../../packages/ui/Programme";
import { Auth, Profile, type BuyerDetails } from "./Account";
const names: Record<string, string> = {
  TOP: "特等奖",
  FIRST: "一等奖",
  SECOND: "二等奖",
  THIRD: "三等奖",
  SPECIAL: "特别奖",
  AWAITING_PAYMENT: "待支付",
  ENTRIES_ISSUED: "已出票",
  REVIEW_REQUIRED: "人工核对中",
  REFUNDED: "已退款",
  EXPIRED: "已关闭",
};
function entryCount(count: number) {
  return getLocale() === "en" && count === 1 ? "1 entry" : t("{count} 个号码", {count});
}
function selectionPath(path: string, id: string, quantity: number) {
  return (
    path + "?" + new URLSearchParams({ bundle: id, qty: String(quantity) })
  );
}

const offlineCheckout = "离线浏览套餐。请联网后结账。";
function useNetworkAvailable() {
  const [online, setOnline] = useState(typeof window === "undefined" || navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}
function TicketOffice({ event, online }: { event: any; online: boolean }) {
  const en = getLocale() === "en";
  const status = !online || event.offlineCopy ? offlineCheckout : ticketSalesStatus(event);
  const closes = event.cutoff && new Intl.DateTimeFormat(getLocale(), {
    timeZone: "Asia/Shanghai", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(Number(event.cutoff) - 60000);
  return <section className="ticket-office">
    <RoomPrint room="tickets" portrait />
    <div className="ticket-menu">
      <div className="ticket-heading">
        <h1>{en ? "Raffle tickets" : "晚会抽奖券"}</h1>
        <a href="/prizes">{en ? "All prizes" : "全部奖品"}</a>
      </div>
      {closes && <p className="office-hours">{en ? "Sales close " : "售票截止 "} {closes}{en ? " (Shanghai time)" : "（北京时间）"}</p>}
      <dl className="ticket-rates">
        {event.packages.map((pack: {id: string; entries: number; fen: number}) =>
          <div key={pack.id}>
            <dt>{pack.entries} {en ? (pack.entries === 1 ? "ticket" : "tickets") : "张"}</dt>
            <dd>{yuan(pack.fen)}</dd>
          </div>)}
      </dl>
      {status ? <p role="status">{status}</p> : <>
        <a className="office-continue" href="/checkout">{en ? "Continue to checkout" : "前往购票"}</a>
        <p className="office-handoff">{en ? "Choose your pack on Jinshuju and pay with WeChat." : "请在金数据选择套餐并使用微信支付。"}</p>
      </>}
      {event.packages.some((p: {id: string}) => p.id === "regular-88") && <BuyerGifts />}
    </div>
  </section>;
}

export function Store({ programme: r, initialSearch, printed = false }: {
  programme: ReturnType<typeof useData>; initialSearch?: string; printed?: boolean;
}) {
  const online = useNetworkAvailable();
  const params = new URLSearchParams(initialSearch ?? location.search);
  const [id, choose] = useState(params.get("bundle") || "one");
  const [quantityText, setQuantity] = useState(params.get("qty") ?? "1");
  const quantity = Number(quantityText);
  function select(bundle: string, value: string) {
    choose(bundle);
    setQuantity(value);
    const number = Number(value);
    if (Number.isInteger(number) && number >= 1 && number <= 1000)
      history.replaceState(null, "", selectionPath("/lottery", bundle, number));
  }
  if (r.data?.channels.includes("jinshuju")) {
    return <Resource r={r}>{(event: any) => <TicketOffice event={event} online={online} />}</Resource>;
  }
  return (
    <>
      <RoomHead room="tickets" title="晚会抽奖券">
        <div className="prize-door">
          {r.data?.grandPrize?.stage > 0 && <span>{r.data.grandPrize.round === "regular" ? "常规轮" : "早鸟轮"}</span>}
          <a className="room-link" href="/prizes">查看奖项</a>
        </div>
      </RoomHead>
      <Resource r={r}>
        {(e: any) => {
          const p = e.packages.find((b: any) => b.id === id) || e.packages[0];
          if (!p) return <Empty title="套餐待公布" />;
          const max = e.complimentaryMaxEntries ? Math.min(1000, Math.floor(e.complimentaryMaxEntries / p.entries)) : 1000;
          const valid = Number.isInteger(quantity) && quantity >= 1 && quantity <= max;
          const status = !online || e.offlineCopy ? offlineCheckout : ticketSalesStatus(e);
          return (
            <form className="room-counter" action="/lottery" method="get" data-printed-counter={printed || undefined} aria-label="选择抽奖套餐"
              onSubmit={event => { event.preventDefault(); if (valid && !status) location.assign(selectionPath("/checkout", p.id, quantity)); }}>
              <label className="room-field">
                <span>抽奖套餐</span>
                <select name="bundle" disabled={printed} value={p.id} onChange={event => select(event.target.value, quantityText)}>
                  {e.packages.map((bundle: any) => <option key={bundle.id} value={bundle.id}>
                    {["单张入场券", "五连抽"].includes(bundle.name) ? entryCount(bundle.entries) : t(bundle.name) + " · " + entryCount(bundle.entries)} · {yuan(bundle.fen)}
                  </option>)}
                </select>
              </label>
              <div className="room-field">
                <label htmlFor="bundle-quantity">套餐份数</label>
                <div className="room-stepper">
                  {printed && quantity > 1 ? <a aria-label="减少一份套餐" href={selectionPath("/lottery", p.id, quantity - 1)}>−</a> : <button type="button" aria-label="减少一份套餐" disabled={quantity <= 1} onClick={() => select(p.id, String(Math.max(1, Math.min(max, Math.floor(quantity || 1) - 1))))}>−</button>}
                  <input name="qty" disabled={printed} id="bundle-quantity" type="number" inputMode="numeric" min="1" max={max}
                    value={quantityText} onChange={event => select(p.id, event.target.value)}
                    aria-invalid={!valid} aria-describedby={valid ? undefined : "quantity-error"} />
                  {printed && quantity < max ? <a aria-label="增加一份套餐" href={selectionPath("/lottery", p.id, quantity + 1)}>+</a> : <button type="button" aria-label="增加一份套餐" disabled={quantity >= max} onClick={() => select(p.id, String(Math.min(max, Math.max(1, Math.floor(quantity || 0) + 1))))}>+</button>}
                </div>
              </div>
              <div className="room-total" aria-live="polite" aria-atomic="true">
                <span><span>总额</span>{valid && <> · {entryCount(p.entries * quantity)}</>}</span>
                <strong>{valid ? yuan(p.fen * quantity) : "—"}</strong>
              </div>
              {status ? <p className="room-sale-state" role="status">{status}</p> : valid
                ? <LinkButton href={selectionPath("/checkout", p.id, quantity)}>前往结账</LinkButton>
                : <Button disabled>前往结账</Button>}
              {!valid && <p className="room-error" id="quantity-error" role="alert">{t("请输入 1 至 {max} 的整数。", { max })}</p>}
            </form>
          );
        }}
      </Resource>
    </>
  );
}
export function Checkout() {
  const online = useNetworkAvailable();
  const e = useData("/api/v1/programme", 15000),
    user = useData("/api/v1/me/profile"),
    a = useAction(),
    key = useRef(requestId()),
    [provider, set] = useState(""),
    [edit, editing] = useState(false),
    [savedBuyer, setSavedBuyer] = useState<BuyerDetails | null>(null);
  const editTrigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (!edit && restoreFocus.current && editTrigger.current) {
      restoreFocus.current = false;
      editTrigger.current.focus();
    }
  }, [edit, savedBuyer]);
  const p = new URLSearchParams(location.search),
    qty = Number(p.get("qty") || 1),
    pack = e.data?.packages.find((x: any) => x.id === p.get("bundle"));
  const method = e.data?.channels.includes(provider)
    ? provider
    : e.data?.channels[0];
  const hosted = method === "jinshuju";
  const valid = pack && Number.isInteger(qty) && qty >= 1 && qty <= 1000 &&
    (!e.data.complimentaryMaxEntries || qty * pack.entries <= e.data.complimentaryMaxEntries);
  const status = !online || e.data?.offlineCopy ? offlineCheckout : e.data && ticketSalesStatus(e.data);
  return (
    <section className="checkout-desk">
      <ProgrammeHead kind="box" title="确认购票">
        <a href={valid && !hosted ? selectionPath("/lottery", pack.id, qty) : "/lottery"}>
          <span aria-hidden="true">‹ </span>返回选择套餐
        </a>
      </ProgrammeHead>
      <Resource r={e}>
        {() =>
          !valid && !hosted ? (
            <Empty title="请重新选择套餐" href="/lottery" link="选择套餐">
              此链接中的套餐或数量已失效。
            </Empty>
          ) : status ? (
            <Empty title={status} href="/lottery" link="查看售票信息" />
          ) : (
            <div className="checkout-columns">
              {hosted ? <aside className="checkout-summary">
                <h2>购票</h2>
                {e.data.packages.map((item:any) => <p key={item.id}>{item.entries === 1 && getLocale()==="en" ? "1 entry" : t("{count} 个号码",{count:item.entries})}<strong>{yuan(item.fen)}</strong></p>)}
                <hr /><p>在金数据选择数量并使用微信支付。票号将发送到你的邮箱。</p>
              </aside> : <aside className="checkout-summary">
                <span>所选套餐</span>
                <h2>{pack.name}</h2>
                <div className="checkout-entry-count">
                  <b>{(pack.entries * qty).toLocaleString(getLocale())}</b>
                  <small>{t("合计抽奖号码（{qty} × {entries}）", {qty, entries:pack.entries})}</small>
                </div>
                <hr />
                <p>
                  套餐数量 <strong>× {qty}</strong>
                </p>
                <p>
                  {method === "complimentary" ? "票面总额" : "应付总额"} <strong>{yuan(qty * pack.fen)}</strong>
                </p>
              </aside>}
              <div className="checkout-form">
                {user.status === 401 ? (
                  <section className="checkout-signin" aria-labelledby="checkout-signin-title">
                    <h2 id="checkout-signin-title">输入真实姓名或邮箱继续购票</h2>
                    <p>{hosted ? "票号会自动存入你的账号。" : "已有账号将直接登录；首次购票请填写资料，系统会自动创建账号。"}</p>
                    <Auth embedded next={location.pathname + location.search} />
                  </section>
                ) : <Resource r={user}>
                  {(account: any) => {
                    const profile = { ...account, ...savedBuyer };
                    return !profile.email || edit ? (
                      <Profile
                        profile={profile}
                        editing={edit}
                        onCancel={edit ? () => editing(false) : undefined}
                        onSave={details => {
                          restoreFocus.current = true;
                          setSavedBuyer(details);
                          editing(false);
                        }}
                      />
                    ) : (
                      <>
                        <div className="checkout-buyer">
                          <div>
                            <h2>领取人</h2>
                            <button
                              type="button"
                              className="text-link"
                              ref={editTrigger}
                              onClick={() => { restoreFocus.current = true; editing(true); }}
                            >
                              修改资料
                            </button>
                          </div>
                          <strong translate="no">
                            {profile.realName} · {profile.className}
                          </strong>
                          <p translate="no">{profile.email}</p>
                        </div>
                        {hosted ? <p className="notice">抽奖券售出后不支持退款。</p> : method === "complimentary" ? (
                          <p className="notice">确认后将出票，本次无需付款。所有票号将通过一封邮件发送给你。</p>
                        ) : <fieldset className="payment-choices">
                          <legend>支付方式</legend>
                          {e.data.channels.map((x: string) => (
                            <label className="check" key={x}>
                              <input
                                type="radio"
                                name="provider"
                                checked={method === x}
                                onChange={() => {
                                  set(x);
                                  key.current = requestId();
                                }}
                              />
                              {
                                (
                                  {
                                    jinshuju: "微信支付",
                                    wechat: "微信支付",
                                    alipay: "支付宝",
                                    sandbox: "本地模拟支付",
                                  } as Record<string, string>
                                )[x]
                              }
                            </label>
                          ))}
                        </fieldset>}
                        {method === "wechat" &&
                          !e.data.wechatEmbedded &&
                          /MicroMessenger/i.test(navigator.userAgent) && (
                            <p className="notice">
                              请在微信菜单中选择「在浏览器打开」后前往 H5
                              收银台。
                            </p>
                          )}
                        <Feedback a={a} />
                        <Button
                          disabled={a.busy || !method}
                          onClick={() =>
                            a.run(async () => {
                              if (hosted) {
                                const {id} = await api("/api/v1/hosted-checkouts", {}, "POST", key.current);
                                openTicketDesk(id);
                                return;
                              }
                              const attempt = "nyp:complimentary:" + profile.email + ":" + pack.id + ":" + qty;
                              if (method === "complimentary") {
                                try {
                                  key.current = sessionStorage.getItem(attempt) || key.current;
                                  sessionStorage.setItem(attempt, key.current);
                                } catch { /* The in-memory key still protects retries on this page. */ }
                              }
                              const order = await api(
                                "/api/v1/orders",
                                {
                                  packageId: pack.id,
                                  quantity: qty,
                                  provider: method,
                                },
                                "POST",
                                key.current,
                              );
                              if (order.status !== "AWAITING_PAYMENT") {
                                if (method === "complimentary") {
                                  try { sessionStorage.removeItem(attempt); } catch { /* Storage is optional. */ }
                                }
                                location.assign(method === "complimentary" ? "/tickets?issued=" + encodeURIComponent(order.id) : "/tickets");
                                return;
                              }
                              const payment = await api(
                                "/api/v1/orders/" + order.id + "/pay",
                                {},
                              );
                              location.assign(payment.url);
                            })
                          }
                        >
                          {a.busy
                            ? (method === "complimentary" ? "正在出票…" : "正在打开收银台…")
                            : hosted ? "选择套餐并前往微信支付" : method === "complimentary" ? "确认出票" : t("确认支付 {amount}", {
                                amount: yuan(qty * pack.fen),
                              })}
                        </Button>
                      </>
                    );
                  }}
                </Resource>}
              </div>
            </div>
          )
        }
      </Resource>
    </section>
  );
}
function RegisterSearch({ label, query, apply }: { label: string; query: string; apply: (value: string) => void }) {
  const [draft, setDraft] = useState(query);
  const field = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  return (
    <form role="search" className="register-search" onSubmit={event => {
      event.preventDefault();
      const value = draft.trim();
      setDraft(value);
      apply(value);
    }}>
      <label htmlFor={fieldId}>{label}</label>
      <input id={fieldId} ref={field} type="search" value={draft} maxLength={100} onChange={event => setDraft(event.target.value)} />
      <button type="submit">搜索</button>
      {query && <button type="button" onClick={() => { setDraft(""); apply(""); field.current?.focus(); }}>清除搜索</button>}
    </form>
  );
}

const ReplayGrant=lazyGrant(()=>import("./GrantNotice").then(m=>({default:m.ReplayGrant})));
export function Tickets() {
  const [page, set] = useState(1),
    [query, setQuery] = useState(""),
    [signedIn, setSignedIn] = useState(false),
    r = useData("/api/v1/me/tickets?" + new URLSearchParams({ page: String(page), q: query }), 5000),
    a = useAction();
  const issued = new URLSearchParams(location.search).get("issued");
  useEffect(() => {
    if (r.status === 200 || r.status === 401) setSignedIn(r.status === 200);
  }, [r.status]);
  return (
    <>
      <ProgrammeHead kind="box" title="我的抽奖券">
        <p>查看已发号码，下载购票凭证。</p>
        {signedIn&&<GrantBoundary fallback={null}><ReplayGrant/></GrantBoundary>}
      </ProgrammeHead>
      {issued && r.status === 200 && !query && page === 1 && r.data.some((o: any) => o.id === issued && o.status === "ENTRIES_ISSUED" && !o.disabled_ranges?.length) && (
        <p role="status" className="notice">出票成功。所有票号已保存，系统将通过一封邮件发送给你。</p>
      )}
      {signedIn && r.status !== 401 && (
        <RegisterSearch label="按抽奖号码或订单号搜索" query={query} apply={value => { set(1); setQuery(value); }} />
      )}
      {r.status === 401 ? (
        <Empty
          title="登录后查看我的抽奖券"
          href={nextLogin()}
          link="登录"
        />
      ) : (
        <Resource r={r}>
          {(list: any[]) =>
            list.length ? (
              <>
                {list.map((o) => (
                  <article className="issued-ticket" key={o.id}>
                    <div className="ticket-face">
                      <span>SSBS / NYP</span>
                      <b>{Number(o.entries).toLocaleString(getLocale())}</b>
                      <small>
                        {o.status === "ENTRIES_ISSUED"
                          ? "已发号码"
                          : "订单号码数"}
                      </small>
                    </div>
                    <div className="ticket-body">
                      <div>
                        <h2>{o.package_name}</h2>
                        <p>
                          {names[o.status] || o.status} · {yuan(o.fen)} ·{" "}
                          {date(o.created)}
                        </p>
                      </div>
                      <DisabledTickets ranges={o.disabled_ranges} total={Number(o.entries)} />
                      {o.status === "ENTRIES_ISSUED" && o.first && (
                        <div>
                          {!(o.disabled_ranges?.length === 1 && o.disabled_ranges[0][1] - o.disabled_ranges[0][0] + 1 === Number(o.entries)) && <>
                          <small>
                            {t("抽奖号码 · {count} 张", { count: o.entries })}
                          </small>
                          <strong className="digits ticket-range">
                            {Number(o.last) - Number(o.first) + 1 === Number(o.entries) ? (
                              <>
                                <span>{String(o.first).padStart(8, "0")}</span>
                                {o.first !== o.last && <> – <span>{String(o.last).padStart(8, "0")}</span></>}
                              </>
                            ) : "完整号码见票券文件"}
                          </strong></>}
                          <div className="downloads">
                            <a href={"/api/v1/me/download/" + o.id + "/pdf"}>
                              下载票券 PDF
                            </a>
                            <a href={"/api/v1/me/download/" + o.id + "/csv"}>
                              下载完整号码 CSV
                            </a>
                          </div>
                        </div>
                      )}
                      <details className="ticket-reference">
                        <summary>订单号</summary>
                        <code translate="no">{o.id}</code>
                      </details>
                      {o.matched_entry != null && <p>{t("找到抽奖号码 {number}", { number: String(o.matched_entry).padStart(8, "0") })}{o.matched_eligible === false && (getLocale() === "en" ? " · Disabled" : " · 已停用")}</p>}
                      {o.status === "AWAITING_PAYMENT" && o.merchant_submitted && <p>请在原微信收银台完成付款。已付款的订单将在确认后自动出票。</p>}
                      {o.status === "AWAITING_PAYMENT" && !o.merchant_submitted && (
                        <button
                          disabled={a.busy}
                          onClick={() =>
                            a.run(async () => {
                              const { url } = await api(
                                "/api/v1/orders/" + o.id + "/pay",
                                {},
                              );
                              location.assign(url);
                            })
                          }
                        >
                          继续支付
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </>
            ) : query && page === 1 ? (
              <Empty title="未找到匹配的订单">请检查完整抽奖号码或订单号。</Empty>
            ) : (
              <Empty
                title={page === 1 ? "尚无购票记录" : "已到最后一页"}
                href="/lottery"
                link="查看抽奖套餐"
              />
            )
          }
        </Resource>
      )}
      <Feedback a={a} />
      <div className="actions">
        {page > 1 && <button onClick={() => set(page - 1)}>上一页</button>}
        {r.data?.length === 30 && (
          <button onClick={() => set(page + 1)}>下一页</button>
        )}
      </div>
    </>
  );
}
export function Listing({
  kind,
  programme,
  edge = false,
  publicOrigin = "",
}: {
  kind: string;
  programme?: ReturnType<typeof useData>;
  edge?: boolean;
  publicOrigin?: string;
}) {
  const claims = kind === "claims",
    prizes = kind === "prizes",
    [query, setQuery] = useState(""),
    r = useData(
      edge && claims
        ? "/live/v1/me"
        : "/api/v1/" + (claims ? "me/claims" : kind) +
          (kind === "results" && query ? "?" + new URLSearchParams({ q: query }) : ""),
      claims || !prizes ? 8000 : 0,
    );
  const announced = prizes && programme?.data?.grandPrize?.stage === 4;
  if (announced && (!r.data?.length || isProgramme(r.data))) return <RegularCatalogue />;
  return (
    <>
      {announced ? <RegularCatalogue /> : <ProgrammeHead
        kind="awards"
        title={claims ? "我的奖品" : prizes ? "奖品目录" : "开奖结果"}
      >
        <p>
          {claims
            ? "查看你的奖品与领取凭证。"
            : prizes
              ? "浏览奖项，了解今晚的揭晓次序。"
              : "按揭晓次序查阅已公布的中奖号码。"}
        </p>
      </ProgrammeHead>}

      {kind === "results" && <RegisterSearch label="按抽奖号码或奖品名称搜索" query={query} apply={setQuery} />}
      {claims && r.status === 401 ? (
        <Empty
          title={r.error}
          href={edge ? "/live" : nextLogin()}
          link={edge ? "加入现场" : "登录"}
        />
      ) : (
        <Resource r={r}>
          {(data: any) => {
            const list: any[] = edge && claims ? data.wins || [] : data;
            const extra=list.some(s=>s.id.startsWith("small-"));
            return list.length ? (
              <>
              {extra && <p>{getLocale()==="en"?"The 200, 100 and 50 groups use the same shuffle, skipping the ten big-prize tickets. ":"小奖按 200、100、50 的顺序使用同一份随机排列，跳过十张大奖中奖票。"}<a className="text-link" href="/api/v1/draw/small-awards?code=python" download>{getLocale()==="en"?"Download replay code (Python 3)":"下载复现代码（Python 3）"}</a></p>}
              <div className="listing">
                {list.map((s) => (
                  <article
                    key={s.id}
                    className={
                      "prize-record " + (s.tier === "TOP" ? "grand-prize" : "")
                    }
                  >
                    {!s.photo && (
                      <div className="prize-floret" aria-hidden="true">
                        <img src="/mark.svg" alt="" />
                      </div>
                    )}
                    {s.photo && (
                      <img
                        className="prize-photo"
                        src={s.photo}
                        translate="no"
                        alt={s.title}
                      />
                    )}
                    <small>{names[s.tier]}</small>
                    <h2 translate="no">{s.title}</h2>
                    {s.number ? (
                      <strong className="digits">{s.number}</strong>
                    ) : (
                      <p>{s.mode === "LIVE" ? "现场揭晓" : "晚会后公布"}</p>
                    )}
                    {claims && (
                      <>
                        <p>
                          {s.redeemed
                            ? "已领取"
                            : !edge && !s.revealed
                              ? getLocale()==="en" ? "You won! Your collection code will appear here when the host announces this prize." : "恭喜中奖！主持人揭晓此奖项后，这里会显示领取码。"
                              : s.instructions ||
                              "领取地点与时间待公布，请保留凭证。"}
                        </p>
                        {edge && (
                          <a
                            className="text-link"
                            href={publicOrigin + "/claims"}
                          >
                            联网查看领取凭证
                          </a>
                        )}
                        {!edge && !!s.claim_key && !s.redeemed && (
                          <details>
                            <summary>向工作人员出示领取凭证</summary>
                            <img
                              loading="lazy"
                              className="claim-qr"
                              src={"/api/v1/me/claims/" + s.id + "/qr"}
                              alt="个人领取二维码"
                            />
                            <code className="long-code">{s.claim_key}</code>
                          </details>
                        )}
                      </>
                    )}
                  </article>
                ))}
              </div></>
            ) : kind === "results" && query ? (
              <Empty title="没有匹配的已公布结果">请检查完整抽奖号码或奖品名称。这里只显示已揭晓的奖项。</Empty>
            ) : prizes ? (
              <Empty title="奖品目录待公布" />
            ) : (
              <section className="award-register">
                <div className="register-stamp" aria-hidden="true">
                  <img src="/mark.svg" alt="" />
                </div>
                <div>
                  <h2>{claims ? "暂无个人奖品" : "等待首次揭晓"}</h2>
                  {claims ? (
                    <>
                      <p>中奖后，在这里向工作人员出示领取二维码。</p>
                      <a
                        className="text-link"
                        href={(edge ? publicOrigin : "") + "/tickets"}
                      >
                        查看我的号码 →
                      </a>
                    </>
                  ) : (
                    <>
                      <dl>
                        <dt>现场奖项</dt>
                        <dd>随舞台揭晓，显示中奖号码</dd>
                        <dt>会后奖项</dt>
                        <dd>晚会结束后由学生会公布</dd>
                      </dl>
                      <a className="text-link" href="/prizes">
                        查看本届奖项 →
                      </a>
                    </>
                  )}
                </div>
              </section>
            );
          }}
        </Resource>
      )}
    </>
  );
}
export function Proof() {
  const [archived, setArchived] = useState<File | null>(null);
  const r = useData("/api/v1/draw/proof");
  const a = useAction();
  const record = r.data;
  const beforeBeacon =
    !!record?.roundAt && !record.beacon && Date.now() < record.roundAt;
  useEffect(() => {
    if (!record || record.nonce) return;
    const interval = beforeBeacon
      ? Math.min(15000, Math.max(50, record.roundAt - Date.now()))
      : 15000;
    const timer = setTimeout(r.refresh, interval);
    return () => clearTimeout(timer);
  }, [record, beforeBeacon]);
  return (
    <>
      <ProgrammeHead kind="archive" title="验证开奖">
        <p>查阅冻结记录，独立复算每个中奖号码。</p>
      </ProgrammeHead>
      <ol className="draw-road">
        {["冻结号码清单", "验证信标", "公示并复算"].map((name, i) => (
          <li
            key={name}
            className={
              (
                i === 0
                  ? r.data?.digest
                  : i === 1
                    ? r.data?.beacon
                    : r.data?.nonce
              )
                ? "complete"
                : ""
            }
          >
            <i aria-hidden="true" />
            {name}
          </li>
        ))}
      </ol>
      <p>
        售票结束后公布号码清单摘要与未来信标轮次。全部结果发布后，可以在此独立复算中奖号码。
      </p>
      <Resource r={r}>
        {(p: any) => (
          <>
            {p.version===2 && <p>{getLocale()==="en"
              ? "All eligible tickets enter the draw. Each buyer account can win one prize in total across the Special and Grand Awards."
              : "所有有效抽奖券均参与抽奖。特别奖和大奖合计，每个购票账户最多中奖一次。"}</p>}
            {p.digest ? (
              <>
                <dl>
                  <dt>有效号码</dt>
                  <dd>{Number(p.total).toLocaleString(getLocale())}</dd>
                  <dt>Quicknet 轮次</dt>
                  <dd>{p.round}</dd>
                  <dt>清单摘要 · SHA-256</dt>
                  <dd className="long-code">{p.digest}</dd>
                </dl>
                <a
                  className="text-link"
                  href="/api/v1/draw/proof"
                  download={
                    p.nonce
                      ? "proof.json"
                      : beforeBeacon
                        ? "frozen-commitment.json"
                        : "draw-status.json"
                  }
                >
                  {p.nonce
                    ? "下载完整公示文件"
                    : beforeBeacon
                      ? "保存冻结记录"
                      : "下载当前状态"}
                </a>
                {beforeBeacon && (
                  <p>请在该轮信标发布前保存这份文件，开奖后可与原记录核对。</p>
                )}
                {!p.nonce && !beforeBeacon && (
                  <p>
                    指定轮次已到。核对开奖前的承诺，请使用此前独立保存的冻结记录。
                  </p>
                )}
                {p.nonce && (
                  <>
                    <Field
                      label="开奖前保存的冻结记录（可选）"
                      type="file"
                      accept=".json,application/json"
                      onChange={(
                        event: React.ChangeEvent<HTMLInputElement>,
                      ) => {
                        setArchived(event.target.files?.[0] || null);
                        a.setNote("");
                      }}
                    />
                    <Button
                      disabled={a.busy}
                      onClick={() =>
                        a.run(async () => {
                          const { verifyProof } = await import(
                            "../../packages/lottery-verifier"
                          );
                          let frozen;
                          if (archived) {
                            try {
                              frozen = JSON.parse(await archived.text());
                            } catch {
                              throw Error(
                                "文件无法读取。请选择开奖前保存的 JSON 冻结记录。",
                              );
                            }
                            if (
                              !frozen ||
                              typeof frozen !== "object" ||
                              !frozen.digest
                            )
                              throw Error(
                                "此文件缺少冻结摘要。请重新选择原始记录。",
                              );
                          }
                          if (!verifyProof(p, frozen))
                            throw Error(
                              "验证失败。请核对原始冻结记录与本场公示数据。",
                            );
                          a.setNote(
                            archived
                              ? "冻结记录一致，信标签名和全部中奖号码验证通过。"
                              : "公示文件内的信标签名和中奖号码验证通过。选择开奖前保存的记录可再核对原始承诺。",
                          );
                        })
                      }
                    >
                      独立复算
                    </Button>
                    <Feedback a={a} />
                  </>
                )}
              </>
            ) : (
              <Empty title="尚未冻结号码清单" />
            )}
            {p.beacon && (
              <a
                className="text-link proof-action"
                rel="noreferrer"
                href={
                  "https://api.drand.sh/" +
                  encodeURIComponent(p.chain) +
                  "/public/" +
                  Number(p.round)
                }
              >
                查阅该轮信标
              </a>
            )}
            <a
              className="text-link proof-action"
              href={
                getLocale() === "en"
                  ? "/verify-offline.html?lang=en"
                  : "/verify-offline.html"
              }
              download
            >
              下载离线验证器
            </a>
          </>
        )}
      </Resource>
    </>
  );
}
export function Winner({
  edge = false,
  centralOnly = false,
  locked = false,
}: {
  edge?: boolean;
  centralOnly?: boolean;
  locked?: boolean;
}) {
  const [win, set] = useState<any>(null),
    [, update] = useState(0),
    dialog = useRef<HTMLDialogElement>(null),
    dismissed = useRef(new Set<string>());
  useEffect(() => {
    let active = true;
    let pending: AbortController | undefined;
    let stream: EventSource | undefined;
    function seen(id: string) {
      if (dismissed.current.has(id)) return true;
      try {
        return !!localStorage.getItem("nyp-2027-revealed:" + id) || !!sessionStorage.getItem("seen:" + id);
      } catch { return false; }
    }
    function receive(all: any[]) {
      const small=all.filter(s=>s.id.startsWith("small-"));
      const batch=small.length ? [{...small[0],id:"small-batch",number:small[0].id==="small-batch"?small[0].number:String(small.length),
        title:getLocale()==="en"?"Special Award · Winning tickets":"特别奖 · 中奖票数"}] : [];
      const next = [...all.filter(s=>!s.id.startsWith("small-")),...batch].find(
        (s) =>
          (s.mode === "LIVE" ||
            ["TOP", "FIRST", "SECOND", "THIRD"].includes(s.tier)) &&
          !seen(s.id),
      );
      if (active && next) set((current:any) => current || next);
    }
    async function check() {
      if (!active || pending || !navigator.onLine || document.hidden) return;
      const controller = new AbortController();
      pending = controller;
      const results = await Promise.allSettled([
        edge
          ? Promise.resolve([])
          : api(
              "/api/v1/me/claims",
              undefined,
              "GET",
              undefined,
              controller.signal,
            ),
        centralOnly
          ? Promise.resolve({ wins: [] })
          : api("/live/v1/me", undefined, "GET", undefined, controller.signal),
      ]);
      if (pending !== controller) return;
      pending = undefined;
      if (!active) return;
      const [central, venue] = results;
      if (central.status === "fulfilled") {
        receive(central.value);
        if (!edge && !stream) {
          stream = new EventSource("/api/v1/me/events");
          stream.addEventListener("lottery.winner_revealed", (e) => {
            try {
              receive([JSON.parse(e.data)]);
            } catch {}
          });
        }
      }
      if (venue.status === "fulfilled") receive(venue.value.wins || []);
    }
    function suspend() {
      pending?.abort();
      pending = undefined;
      stream?.close();
      stream = undefined;
    }
    function leave() { active = false; suspend(); }
    function resume() { active = true; void check(); }
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", resume);
    window.addEventListener("offline", suspend);
    window.addEventListener("online", check);
    window.addEventListener("winner-dismissed", check);
    document.addEventListener("visibilitychange", check);
    check();
    const timer = setInterval(check, 5000);
    return () => {
      leave();
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("offline", suspend);
      window.removeEventListener("online", check);
      window.removeEventListener("winner-dismissed", check);
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
    };
  }, [edge, centralOnly]);
  useEffect(() => {
    if (!win) return;
    const d = dialog.current,
      prior = document.activeElement as HTMLElement | null;
    d?.showModal();
    const t = setInterval(() => update((n) => n + 1), 1000);
    return () => {
      clearInterval(t);
      d?.close();
      prior?.focus();
    };
  }, [win?.id]);
  function dismiss() {
    if (win) {
      dismissed.current.add(win.id);
      try { localStorage.setItem("nyp-2027-revealed:" + win.id, "1"); } catch { /* The tab remembers dismissal. */ }
    }
    set(null);
    window.dispatchEvent(new Event("winner-dismissed"));
  }
  if (!win) return null;
  return (
    <dialog
      ref={dialog}
      className="winner"
      aria-labelledby="winner-title"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <div className="winner-frame">
        <h1 id="winner-title">恭喜中奖</h1>
        <h2 translate="no">{win.title}</h2>
        <strong className="digits">{win.number}</strong>
        <p>
          {Number(win.call_until) > Date.now()
            ? "请现在前往舞台"
            : "请查看奖品领取安排"}
        </p>
        {!locked && location.pathname !== "/claims" && (
          <a className="button" href="/claims" onClick={dismiss}>
            查看我的奖品
          </a>
        )}
        <button autoFocus onClick={dismiss}>
          关闭
        </button>
      </div>
    </dialog>
  );
}

export function EmbeddedPayment() {
  const [credentials] = useState(() => {
      const q = new URLSearchParams(location.search);
      return { code: q.get("code"), state: q.get("state") };
    }),
    a = useAction(),
    [params, setParams] = useState<any>(null),
    [error, setError] = useState("");
  useEffect(() => {
    history.replaceState(null, "", location.pathname);
    let active = true;
    api("/api/v1/payments/wechat/jsapi", credentials)
      .then((p) => {
        if (active) setParams(p);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [credentials]);
  return (
    <section>
      <ProgrammeHead kind="box" title="微信支付">
        <p>请在微信收银台确认金额。</p>
      </ProgrammeHead>
      <div className="entry-form">
        {error ? (
          <p role="alert">{error}</p>
        ) : params ? (
          <Button
            disabled={a.busy}
            onClick={() =>
              a.run(async () => {
                const bridge = (window as any).WeixinJSBridge;
                if (!bridge) throw Error("请在微信内打开此订单。");
                await new Promise<void>((resolve, reject) =>
                  bridge.invoke("getBrandWCPayRequest", params, (r: any) => {
                    if (r.err_msg === "get_brand_wcpay_request:ok") {
                      location.assign("/tickets");
                      resolve();
                    } else
                      reject(
                        Error(
                          r.err_msg?.endsWith(":cancel")
                            ? "已取消支付，可以重试。"
                            : "微信暂时无法完成支付。",
                        ),
                      );
                  }),
                );
              })
            }
          >
            打开微信收银台
          </Button>
        ) : (
          <p role="status">正在取得支付凭证…</p>
        )}
        <Feedback a={a} />
        <p>
          <a href="/tickets">返回我的订单</a>
        </p>
      </div>
    </section>
  );
}

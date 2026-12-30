import { getLocale, t } from "../i18n/locale";
import { useState, useEffect, useRef } from "react";
// Keep the API's original diagnostic for retries and language changes.
function serviceMessage(raw: string) {
  if (getLocale() !== "en") return raw;
  const round = /^另一项冻结请求正在审批，请使用轮次 (\d+)$/.exec(raw);
  if (round) return t("另一项冻结请求正在审批，请使用轮次 {round}", { round: round[1] });
  const field = /^模板必须保留字段 (\{\{[a-zA-Z0-9_]+\}\})$/.exec(raw);
  if (field) return t("模板必须保留字段 {field}", { field: field[1] });
  return t(raw);
}

export async function api(
  path: string,
  body?: any,
  method = body === undefined ? "GET" : "POST",
  key?: string,
  signal?: AbortSignal,
) {
  const r = await fetch(path, {
    method,
    signal,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(error => {
    if (error instanceof TypeError) {
      const rawMessage = /^\/api\/v1\/(?:auth\/|me\/(?:profile|email-code|tickets)(?:[/?]|$)|orders(?:[/?]|$)|programme(?:[?]|$)|payments\/wechat\/jsapi$)/.test(path)
        ? "暂时无法连接售票服务。登录、账户和结账需要联网，请恢复连接后在此重试。"
        : "连接中断。请检查网络连接后重试。";
      throw Object.assign(Error(serviceMessage(rawMessage)), { rawMessage });
    }
    throw error;
  });
  const data = await r.json().catch(error => {
    if (!(error instanceof SyntaxError)) throw error;
    const rawMessage = "服务暂时无法响应。请稍后重试。";
    throw Object.assign(Error(serviceMessage(rawMessage)), { rawMessage, status: r.ok ? 502 : r.status });
  });
  if (!r.ok) {
    const rawMessage = typeof data?.error === "string" ? data.error : "请求失败，请重试";
    throw Object.assign(Error(serviceMessage(rawMessage)), {
      status: r.status,
      code: data?.code,
      rawMessage,
    });
  }
  return data;
}
// Only the public catalogue can be reused across views. Checkout and account details
// always make their own authenticated requests.
const programmePath = "/api/v1/programme";
const entranceData = typeof document !== "undefined" && document.getElementById("entrance-programme");
let catalogue = entranceData ? { value: JSON.parse(entranceData.textContent || "null"), at: performance.timeOrigin } : null;
function freshCatalogue(path: string) {
  return path === programmePath && catalogue && Date.now() - catalogue.at < 5000 &&
    typeof navigator !== "undefined" && navigator.onLine && !catalogue.value?.offlineCopy ? catalogue.value : null;
}
export function useData(path: string, interval = 0, retryOnError = false) {
  const [response, setResponse] = useState({ path: "", data: null as any, error: "", status: 0 }),
    [v, refresh] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    let busy = false;
    let retriedOfflineCopy = false;
    const controller = new AbortController();
    let nextRetry: number | undefined;
    const load = async () => {
      if (busy) return;
      window.clearTimeout(nextRetry);
      busy = true;
      try {
        const value = await api(path, undefined, "GET", undefined, controller.signal);
        if (live) {
          if (path === programmePath) {
            catalogue = { value, at: Date.now() };
            // The browser can signal "online" just before the worker reconnects.
            // Keep checkout disabled until a fresh catalogue actually arrives.
            if (value.offlineCopy && navigator.onLine && !retriedOfflineCopy) {
              retriedOfflineCopy = true;
              nextRetry = window.setTimeout(load, 600);
            } else if (!value.offlineCopy) retriedOfflineCopy = false;
          }
          setResponse({ path, data: value, error: "", status: 200 });
        }
      } catch (e: any) {
        if (live) {
          setResponse(previous => ({
            path,
            data: previous.path === path && e.status !== 401 && e.status !== 403 ? previous.data : null,
            error: e.rawMessage || e.message,
            status: e.status || 0,
          }));
          if (retryOnError) nextRetry = window.setTimeout(load, 5000);
        }
      } finally {
        busy = false;
      }
    };
    const seed = v === 0 && freshCatalogue(path);
    if (seed && interval) setResponse({ path, data:seed, error:"", status:200 });
    else load();
    if (retryOnError || interval) window.addEventListener("online", load);
    const t = interval ? setInterval(load, interval) : null;
    return () => {
      live = false;
      controller.abort();
      window.removeEventListener("online", load);
      window.clearTimeout(nextRetry);
      if (t) clearInterval(t);
    };
  }, [path, interval, retryOnError, v]);
  const current = response.path === path;
  return { data: current ? response.data : freshCatalogue(path), error: current ? serviceMessage(response.error) : "", status: current ? response.status : 0, refresh: () => refresh((x) => x + 1) };
}
export function useAction() {
  const [error, bad] = useState(""),
    [busy, wait] = useState(false),
    [note, setNote] = useState(""),
    lock = useRef(false);
  async function run(fn: () => Promise<any>) {
    if (lock.current) return;
    lock.current = true;
    bad("");
    setNote("");
    wait(true);
    try {
      await fn();
    } catch (e: any) {
      bad(e.rawMessage || e.message || "连接失败，请重试");
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return { run, busy, error: serviceMessage(error), note, setNote, clearError: () => bad("") };
}
export function Feedback({ a }: any) {
  return (
    <>
      {a.error && (
        <p className="error" role="alert">
          {a.error}
        </p>
      )}
      {a.note && (
        <p className="notice" role="status">
          {a.note}
        </p>
      )}
    </>
  );
}
export function Field({ label, ...props }: any) {
  return (
    <label className="field">
      <span>{label}</span>
      <input {...props} />
    </label>
  );
}
export function Button({ children, ...p }: any) {
  return (
    <button className="button" {...p}>
      {children}
    </button>
  );
}
export function Title({ children, back }: any) {
  return (
    <header className="page-title">
      {back && <a href={back}>‹ 返回</a>}
      <h1>{children}</h1>
    </header>
  );
}
export function LinkButton({ href, children, quiet = false }: any) {
  return (
    <a className={quiet ? "button quiet" : "button"} href={href}>
      {children}
      <span aria-hidden="true">↗</span>
    </a>
  );
}
export function Empty({ title, children, href, link }: any) {
  return (
    <section className="empty">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {href && (
        <LinkButton href={href} quiet>
          {link}
        </LinkButton>
      )}
    </section>
  );
}
export const yuan = (n: number) =>
  "¥" + (n / 100).toLocaleString(getLocale(), { minimumFractionDigits: n % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 });
export function date(n: any) {
  return n
    ? new Date(Number(n)).toLocaleString(getLocale(), {
        timeZone: "Asia/Shanghai",
        hour12: false,
      })
    : "待公布";
}
export const returnPath = () => {
  const p = new URLSearchParams(location.search).get("next") || "/account";
  try {
    const url = new URL(p, location.origin);
    return url.origin === location.origin &&
      p.startsWith("/") &&
      !p.startsWith("//")
      ? url.pathname + url.search
      : "/account";
  } catch {
    return "/account";
  }
};
export const nextLogin = () =>
  "/login?next=" + encodeURIComponent(location.pathname + location.search);
export function Resource({ r, children }: any) {
  if (r.error)
    return (
      <div role="alert" className="notice">
        {r.error} <button onClick={r.refresh}>重试</button>
      </div>
    );
  if (r.data === null) return <p role="status">正在读取…</p>;
  return children(r.data);
}

export function requestId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return [...crypto.getRandomValues(new Uint8Array(16))]
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
}

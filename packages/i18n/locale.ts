import { translate, loadEnglish, englishLoaded, type Locale } from "./catalog.ts";
export { loadEnglish } from "./catalog.ts";
export type { Locale } from "./catalog.ts";
const key = "nyp_language";
const listeners = new Set<() => void>();
const valid = (value: string | null | undefined): value is Locale => value === "en" || value === "zh-CN";

function preference(): Locale {
  if (typeof window === "undefined") return "zh-CN";
  const explicit = new URLSearchParams(location.search).get("lang");
  const cookie = document.cookie.split("; ").find(item => item.startsWith(key + "="))?.slice(key.length + 1);
  if (valid(explicit)) return explicit;
  if (valid(cookie)) return cookie;
  try {
    const saved = localStorage.getItem(key);
    if (valid(saved)) return saved;
  } catch { /* Private browsing can disable storage. */ }
  return "zh-CN";
}
let current = preference();
export const getLocale = (): Locale => current;
export function subscribeLocale(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function persist() {
  document.documentElement.lang = current;
  document.querySelector('link[rel="manifest"]')?.setAttribute("href", current === "en" ? "/app.en.webmanifest" : "/app.webmanifest");
  document.querySelector('meta[name="description"]')?.setAttribute("content", current === "en" ? "SSBS New Year Party 2027. Join the audience, find your lottery tickets and collect prizes." : "SSBS 2027 新年晚会：抽奖、现场互动、抽奖券与领奖安排。");
  const domain = /(^|\.)ssbs\.app$/i.test(location.hostname) ? "; Domain=ssbs.app" : "";
  document.cookie = key + "=" + current + "; Path=/; Max-Age=31536000; SameSite=Lax" + domain + (location.protocol === "https:" ? "; Secure" : "");
  try { localStorage.setItem(key, current); } catch { /* The current tab still works. */ }
}
if (typeof window !== "undefined") persist();
export function setLocale(locale: Locale) {
  if (locale === current) return;
  if (locale === "en" && !englishLoaded()) {
    void loadEnglish().then(() => setLocale(locale));
    return;
  }
  current = locale;
  if (typeof window === "undefined") return;
  persist();
  const url = new URL(location.href);
  if (url.searchParams.has("lang")) {
    url.searchParams.set("lang", locale);
    history.replaceState(history.state, "", url);
  }
  for (const listener of listeners) listener();
}
export function t(source: string, values?: Record<string, string | number>) {
  return translate(current, source, values);
}

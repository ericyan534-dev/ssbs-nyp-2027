import { StaffLogin } from "../admin/StaffLogin";
import { renderToStaticMarkup } from "react-dom/server";
import { setLocale, loadEnglish, type Locale } from "../../packages/i18n/locale";
import { Account } from "./Account";
import { InlineRoomPrint } from "../../packages/ui/TheatreRoom";
import { Home } from "./Home";
import { LiveLobby } from "./LiveLobby";
import { Store, Listing } from "./Lottery";
import { StudentShell } from "./StudentShell";
// Server rendering is synchronous, so the English tables are loaded before any request.
await loadEnglish();

declare const __ENGLISH_BUNDLE__: string;

type Entry = { path?: string; search?: string; guest?: boolean; venue?: string };

// Render only views based on public data. Signed-in account details load in the browser.
export function renderEntrance(locale: Locale, programme: unknown, phonePrint?: string, entry: Entry = {}) {
  setLocale(locale);
  const { path = "/", search = "", guest = false, venue = "" } = entry;
  const english = locale === "en";
  const query = new URLSearchParams(search);
  query.set("lang", english ? "zh-CN" : "en");
  const language = <a className="language-switch" href={path + "?" + query}
    lang={english ? "zh-CN" : "en"} aria-label={english ? "切换为中文" : "Switch to English"}>
    {english ? "中文" : <><span className="language-full">English</span><span className="language-short">EN</span></>}
  </a>;
  const resource = {data: programme, error: "", status: 200, refresh() {}};
  const room = path === "/" ? "street" : path === "/account" ? "account" : path === "/live" ? "live" : "tickets";
  const content = path === "/lottery" ? <Store programme={resource} initialSearch={search} printed />
    : path === "/account" ? <Account initialGuest={guest} />
    : path === "/prizes" ? <Listing kind="prizes" programme={resource} />
    : path === "/live" ? <LiveLobby venue={venue} accountAction={<a href="/live?entry=student">用账号接收中奖提醒</a>} />
    : <Home programme={programme} phonePrint={phonePrint} />;
  // Start the translation bundle alongside the app on English visits only.
  const hint = english ? '<link rel="modulepreload" crossorigin href="' + __ENGLISH_BUNDLE__ + '">' : "";
  return hint + renderToStaticMarkup(<StudentShell path={path} route={path} room={room}
    active={path} studentLink={value => value} language={language}>
    <InlineRoomPrint.Provider value={phonePrint ? {room, src: phonePrint} : undefined}>{content}</InlineRoomPrint.Provider>
  </StudentShell>);
}

export function renderStaffEntry(locale: Locale) {
  setLocale(locale);
  return renderToStaticMarkup(<StaffLogin standalone studentUrl="https://student.invalid/" after={() => {}} />);
}

import { FestivalHeader } from "../../packages/ui/FestivalHeader";
import { resumeCheckout } from "./checkout-return";
import { warmRoomLinks } from "./warm-art";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { useData, Empty, Resource } from "../../packages/ui/forms";
import { getLocale, t, subscribeLocale, loadEnglish } from "../../packages/i18n/locale";
import { LanguageSwitch } from "../../packages/i18n/LanguageSwitch";
import { VenueTransfer, resumePage } from "./AudienceLock";
import { useLive } from "./live-state";
import { Store, Winner, Checkout, Tickets, Listing, Proof, EmbeddedPayment } from "./Lottery";
import { Account, Auth } from "./Account";
import { Live, VenueParticipation as Audience } from "./Live";
import { InlineRoomPrint } from "../../packages/ui/TheatreRoom";
import { StudentShell, nav } from "./StudentShell";
import { Home } from "./Home";
import { drawPagesOpen } from "../../packages/ui/event-phase";
import "./style.css";
import "./programme.css";
import "./session.css";
import "./booking.css";
import "./participation.css";
import "./theatre-rooms.css";
import "./festival.css";
import "./prize-rooms.css";
const load = (fn: any, name: string) =>
  lazy(() => fn().then((m: any) => ({ default: m[name] })));
const stage = () => import("../stage/Stage");
const Admin = load(() => import("../admin/Admin"), "Admin"),
  Control = load(stage, "Control"),
  Projection = load(stage, "Projection");
// Present only in an uncached homepage response after the venue confirms it is unlocked.
const entranceData = document.getElementById("entrance-programme");
const streetSource = document.querySelector<HTMLSourceElement>("#root .street-window source[type='image/avif']")?.srcset;
const entrancePrint = streetSource?.startsWith("data:image/avif;") ? streetSource : undefined;
const firstPrint = document.querySelector<HTMLSourceElement>("#root .room-print source[type='image/avif']")?.srcset;
const firstRoom = ({"/lottery":"tickets","/live":"live","/account":"account"} as Record<string,string>)[location.pathname];
const inlineRoom = firstPrint?.startsWith("data:image/avif;") && firstRoom ? { room: firstRoom, src: firstPrint } : undefined;
const publicTabs = new Set(["/",...nav.map(([href]) => href), "/prizes"]);
const studentRoutes = new Set([...publicTabs, "/login", "/signup", "/recover", "/checkout", "/tickets", "/claims", "/results", "/verify"]);
const entranceProgramme = entranceData ? JSON.parse(entranceData.textContent || "null") : null;
function EventDayDraw({ children }: { children: React.ReactNode }) {
  const programme = useData("/api/v1/programme", 15000);
  return <Resource r={programme}>{(event: any) => {
    return drawPagesOpen(event) ? children : <Empty title="活动当天开放" href="/" link="返回首页" />;
  }}</Resource>;
}
const GrantNotice = load(() => import("./GrantNotice"), "GrantNotice");
const PaymentReturn = lazy(() => import("./PaymentReturn"));
function App() {
  const locale = useSyncExternalStore(subscribeLocale, getLocale);
  const [route, setRoute] = useState(() => location.pathname + location.search);
  const focusContent = useRef(false);
  useEffect(() => {
    const restore = () => {
      focusContent.current = true;
      setRoute(location.pathname + location.search);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  useLayoutEffect(() => {
    if (focusContent.current) {
      document.getElementById("content")?.focus({ preventScroll: true });
      focusContent.current = false;
    }
  }, [route]);
  const path = route.split("?")[0].replace(/\/$/, "") || "/";
  const cfg = useData("/api/v1/config", 0, true).data;
  const staffHost =
      location.hostname.startsWith("admin.") ||
      (cfg && !cfg.local && location.origin === cfg.admin),
    stageHost = location.hostname.startsWith("stage.");
  useEffect(() => {
    if (cfg && !cfg.local && path === "/admin" && !staffHost)
      location.replace(cfg.admin);
  }, [cfg, staffHost, path]);
  const staff = staffHost || (path === "/admin" && !!cfg?.local),
    screen = stageHost || path === "/stage",
    ctl = path === "/control";
  useEffect(() => {
    const sections: Record<string, string> = {
      "/lottery": "购票",
      "/live": "现场互动",
      "/checkout": "订单结账",
      "/checkout/wechat": "微信支付",
      "/account": "我的账户",
      "/tickets": "我的抽奖券",
      "/prizes": "奖项",
      "/results": "获奖结果",
      "/claims": "领奖",
      "/verify": "抽奖核验",
      "/signup": "创建账号",
      "/login": "登录",
      "/recover": "登录",
    };
    const name = staff
      ? "制作办公室"
      : screen
        ? "舞台投影"
        : ctl
          ? "现场导播"
          : sections[path] || (path.startsWith("/live/") ? "现场互动" : "");
    document.title = (name ? t(name) + " · " : "") + t("新年晚会 2027 · SSBS");
  }, [path, staff, screen, ctl, locale]);
  const edge = cfg?.edge || location.hostname.startsWith("venue.");
  const active =
    path === "/" && edge ? "/live" : path === "/"
      ? "/"
      : path.startsWith("/live")
        ? "/live"
        : [
              "/tickets",
              "/claims",
              "/login",
              "/signup",
              "/account",
              "/recover",
            ].includes(path)
          ? "/account"
          : "/lottery";
  const room = active === "/" ? "street" : active === "/lottery" ? "tickets" : active === "/live" ? "live" : "account";
  const publicOrigin = cfg?.public || (edge ? "https://ssbs.app" : "");
  const audiencePage = !staffHost && !stageHost && !["/stage", "/control", "/admin"].includes(path);
  const live = useLive(audiencePage);
  useEffect(() => {
    if (staff || screen || ctl || edge || live.locked) return;
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted && location.pathname === "/tickets" && new URLSearchParams(location.search).get("payment") === "return") {
        location.reload();
      } else resumeCheckout();
    };
    resumeCheckout();
    const foreground = () => { if (!document.hidden) resumeCheckout(); };
    window.addEventListener("pageshow",restore);
    window.addEventListener("focus",foreground);
    document.addEventListener("visibilitychange",foreground);
    return () => {
      window.removeEventListener("pageshow",restore);
      window.removeEventListener("focus",foreground);
      document.removeEventListener("visibilitychange",foreground);
    };
  }, [staff,screen,ctl,edge,live.locked]);
  useEffect(() => {
    if (audiencePage && !edge && !live.locked) return warmRoomLinks();
  }, [audiencePage, edge, live.locked]);
  const mainTab = publicTabs.has(path);
  const programme = useData(audiencePage && mainTab && !edge && !live.locked ? "/api/v1/programme" : "", path === "/prizes" ? 8000 : 15000, true);
  const publicProgramme = { ...programme, data: programme.data || entranceProgramme };
  function followTab(event: React.MouseEvent<HTMLElement>) {
    if (!studentRoutes.has(path) || !audiencePage || live.locked || event.defaultPrevented || event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) return;
    const url = new URL(anchor.href);
    if (url.origin !== location.origin || url.hash || !studentRoutes.has(url.pathname)) return;
    if ([...url.searchParams.keys()].some(key => !["next", "bundle", "qty"].includes(key))) return;
    event.preventDefault();
    if (location.pathname + location.search === url.pathname + url.search) return;
    history.pushState(null, "", url);
    focusContent.current = true;
    setRoute(url.pathname + url.search);
    window.scrollTo(0, 0);
  }
  const forced = audiencePage && live.locked;
  useEffect(() => {
    if (!audiencePage || !cfg || !live.connected || live.locked) return;
    if (edge && new URLSearchParams(location.search).get("return") === "site")
      location.replace(new URL("/?resume=audience", publicOrigin).href);
    else if (!edge) resumePage();
  }, [audiencePage, cfg, edge, live.locked, live.connected, publicOrigin]);
  const studentLink = (path: string) =>
    edge && !path.startsWith("/live") ? publicOrigin + path : path;
  let content;
  if (staff) content = <Admin cfg={cfg} />;
  else if (screen) content = <Projection />;
  else if (ctl) content = <Control />;
  else if (path === "/" && edge) content = <Live cfg={cfg} />;
  else if (path === "/") content = <Home programme={programme.data || entranceProgramme} live={live.state} phonePrint={entrancePrint} />;
  else if (path === "/lottery") content = <Store programme={publicProgramme} />;
  else if (path === "/checkout/wechat") content = <EmbeddedPayment />;
  else if (path === "/checkout") content = <Checkout />;
  else if (path === "/account") content = <Account initialGuest={entranceData?.dataset.guest === "true"} />;
  else if (path === "/tickets" && new URLSearchParams(location.search).get("payment")==="return") content = <Suspense fallback={<p role="status">{getLocale()==="en" ? "Checking your tickets…" : "正在查询抽奖券…"}</p>}><PaymentReturn /></Suspense>;
  else if (path === "/tickets") content = <Tickets />;
  else if (path === "/results") content = <EventDayDraw><Listing kind="results" edge={edge} publicOrigin={publicOrigin} /></EventDayDraw>;
  else if (["/prizes", "/claims"].includes(path))
    content = (
      <Listing kind={path.slice(1)} edge={edge} publicOrigin={publicOrigin} programme={publicProgramme} />
    );
  else if (["/signup", "/login", "/recover"].includes(path))
    content = <Auth mode={path.slice(1)} />;
  else if (path === "/verify") content = <EventDayDraw><Proof /></EventDayDraw>;
  else if (/^\/live(?:\/(geo|poll|ai|wrapped|danmu))?$/.test(path))
    content = <Live cfg={cfg} />;
  else content = <Empty title="找不到此页面" href="/" link="返回首页" />;
  const body = (
    <Suspense fallback={<p role="status">正在打开…</p>}>{content}</Suspense>
  );
  if (staff || screen || ctl) return body;
  if (edge && live.connected && !forced && new URLSearchParams(location.search).get("return") === "site")
    return <main className="audience-transfer" role="status">正在返回原页面…</main>;
  if (path === "/" && !edge && audiencePage && !live.checked && !forced)
    return <div className="house house-street"><FestivalHeader tools={<LanguageSwitch />} /><main className="wrap home" aria-busy="true"><Home programme={entranceProgramme} checking /></main></div>;
  if (audiencePage && !live.checked && !forced) return <div className={"house house-" + room}><main className="audience-transfer" role="status">正在打开…</main></div>;
  if (forced && live.connected && !edge && !cfg?.local) {
    if (!cfg) return <main role="status">正在进入现场节目…</main>;
    return <VenueTransfer venue={cfg.venue} />;
  }
  if (forced) return (
    <div className="house house-live audience-focus">
      <FestivalHeader tools={<LanguageSwitch />}><strong className="fh-section">主持人现场节目</strong></FestivalHeader>
      <main className="wrap interior" id="content"><Suspense fallback={<p role="status">正在打开…</p>}><Audience /></Suspense></main>
      <p className="focus-notice">活动结束后，网站导航将自动恢复。</p>
      <Suspense fallback={null}><Winner edge={edge} locked /></Suspense>
    </div>
  );

  return <StudentShell path={path} route={route} room={room} active={path === "/prizes" ? "/prizes" : active} studentLink={studentLink}
    language={<LanguageSwitch />} onClick={followTab} notice={!["/signup", "/login", "/recover"].includes(path) &&
      <Suspense fallback={null}>{!edge && !path.startsWith("/checkout") && path!=="/live" && !(path==="/tickets" && new URLSearchParams(location.search).get("payment")==="return") && <GrantNotice path={path}/>}<Winner edge={edge} centralOnly={!edge && (location.hostname === "ssbs.app" || (!!cfg && !cfg.local))} /></Suspense>}>
    <InlineRoomPrint.Provider value={inlineRoom}>{body}</InlineRoomPrint.Provider>
  </StudentShell>;
}
const mount = () => createRoot(document.getElementById("root")!).render(<App />);
const fullStyle = document.querySelector<HTMLLinkElement>("link[data-full-style]");
const staffEntry = document.querySelector<HTMLElement>("#root[data-staff-signin]");
const start = () => {
if (location.pathname==="/touch-id" && (location.hostname.startsWith("admin.") || ["localhost","127.0.0.1"].includes(location.hostname))) {
  void import("../admin/FirstPasskey").then(({FirstPasskey})=>createRoot(document.getElementById("root")!).render(<FirstPasskey/>));
} else if (staffEntry) {
  const studentUrl = staffEntry.querySelector<HTMLAnchorElement>(".student-return")!.href;
  void import("../admin/StaffLogin").then(({ StaffLogin }) => {
    hydrateRoot(staffEntry, <StaffLogin standalone studentUrl={studentUrl} after={() => location.reload()} />);
  });
} else if (fullStyle && !fullStyle.sheet) {
  fullStyle.addEventListener("load", mount, { once: true });
  fullStyle.addEventListener("error", mount, { once: true });
  fullStyle.media = "all";
} else {
  if (fullStyle) fullStyle.media = "all";
  mount();
}
};
// English text loads on demand; Chinese renders at once.
if (getLocale() === "en") void loadEnglish().then(start, start);
else start();
if ("serviceWorker" in navigator) {
  const install = () => navigator.serviceWorker.register("/sw.js").catch(() => {});
  if (document.readyState === "complete") void install();
  else window.addEventListener("load", install, { once: true });
}

import { DrawScreen } from "./DrawScreen";
import { FestivalHeader } from "../../packages/ui/FestivalHeader";
import { StaffLogin } from "./StaffLogin";
import { useEffect, useRef, useState } from "react";
import {
  api,
  Button,
  Field,
  Feedback,
  useAction,
  useData,
} from "../../packages/ui/forms";
import { SignInSecurity } from "./SignInSecurity";
import { TicketGrants } from "./TicketGrants";
import { GrandPrizeDesk } from "./GrandPrizeDesk";
import { Media } from "../../packages/ui/Media";
import { Brand, Icon, PageHead, word, Crest } from "./Desk";
import { Overview, Orders, Reports, Audit, Mail, Health } from "./Ledger";
import { Catalogue, Draw, Claims, People, StageLink } from "./Production";
import { LanguageSwitch } from "../../packages/i18n/LanguageSwitch";
import { t } from "../../packages/i18n/locale";
import "./staff.css";

const sections = [
  {
    group: "票务",
    pages: [
      ["overview", "活动概览", "House Report"],
      ["orders", "订单与抽奖券", "Order Ledger"],
      ["grants", "发放赠票", "Issue tickets"],
      ["packages", "套餐管理", "Ticket Office"],
    ],
  },
  {
    group: "奖项",
    pages: [
      ["slots", "奖项设置", "Prize Catalogue"],
      ["draw", "开奖与公示", "Draw Register"],
      ["claims", "奖品核销", "Collection Desk"],
    ],
  },
  {
    group: "演出",
    pages: [
      ["stage", "现场制作", "Stage Direction"],
      ["assets", "素材库", "Media Library"],
    ],
  },
  {
    group: "管理",
    pages: [
      ["analytics", "数据统计", "Event Accounts"],
      ["people", "人员权限", "Staff Register"],
      ["security", "登录安全", "Account Security"],
      ["mail", "邮件队列", "Dispatch Office"],
      ["health", "系统健康", "System Monitor"],
      ["audit", "审计记录", "Audit Journal"],
    ],
  },
];
const roles: Record<string, string[]> = {
  finance: ["overview", "orders", "analytics"],
  claims: ["overview", "claims"],
  operator: ["overview", "stage"],
  moderator: ["overview", "stage"],
};
export function Admin({ cfg }: any) {
  const user = useData("/api/v1/admin/me"),
    a = useAction(),
    [requested, select] = useState(location.hash.slice(1) || "overview"),
    [open, menu] = useState(false),
    [filter, setFilter] = useState(""),
    finder = useRef<HTMLInputElement>(null),
    menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && user.data?.role === "admin") {
        event.preventDefault();
        menu(true);
        requestAnimationFrame(() => finder.current?.focus());
      }
      if (event.key === "Escape" && (open || document.activeElement === finder.current)) {
        setFilter("");
        menu(false);
        if (window.matchMedia("(max-width: 720px)").matches) menuButton.current?.focus();
        else document.getElementById("office-content")?.focus();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [open, user.data?.role]);
  useEffect(() => {
    const sync = () => {
      select(location.hash.slice(1) || "overview");
      menu(false);
      setFilter("");
      requestAnimationFrame(() => document.getElementById("office-content")?.focus());
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  if (!user.data) {
    if (user.status === 401 || (!user.status && !user.error && document.querySelector('meta[name="staff-entry"][content="signin"]'))) return <StaffLogin after={user.refresh} studentUrl={cfg?.public || "/"} />;
    return (
      <main className="office-login">
        <Brand />
        <div role="status">
          {user.error || "正在打开工作人员工作台…"}{" "}
          {user.error && <button onClick={user.refresh}>重试</button>}
        </div>
      </main>
    );
  }
  if(requested==="draw-login" && user.data.role==="admin")
    return <StaffLogin studentUrl={cfg?.public || "/"} after={()=>{location.replace("#draw");location.reload()}}/>;
  if (requested==="draw-screen" && user.data.role==="admin") return <DrawScreen />;
  const role = user.data.role,
    allowed = (id: string) => role === "admin" || roles[role]?.includes(id),
    page =
      sections
        .flatMap((s) => s.pages)
        .find((p) => p[0] === requested.split("?")[0] && allowed(p[0])) ||
      sections[0].pages[0],
    tab = page[0];
  const match = (page: string[]) =>
    allowed(page[0]) && [...page, t(page[1])].join(" ").toLowerCase().includes(filter.trim().toLowerCase());
  const matches = sections.flatMap((section) => section.pages.filter(match));
  function navigate(id: string) {
    menu(false);
    setFilter("");
    if (id !== tab) location.hash = id;
  }
  return (
    <div className="office">
      <a
        className="skip"
        href="#office-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("office-content")?.focus();
        }}
      >
        跳至工作区
      </a>
      <FestivalHeader home="#overview" tools={<>
        <LanguageSwitch />
        <span className="staff-identity">
          <i />
          <span className="staff-name" title={user.data.username} translate="no">{user.data.username}</span>
          <span>{word(role)}</span>
        </span>
        <button
          className="icon-btn"
          aria-label="退出工作人员账号"
          title="退出"
          onClick={() =>
            a.run(async () => {
              await api("/api/v1/admin/auth/logout", {});
              location.reload();
            })
          }
        >
          <Icon name="exit" />
        </button>
      </>}><strong className="fh-section">制作办公室</strong></FestivalHeader>
      <div className="office-body">
        <aside className="office-sidebar">
          <button
            ref={menuButton}
            className="mobile-office-menu"
            aria-expanded={open}
            aria-controls="office-nav"
            onClick={() => { menu(!open); setFilter(""); }}
          >
            <Icon name={open ? "close" : "menu"} />
            <span>{page[1]}</span>
            <small>{open ? "收起目录" : "工作导航"}</small>
          </button>
          <nav
            id="office-nav"
            aria-label="管理功能"
            className={open ? "is-open" : ""}
          >
            {role === "admin" && (
              <div className="desk-finder">
                <Icon name="search" />
                <input ref={finder} type="search" aria-label="查找工作区" placeholder="查找工作区"
                  value={filter} onChange={(event) => setFilter(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && filter.trim() && matches.length === 1) {
                      event.preventDefault();
                      navigate(matches[0][0]);
                      setFilter("");
                      document.getElementById("office-content")?.focus();
                    }
                  }} />
                {!!filter && <button type="button" className="clear-finder" aria-label="清除查找内容"
                  onClick={() => { setFilter(""); finder.current?.focus(); }}><Icon name="close" /></button>}
              </div>
            )}
            {!matches.length && <p className="desk-note" role="status">没有匹配的工作区。</p>}
            {sections.map(({ group, pages }) => {
              const shown = pages.filter(match);
              return (
                shown.length > 0 && (
                  <section key={group}>
                    <h2>{group}</h2>
                    {shown.map(([id, title]) => (
                      <a
                        href={"#" + id}
                        key={id}
                        aria-current={tab === id ? "page" : undefined}
                        onClick={() => { menu(false); setFilter(""); }}
                      >
                        <Icon name={id} />
                        {title}
                      </a>
                    ))}
                  </section>
                )
              );
            })}
          </nav>
        </aside>
        <main id="office-content" tabIndex={-1} className="office-work">
          {tab!=="security"&&<PageHead name={page[1]} english={page[2]} icon={tab} />}
          <Feedback a={a} />
          <div key={requested} className="desk-content">
            {tab === "overview" ? (
              <Overview navigate={navigate} allowed={allowed} role={role} />
            ) : tab === "grants" ? (
              <TicketGrants operator={user.data.username}/>
            ) : tab === "orders" ? (
              <Orders role={role} initialStatus={new URLSearchParams(requested.split("?")[1]).get("status") || ""} initialOrder={new URLSearchParams(requested.split("?")[1]).get("order") || ""} />
            ) : tab === "packages" || tab === "slots" ? (
              <>{tab === "slots" && <GrandPrizeDesk />}<Catalogue type={tab} /></>
            ) : tab === "draw" ? (
              <Draw />
            ) : tab === "claims" ? (
              <Claims role={role} />
            ) : tab === "stage" ? (
              <StageLink cfg={cfg} role={role} />
            ) : tab === "assets" ? (
              <Media path="/api/v1/admin/assets" />
            ) : tab === "analytics" ? (
              <Reports />
            ) : tab === "security" ? (
              <SignInSecurity/>
            ) : tab === "people" ? (
              <People />
            ) : tab === "mail" ? (
              <Mail />
            ) : tab === "audit" ? (
              <Audit />
            ) : (
              <Health />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

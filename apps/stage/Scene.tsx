import { CampusScreen } from "./CampusScreen";
import { BinaryPoll } from "./BinaryPoll";
import { levelName } from "../web/FloorPicker";
import { t } from "../../packages/i18n/locale";
import { useEffect, useRef, useState } from "react";
import { Danmu } from "./Danmu";
import { modeName } from "../web/Live";
import { Engraving } from "../../packages/ui/Programme";
import { word } from "../admin/Desk";

export const scenes: Record<string, string> = {
  opening: "开场",
  countdown: "开场倒计时",
  transition: "节目转场",
  round: "当前节目",
  trailer: "抽奖预告",
  "prize-intro": "下一奖项",
  award: "中奖号码",
  after: "散场与领奖",
  slate: "节目稍后继续",
  blank: "黑屏",
};
export const roundStates: Record<string, string> = {
  READY: "待播",
  OPEN: "作答中",
  PAUSED: "已暂停",
  LOCKED: "已截止",
  REVEALED: "已揭晓",
  FINISHED: "已结束",
};
function Proscenium() {
  return (
    <svg
      className="proscenium"
      viewBox="0 0 1600 900"
      preserveAspectRatio="none"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
    >
      <path d="M36 100V65h28V41h42V24h1388v17h42v24h28v35m0 700v35h-28v24h-42v17H106v-17H64v-24H36v-35" />
      <path
        opacity=".5"
        d="M46 119V75h28V51h42V34h1368v17h42v24h28v44M46 781v44h28v24h42v17h1368v-17h42v-24h28v-44"
      />
      {[-1, 1].map((sign) => (
        <g
          key={sign}
          transform={sign === 1 ? "translate(1600 0) scale(-1 1)" : ""}
        >
          {Array.from({ length: 10 }, (_, i) => (
            <path
              key={i}
              opacity={0.09 + i * 0.017}
              d={
                "M0 450L" +
                (80 + i * 20) +
                " 35 M0 450L" +
                (80 + i * 20) +
                " 865"
              }
            />
          ))}
        </g>
      ))}
    </svg>
  );
}
function Emblem() {
  return (
    <svg
      className="stage-emblem"
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      aria-hidden="true"
    >
      <path d="M8 48V31l8-5V16l8 7V8l8 9 8-9v15l8-7v10l8 5v17L32 58Z" />
      <path d="M8 31l24 20 24-20M16 26l16 25 16-25M24 23l8 28 8-28M32 17v34" />
    </svg>
  );
}
export function TimeLeft({
  until,
  remaining,
  call = false,
}: {
  until?: number;
  remaining?: number;
  call?: boolean;
}) {
  const [now, set] = useState(Date.now());
  useEffect(() => {
    set(Date.now());
    if (remaining != null) return;
    const t = setInterval(() => set(Date.now()), 500);
    return () => clearInterval(t);
  }, [until, remaining]);
  if (!until && remaining == null) return null;
  const sec = Math.max(0, Math.ceil((remaining ?? Number(until) - now) / 1000));
  if (call)
    return sec > 0 ? (
      <p className="stage-call">
        请中奖同学上台　{Math.floor(sec / 60)}:
        {String(sec % 60).padStart(2, "0")}
      </p>
    ) : null;
  const hours = Math.floor(sec / 3600);
  return (
    <strong className="scene-clock">
      {hours > 0 ? String(hours).padStart(2, "0") + ":" : ""}
      {String(Math.floor(sec / 60) % 60).padStart(2, "0")}:
      {String(sec % 60).padStart(2, "0")}
    </strong>
  );
}
function AwardPlate({
  award,
  replay,
  animate,
}: {
  award: any;
  replay: number;
  animate: boolean;
}) {
  const [rolling, roll] = useState(false);
  useEffect(() => {
    if (!animate || matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    roll(true);
    const t = setTimeout(() => roll(false), 1000);
    return () => clearTimeout(t);
  }, [award.id, replay]);
  return (
    <div className="winning-plate">
      <Emblem />
      <p>年度抽奖 · {word(award.tier)}</p>
      <h1 translate="no">{award.title}</h1>
      <strong className={rolling ? "rolling" : ""} aria-label={award.number}>
        {rolling
          ? String(award.number)
              .split("")
              .map((n, i) => (
                <span key={i}>
                  <i>{"0123456789" + n}</i>
                </span>
              ))
          : award.number}
      </strong>
      <TimeLeft until={award.callUntil} call />
    </div>
  );
}
function chunks<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
}
function Round({ r }: { r: any }) {
  const [page, select] = useState(0),
    res = r.result || {},
    revealed = ["REVEALED", "FINISHED"].includes(r.state),
    stats = Array.isArray(res.counts),
    max = Math.max(1, ...(res.counts || [])),
    total = (res.counts || []).reduce((a: number, b: number) => a + b, 0);
  const choices = (r.choices || []).map((text: string, index: number) => ({
    text,
    index,
    value: res.counts?.[index],
  }));
  if (stats && r.format === "ranking")
    choices.sort((a: any, b: any) => b.value - a.value || a.index - b.index);
  const longest = Math.max(0, ...choices.map((o: any) => [...o.text].length)),
    size =
      longest > 45 ? 1 : longest > 22 ? 2 : longest > 12 || r.image ? 4 : 6;
  const options = chunks<any>(choices, size),
    words = chunks<any>(res.words || [], 10),
    leaders = chunks<any>(res.leaders || [], 5);
  const hasText = revealed && (res.explanation || res.fact || r.mode === "ai"),
    textParts: string[] = hasText
      ? chunks<string>(
          Array.from(String(res.explanation || res.fact || "")),
          84,
        ).map((x) => x.join(""))
      : [];
  const firstPages = Math.max(1, options.length, words.length),
    pages = firstPages + textParts.length + leaders.length;
  useEffect(() => {
    select(0);
    if (pages < 2) return;
    const t = setInterval(() => select((n) => (n + 1) % pages), 6500);
    return () => clearInterval(t);
  }, [r.id, r.state, pages]);
  const resultPage = page >= firstPages && page < firstPages + textParts.length,
    leaderPage = page >= firstPages + textParts.length,
    hasImage = (r.image || r.map) && !resultPage && !leaderPage,
    denominator = r.format === "multiple" ? r.count : total;
  if (r.views && !leaderPage)
    return <CampusScreen round={r} status={roundStates[r.state]} clock={["OPEN","PAUSED"].includes(r.state) && <TimeLeft until={r.deadline} remaining={r.state==="PAUSED"?r.remaining:undefined}/>}/>;
  if (r.mode==="poll" && r.format==="single" && r.choices.length===2 && !r.image && r.title.length<=100 && longest<=35)
    return <BinaryPoll round={r} status={roundStates[r.state]}
      clock={["OPEN","PAUSED"].includes(r.state) && <TimeLeft until={r.deadline} remaining={r.state==="PAUSED"?r.remaining:undefined} />}/>;
  return (
    <div className="round-layout">
      <header>
        <span className="scene-mode">
          {modeName[r.mode]}
          <i />
          {roundStates[r.state]}
        </span>
        <span className="round-gauges">
          {r.count != null && <span>{r.count} 人已提交</span>}
          {["OPEN", "PAUSED"].includes(r.state) && (
            <TimeLeft
              until={r.deadline}
              remaining={r.state === "PAUSED" ? r.remaining : undefined}
            />
          )}
        </span>
      </header>
      <div className={"scene-work " + (hasImage ? "has-image" : "")}>
        <div className="scene-question">
          <h1
            className={
              r.title.length > 60
                ? "long-question"
                : r.title.length > 30
                  ? "medium-question"
                  : ""
            }
          >
            {leaderPage
              ? "累计排行榜"
              : resultPage
                ? r.mode === "wrapped"
                  ? "往年调查结果"
                  : "正确答案"
                : <span translate="no">{r.title}</span>}
          </h1>
          {resultPage ? (
            <>
              {r.mode === "ai" && (
                <p className="stage-answer">{r.choices?.[res.answer]}</p>
              )}
              <p translate="no">{textParts[page - firstPages]}</p>
              {res.source && <small>来源 · <span translate="no">{res.source}</span></small>}
            </>
          ) : leaderPage ? (
            <ol
              className="scene-scores"
              start={(page - firstPages - textParts.length) * 5 + 1}
            >
              {(leaders[page - firstPages - textParts.length] || []).map(
                (p: any) => (
                  <li key={p.name}>
                    <span>{p.name}</span>
                    <b>{p.score} 分</b>
                  </li>
                ),
              )}
            </ol>
          ) : (
            <>
              {r.mode==="geo" && res.floor && <p>{t("正确楼层 · {floor}", {floor:levelName(res.floor)})}</p>}
              {r.mode==="geo" && res.floor && <p>{t("{n} 人选对楼层", {n:res.points.length})}</p>}
              {r.mode === "danmu" && <p>提交留言，经审核后上屏。</p>}
              {r.mode === "wrapped" && revealed && <p>今晚的现场预测</p>}
              {res.median != null && (
                <p>
                  中位数　<strong>{res.median}</strong>
                </p>
              )}
              {options[page]?.length ? (
                <div
                  className={
                    "scene-options " + (size <= 2 ? "long-options" : "")
                  }
                >
                  {options[page].map(({ text, index, value }: any) => (
                    <div key={index}>
                      <i>{String.fromCharCode(65 + index)}</i>
                      <span>{text}</span>
                      {stats && (
                        <>
                          <b>
                            {r.format === "ranking"
                              ? t("{score} 分", { score: value })
                              : (denominator
                                  ? Math.round((100 * value) / denominator) +
                                    "% · "
                                  : "") +
                                value +
                                " 票"}
                          </b>
                          <meter min="0" max={r.mode === "poll" && r.format!=="ranking" ? Math.max(1,denominator) : max} value={value} />
                        </>
                      )}
                    </div>
                  ))}
                </div>
              ) : words[page]?.length ? (
                <div className="word-wall">
                  {words[page].map((w: any) => (
                    <span
                      key={w.value}
                      style={{
                        fontSize:
                          2 +
                          Math.min(
                            1,
                            w.total / Math.max(1, res.words[0].total),
                          ) *
                            0.9 +
                          "cqw",
                      }}
                    >
                      <span translate="no">{w.value}</span> <b>{w.total}</b>
                    </span>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
        {hasImage &&
          (r.mode === "geo" && revealed ? (
            <div className="scene-map">
              <img src={r.plans?.[res.floor] || r.map} alt="校园地图" />
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {res.points?.map((p: any, i: number) => (
                  <g key={i}>
                    <line
                      x1={p.x * 100}
                      y1={p.y * 100}
                      x2={res.x * 100}
                      y2={res.y * 100}
                    />
                    <circle cx={p.x * 100} cy={p.y * 100} r=".8" />
                  </g>
                ))}
                <circle
                  className="answer-pin"
                  cx={res.x * 100}
                  cy={res.y * 100}
                  r="1.7"
                />
              </svg>
            </div>
          ) : (
            <img className="round-image" src={r.image} alt="节目题图" />
          ))}
      </div>
      {pages > 1 && (
        <div className="scene-page">
          {page + 1} / {pages}
        </div>
      )}
    </div>
  );
}
function Interstitial({ state, scene }: { state: any; scene: string }) {
  const next = state?.nextPrize;
  return (
    <div className={"opening-plate interstitial interstitial-" + scene}>
      {scene === "prize-intro" && next?.photo ? (
        <img className="award-photo" src={next.photo} alt={next.title} />
      ) : ["prize-intro", "trailer"].includes(scene) ? (
        <Engraving kind="awards" />
      ) : scene === "transition" ? (
        <Engraving kind="live" />
      ) : (
        <Emblem />
      )}
      {scene === "countdown" ? (
        <>
          <h1>距离开场</h1>
          <TimeLeft until={state?.countdownAt} />
        </>
      ) : scene === "prize-intro" ? (
        <>
          <p>即将揭晓{next?.tier ? " · " + t(word(next.tier)) : ""}</p>
          <h1>{next?.title || "年度奖项"}</h1>
          {next?.sponsor && <small>奖品提供 · {next.sponsor}</small>}
        </>
      ) : scene === "after" ? (
        <>
          <h1>新年快乐</h1>
          <p>登录 ssbs.app，在「我的」查看中奖通知与领取说明。</p>
        </>
      ) : scene === "trailer" ? (
        <>
          <h1>年度抽奖</h1>
          <p>即将揭晓幸运号码</p>
        </>
      ) : scene === "transition" ? (
        <>
          <h1>下一节目即将登场</h1>
          <span lang="en">
            SSBS New Year Party <i>2027</i>
          </span>
        </>
      ) : (
        <>
          <h1>
            {scene === "slate"
              ? "节目稍后继续"
              : scene === "award"
                ? "等待奖项揭晓"
                : scene === "round"
                  ? "等待节目开始"
                  : "新年晚会"}
          </h1>
          <span lang="en">
            SSBS New Year Party <i>2027</i>
          </span>
        </>
      )}
    </div>
  );
}
export function Scene({ state, mini = false, report = false }: { state: any; mini?: boolean; report?: boolean }) {
  const scene = state?.scene || "opening",
    award = state?.award,
    r = state?.round;
  const previous = useRef<{ seq: number; award: string; replay: any } | null>(
    null,
  );
  useEffect(() => {
    if (state?.seq != null) {
      previous.current = {
        seq: state.seq,
        award: award?.id,
        replay: state?.replay,
      };
    }
  }, [state]);
  const animate = !!(
    state?.seq != null &&
    previous.current &&
    state.seq > previous.current.seq &&
    (previous.current.award !== award?.id ||
      previous.current.replay !== state.replay)
  );
  return (
    <section
      className={
        "show-screen " +
        (mini ? "monitor-screen" : "projector-screen") +
        " scene-" +
        scene +
        (scene === "round" && r?.mode === "danmu" ? " danmu-scene" : "")
      }
      aria-label={mini ? "节目监视画面" : "舞台投影"}
    >
      {scene !== "blank" && (
        <>
          <Proscenium />
          {scene === "round" && r ? (
            <>
              <Round key={r.id} r={r} />
              {r.mode === "danmu" && !state.danmuMuted && (
                <Danmu
                  report={!mini && report}
                  key={r.id}
                  messages={state.messages || []}
                  paused={r.state === "PAUSED"}
                />
              )}
            </>
          ) : scene === "award" && award ? (
            <AwardPlate
              key={award.id + "-" + (state.replay || 0)}
              award={award}
              replay={state.replay}
              animate={animate}
            />
          ) : (
            <Interstitial state={state} scene={scene} />
          )}
        </>
      )}
    </section>
  );
}

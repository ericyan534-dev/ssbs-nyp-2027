import { LiveLobby } from "./LiveLobby";
import { useLive } from "./live-state";
import { getLocale, t } from "../../packages/i18n/locale";
import { RoomHead } from "../../packages/ui/TheatreRoom";
import { type Floor, floors, floorCredit } from "../../packages/game-scoring/floors";
import { FloorPicker, levelName } from "./FloorPicker";
import { ModelCredit } from "./Panorama";
import { MapInput } from "./MapInput";
import { CampusMap } from "./CampusMap";
import { useEffect, useState, useRef } from "react";
import {
  requestId,
  api,
  Button,
  Field,
  Empty,
  useAction,
  Feedback,
  useData,
} from "../../packages/ui/forms";
export const modeName: Record<string, string> = {
  poll: "观众投票",
  geo: "校园寻踪",
  ai: "是人类还是 AI？",
  wrapped: "SSBS Wrapped",
  danmu: "现场弹幕",
};
const phaseName: Record<string, string> = {
  READY: "准备中",
  OPEN: "作答中",
  PAUSED: "已暂停",
  LOCKED: "已截止",
  REVEALED: "已揭晓",
  FINISHED: "已结束",
};
export { useLive } from "./live-state";
function quickPoll(r:any){
  return r.mode==="poll" && r.format==="single" && r.choices?.length===2;
}
export function RoundResult({ round: r, myPin }: any) {
  if (!r.showLiveCounts && !["REVEALED", "FINISHED"].includes(r.state))
    return null;
  const v = r.result;
  if (!v || !Object.values(v).some(item => item != null && (!Array.isArray(item) || item.length))) return null;
  return (
    <section className="results">
      {r.mode!=="geo" && <h2>
        {r.showLiveCounts && !["REVEALED", "FINISHED"].includes(r.state)
          ? "实时统计"
          : "本轮结果"}
      </h2>}
      {v.words?.map((w: any) => (
        <span key={w.value} className="poll-term">
          <span translate="no">{w.value}</span> × {w.total}
        </span>
      ))}
      {r.mode === "poll" && v.counts && r.format !== "ranking" && <div className="poll-results">
        {v.counts.map((n:number,i:number) => {
          const total = v.respondents ?? r.count ?? 0;
          const percent = total ? n / total * 100 : 0;
          const displayed = total && i===1 && r.format==="single" && v.counts.length===2
            ? 100-Math.round(v.counts[0]*100/total) : Math.round(percent);
          return <div className="poll-row" key={i}>
            <span translate="no">{r.choices[i]}</span><strong>{total ? displayed+"%" : "—"}</strong><small>{t("{n} 票",{n})}</small>
            <span className="vote-gauge"><i style={{width:percent+"%"}} /></span>
          </div>;
        })}
        <p>{t("共 {n} 人投票",{n:v.respondents ?? r.count ?? 0})}</p>
        {r.format === "multiple" && <small>多选题，每项按投票人数计算。</small>}
      </div>}
      {(r.mode !== "poll" || r.format === "ranking") && v.counts?.map((n: number, i: number) => (
        <div key={i}>
          <span translate={r.mode === "ai" ? undefined : "no"}>{r.choices[i]}</span>
          <span className="result-track" aria-hidden="true">
            <i style={{ width: (100 * n) / Math.max(1, ...v.counts) + "%" }} />
          </span>
          <b>{n}</b>
        </div>
      ))}
      {v.answer !== undefined && (
        <p>
          正确答案：{r.choices[v.answer]}。{v.explanation}
        </p>
      )}
      {v.fact && (
        <p>
          历年调查：{v.fact}
          <small>资料来源：{v.source}</small>
        </p>
      )}
      {v.median !== undefined && <p>中位数 {v.median ?? "—"}</p>}
      {v.floor && !r.views && <p>{t("正确楼层 · {floor}",{floor: levelName(v.floor)})}</p>}
      {r.mode === "geo" && (
        <div className="campus">
          <img src={r.plans?.[v.floor] || r.map} alt="校园地图" />
          {myPin && myPin.floor===v.floor && <>
            <svg className="distance-lines" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
              <line x1={myPin.x*100} y1={myPin.y*100} x2={v.x*100} y2={v.y*100} vectorEffect="non-scaling-stroke"/>
            </svg>
            <i className="my-guess" style={{left:myPin.x*100+"%",top:myPin.y*100+"%"}}/>
          </>}
          <b style={{ left: v.x * 100 + "%", top: v.y * 100 + "%" }}>◎</b>
        </div>
      )}
      {r.mode==="geo" && myPin?.floor===v.floor && myPin && <div className="pin-key"><span>我的标记</span><span>正确位置</span></div>}
      {r.mode!=="geo" && v.leaders?.map((p: any, i: number) => (
        <p key={p.name}>
          {i + 1} · {p.name} <b>{p.score} 分</b>
        </p>
      ))}
    </section>
  );
}
function RankChoices({
  choices,
  order,
  onChange,
}: {
  choices: string[];
  order: number[];
  onChange: (order: number[]) => void;
}) {
  const moving = useRef<number | null>(null);
  function move(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || to >= order.length) return;
    const next = [...order];
    next.splice(to, 0, next.splice(from, 1)[0]);
    onChange(next);
  }
  return (
    <>
      <p>拖动选项或使用箭头，按偏好排序。</p>
      <ol className="rank-ballot">
        {order.map((id, index) => (
          <li
            key={id}
            draggable
            onDragStart={() => {
              moving.current = index;
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (moving.current !== null) move(moving.current, index);
              moving.current = null;
            }}
            onDragEnd={() => {
              moving.current = null;
            }}
          >
            <b>{index + 1}</b>
            <span translate="no">{choices[id]}</span>
            <button
              type="button"
              disabled={!index}
              aria-label={t("{choice}上移", { choice: choices[id] })}
              onClick={() => move(index, index - 1)}
            >
              ↑
            </button>
            <button
              type="button"
              disabled={index === order.length - 1}
              aria-label={t("{choice}下移", { choice: choices[id] })}
              onClick={() => move(index, index + 1)}
            >
              ↓
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}
function tabValue(key: string) {
  try { return sessionStorage.getItem(key); } catch { return null; }
}
type Attempt = { value: any; key: string; audienceId?: string };
function Play({ r, audienceId, joined, clockOffset }: any) {
  const [v, set] = useState<any>(null),
    [viewFloor, setFloor] = useState<Floor | null>(null),
    [status, mark] = useState(""),
    [submitted, rememberSubmission] = useState<string>(),
    [recorded, setRecorded] = useState<any>(null),
    [personalScore, setPersonalScore] = useState<{
      score: number;
      distance: number | null;
    } | null>(null),
    a = useAction(),
    [now, tick] = useState(Date.now());
  const pending = "attempt:" + r.id;
  const edited = useRef(false), sentHere = useRef(false);
  const localAttempt = useRef<Attempt | null>(null);
  const [failure, setFailure] = useState("");
  const isMessage = r.mode === "danmu" || r.format === "word";
  function storeAttempt(attempt: Attempt | null) {
    localAttempt.current = attempt;
    try {
      if (attempt) sessionStorage.setItem(pending, JSON.stringify(attempt));
      else sessionStorage.removeItem(pending);
    } catch { /* Retry in memory if the browser blocks tab storage. */ }
  }
  function edit(value: any) {
    edited.current = true;
    setFailure("");
    set(value);
  }
  useEffect(() => {
    let active = true;
    const saved = readAttempt();
    if (saved) {
      rememberSubmission(JSON.stringify(saved.value));
      if (!edited.current) set(saved.value);
      mark("待确认");
    }
    if (joined) api("/live/v1/me")
      .then((m) => {
        if (active && typeof m.vote?.score === "number")
          setPersonalScore(m.vote);
        if (active && m.vote && ((!sentHere.current && !saved) || closed)) {
          const value = JSON.parse(m.vote.value);
          setRecorded(value);
          rememberSubmission(JSON.stringify(value));
          if (!edited.current) set(value);
          mark("已接收");
        }
      })
      .catch(() => {});
    const timer = r.state === "OPEN" ? window.setInterval(() => tick(Date.now()), 500) : undefined;
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [r.id, r.state, joined]);
  const inFlight = useRef(false);
  async function deliver(attempt: Attempt) {
    if (inFlight.current) return;
    inFlight.current = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 7000);
    try {
      const result = await api(
        "/live/v1/round/" + r.id + "/submit",
        { value: attempt.value },
        "POST",
        attempt.key, controller.signal,
      );
      if (readAttempt()?.key !== attempt.key) return;
      storeAttempt(null);
      if (result.status === "ACCEPTED") setRecorded(attempt.value);
      mark(result.status === "ACCEPTED" ? "已接收" : "已进入审核队列");
    } catch (e: any) {
      if (readAttempt()?.key !== attempt.key) return;
      if (e.status && e.status < 500) {
        storeAttempt(null);
        mark("未提交");
        setFailure(e.rawMessage === "请稍后再发送" ? "请稍候再发送留言。" : e.rawMessage || e.message);
        return;
      }
      // A lost response is ambiguous. Retry the same key until the venue confirms.
      mark("待确认");
    } finally {
      clearTimeout(timeout);
      inFlight.current = false;
    }
  }
  function readAttempt(): Attempt | null {
    if (localAttempt.current) return localAttempt.current;
    try {
      const saved = JSON.parse(tabValue(pending) || "null");
      return saved && typeof saved.key === "string" ? saved : null;
    } catch { return null; }
  }
  const expired = r.state === "OPEN" && now + clockOffset >= r.deadline;
  const closed = expired || ["LOCKED", "REVEALED", "FINISHED"].includes(r.state);
  useEffect(() => {
    const attempt = readAttempt();
    if (!attempt) return;
    if (closed || (joined && attempt.audienceId && attempt.audienceId !== audienceId)) {
      storeAttempt(null);
      mark(closed ? "本轮已截止，请以服务器记录为准" : "参与身份已改变，请重新作答");
    }
  }, [closed, joined, pending, audienceId]);
  useEffect(() => {
    if (!joined || r.state !== "OPEN" || expired) return;
    const retry = () => {
      const attempt = readAttempt();
      if (attempt && (!attempt.audienceId || attempt.audienceId === audienceId) && Date.now() + clockOffset < r.deadline)
        void deliver(attempt).catch(() => {});
    };
    window.addEventListener("online", retry);
    const timer = window.setInterval(retry, 3500);
    retry();
    return () => {
      window.removeEventListener("online", retry);
      clearInterval(timer);
    };
  }, [joined, audienceId, r.id, r.state, r.deadline, expired]);
  const value = v ?? (r.format === "ranking" ? r.choices.map((_: string, i: number) => i) : null);
  const changed = edited.current && JSON.stringify(value) !== submitted;
  const answered = submitted !== undefined && !changed && ["已接收", "已进入审核队列"].includes(status);
  const waiting = !changed && status === "待确认";
  const message = isMessage ? String(value ?? "").trim() : "";
  const messageSize = [...message].reduce((size, char) => size + (char.charCodeAt(0) > 255 ? 2 : 1), 0);
  const messageInvalid = messageSize > 80 || /https?:|www\.|[<>]/i.test(message);
  const numericInvalid = r.format === "numeric" && value !== null && (!Number.isInteger(value) || value < r.min || value > r.max);
  const floor: Floor = viewFloor || v?.floor || (r.plans?.["1F"] ? "1F" : floors.find(f => r.plans?.[f]));
  const valid = (!r.plans || value?.floor === floor) && value !== null && (!Array.isArray(value) || value.length > 0) && !numericInvalid &&
    (!isMessage || (!!message && !messageInvalid));
  const seconds = Math.max(0, Math.ceil((r.deadline - now - clockOffset) / 1000));
  const time = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  let receipt = status;
  if (changed && (submitted !== undefined || closed)) {
    receipt = closed ? "本轮已截止，当前修改未提交。"
      : status === "待确认" ? "当前修改尚未提交。上次提交仍待现场确认。"
      : "当前修改尚未提交。";
  } else if (closed && status === "待确认") receipt = "本轮已截止，请以服务器记录为准";
  const instant = quickPoll(r), geo=r.mode==="geo";
  const reveal=["REVEALED","FINISHED"].includes(r.state);
  const campusTitle = reveal && r.result?.floor
    ? (getLocale()==="en"?"Answer · ":"正确位置 · ")+r.result.floor
    : (getLocale()==="en"?"Pin the spot shown on stage":"看大屏，标出照片拍摄点");
  const missedLevel = geo && reveal && recorded?.floor && r.result?.floor && recorded.floor!==r.result.floor;
  const percentCredit = missedLevel ? floorCredit(recorded.floor,r.result.floor)*100 : 100;
  const canVote = !closed && r.state==="OPEN" && !!audienceId;
  const counts=instant && (recorded!=null || closed) && (r.showLiveCounts || reveal) ? r.result?.counts : undefined;
  const total=counts ? counts[0]+counts[1] : 0;
  const percent=total ? Math.round(counts[0]*100/total) : 0;
  async function submit(selection = value) {
    if (Date.now() + clockOffset >= r.deadline || r.state !== "OPEN") return;
    const saved = readAttempt();
    if (instant ? (selection == null || (selection === recorded && answered) || waiting || inFlight.current) : (!valid || answered || waiting)) return;
    if (instant) edit(selection);
    setFailure("");
    const attempt = {
      value:selection, audienceId,
      key:
        saved && JSON.stringify(selection) === JSON.stringify(saved.value)
          ? saved.key
          : requestId(),
    };
    sentHere.current = true;
    rememberSubmission(JSON.stringify(selection));
    storeAttempt(attempt);
    mark("待确认");
    if (joined) await deliver(attempt);
  }
  function toggle(i: number) {
    if (r.format === "single") edit(i);
    else
      edit((old: any) => {
        const l = old || [];
        return l.includes(i) ? l.filter((j: number) => i !== j) : [...l, i];
      });
  }
  return (
    <section className={"round live-round play-"+r.mode+(r.views?" play-campus":"")+(r.views && reveal?" hunt-result":"")} aria-labelledby="round-title">
      <div className="round-clock">
        <span>{r.views && reveal && r.result?.floor ? campusTitle : instant||geo ? <>{instant ? "现场投票" : "校园寻踪"}{(expired||r.state!=="OPEN") && <> · {expired ? phaseName.LOCKED : phaseName[r.state]}</>}</> : expired ? phaseName.LOCKED : phaseName[r.state]}</span>
        {r.state === "OPEN" && !expired && <span role="timer" aria-label={t("剩余时间 {time}", { time })}>{time}</span>}
      </div>
      <h1 id="round-title" translate="no">{r.views ? (reveal ? (getLocale()==="en"?"Round result":"本轮结果") : campusTitle) : r.title}</h1>
      {r.state === "PAUSED" && <p className="round-hint">主持人已暂停作答。恢复后可继续。</p>}
      {(r.state === "LOCKED" || expired) && <p className="round-hint">作答已截止，等候主持人公布结果。</p>}
      {!geo && r.image && <img className="scene-image" src={r.image} alt="本轮题图" />}
      {instant && <div className="choices answer-ballot tap-vote">
        {r.choices.map((c:string,i:number)=>{
          const selected=(canVote && !failure ? v : recorded)===i;
          const share=i===0?percent:100-percent;
          return <button key={i} aria-pressed={selected} disabled={!canVote||waiting||a.busy}
            className={selected?"chosen":""} onClick={()=>a.run(()=>submit(i))}>
            <i aria-hidden="true">{i?"B":"A"}</i>
            <span translate="no">{c}</span>
            {counts && <strong>{total?share+"%":"—"}</strong>}
            {counts && <span aria-hidden="true" className="vote-gauge"><i style={{width:(total?share:0)+"%"}}/></span>}
          </button>
        })}
      </div>}
      {instant && canVote && !submitted && <p className="round-hint">点选即可投票，截止前可改选。</p>}
      {!instant && r.mode==="poll" && r.format==="single" && canVote && <p className="round-hint">选择一项，截止前可以改票。</p>}
      {geo && !reveal && (
        <>
          {r.plans && <FloorPicker floor={floor} plans={r.plans} choose={setFloor}/>}
          {r.views
            ? <CampusMap floor={floor} plan={r.plans[floor]} cutaway={r.views[floor]}
                pin={v?.floor===floor?v:null} readOnly={!canVote} onChange={point=>edit({...point,floor})}/>
            : <MapInput key={floor} level={r.plans && Object.keys(r.plans).length===1 ? levelName(floor):undefined} src={r.plans?.[floor] || r.map} value={!r.plans || v?.floor===floor ? v : null}
                readOnly={!canVote} onChange={(point:any) => edit(r.plans ? {...point,floor} : point)} />}
          {!r.views && v?.floor && v.floor!==floor && <p className="pin-location">{t("标记位置 · {floor}",{floor:levelName(v.floor)})}
            <button type="button" onClick={()=>setFloor(v.floor)}>返回标记</button></p>}
        </>
          )}
      {r.state === "OPEN" && !expired && audienceId && (
        <>
          {r.format === "ranking" && (
            <RankChoices
              choices={r.choices}
              order={v ?? r.choices.map((_: string, i: number) => i)}
              onChange={edit}
            />
          )}
          {r.format === "multiple" && <p id="selection-limit" className="round-hint" role="status">
            {t("已选 {count} 项，最多 {max} 项。", { count: v?.length || 0, max: r.max })}
          </p>}
          {!instant && r.format !== "ranking" && r.choices?.length > 0 && <div className="choices answer-ballot">
            {r.choices.map((c: string, i: number) => {
              const selected = v === i || (Array.isArray(v) && v.includes(i));
              return <button
                  key={i}
                  aria-pressed={selected}
                  className={selected ? "chosen" : ""}
                  disabled={r.format === "multiple" && v?.length >= r.max && !v.includes(i)}
                  aria-describedby={r.format === "multiple" ? "selection-limit" : undefined}
                  onClick={() => toggle(i)}
                >
                  {r.mode==="poll" && <i aria-hidden="true">{String.fromCharCode(65+i)}</i>}
                  <span translate={r.mode === "ai" ? undefined : "no"}>{c}</span>
                </button>;
            })}
          </div>}
          {r.format === "numeric" && (
            <Field
              label="你的估计"
              type="number"
              min={r.min}
              max={r.max}
              value={v ?? ""}
              aria-describedby="numeric-bounds"
              aria-invalid={numericInvalid}
              onChange={(e: any) =>
                edit(e.target.value === "" ? null : Number(e.target.value))
              }
            />
          )}
          {r.format === "numeric" && <p id="numeric-bounds" className={numericInvalid ? "error" : "round-hint"}>
            {t("请输入 {min} 至 {max} 之间的整数。", { min: r.min, max: r.max })}
          </p>}
          {isMessage && (
            <Field
              label="留言（审核后上屏）"
              maxLength={80}
              aria-invalid={messageInvalid}
              aria-describedby={messageInvalid ? "message-limit" : undefined}
              value={v || ""}
              onChange={(e: any) => edit(e.target.value)}
            />
          )}
          {isMessage && messageInvalid && <p id="message-limit" className="error">请缩短留言并移除链接</p>}
          {r.views && v?.floor && v.floor!==floor
            ? <Button className="button ballot-submit return-pin" onClick={()=>setFloor(v.floor)}>
                {getLocale()==="en"?"Return to pin on "+v.floor:"返回 "+v.floor+" 的标记"}
              </Button>
            : r.views && !v
              ? <Button className="button ballot-submit map-instruction" disabled>
                  {getLocale()==="en"?"Drag or pinch to explore. Tap to pin.":"拖动查看，双指缩放，轻点标记"}
                </Button>
              : !instant && <Button className="button ballot-submit" disabled={!valid || a.busy || answered || waiting} onClick={() => a.run(()=>submit())}>
            {waiting ? "等待现场确认" : geo ? (answered ? "标记已提交" : submitted!==undefined ? "更新标记" : "提交标记") : answered ? "已提交" : changed && submitted !== undefined ? "提交当前作答" : "提交"}
          </Button>}
        </>
      )}
      {receipt && !(geo && (answered || waiting || (changed && !closed && status==="已接收"))) && <p className="ballot-receipt" role="status">{instant && answered && recorded != null
        ? (canVote ? "已投票，点选另一项即可改票。" : "已投票") : receipt}</p>}
      {counts && <p className="vote-total">{t(total===1?"共 1 人投票":"共 {n} 人投票",{n:total})}</p>}
      {failure && <p className="error" role="alert">{failure}</p>}
      <Feedback a={a} />
      {personalScore &&
        ["geo", "ai"].includes(r.mode) &&
        ["REVEALED", "FINISHED"].includes(r.state) && (
          <p className="score-slip">
            你的本轮成绩 <strong>{personalScore.score} 分</strong>
            {r.mode === "geo" && (
              personalScore.distance == null ? <small>{getLocale()==="en"?"Different building":"楼栋不同"}</small> :
              missedLevel ? <small className="floor-credit">{getLocale()==="en"
                ? "You chose "+levelName(recorded.floor)+" · "+percentCredit+"% of your distance score"
                : "你选了 "+levelName(recorded.floor)+"，获得距离分的 "+percentCredit+"%"}</small>
              : <small>{t("距正确地点 {n} 米",{n: r.views ? Math.round(personalScore.distance*10)/10 : Math.round(personalScore.distance)})}</small>
            )}
          </p>
        )}
      {geo && reveal && !r.views && <RoundResult round={r} myPin={recorded}/>}
      {r.views && reveal && r.result?.floor && <>
        <CampusMap key="answer" readOnly floor={r.result.floor} plan={r.plans[r.result.floor]} cutaway={r.views[r.result.floor]}
          answer={r.result} pin={recorded?.floor===r.result.floor?recorded:null}/>
        {recorded?.floor===r.result.floor && <div className="pin-key"><span>我的标记</span><span>正确位置</span></div>}
      </>}
      {r.views && <ModelCredit/>}
      {(closed || r.state==="PAUSED") && recorded?.floor && (!reveal || (recorded.floor!==r.result?.floor && personalScore?.distance==null)) && <p>{t("你的选择 · {floor}",{floor:levelName(recorded.floor)})}</p>}
      {!instant && (closed || r.state === "PAUSED") && recorded != null && r.mode !== "geo" && (
        <div className="recorded-answer">
          <strong>现场记录的作答</strong>
          <span translate="no">{(Array.isArray(recorded) ? recorded : [recorded])
            .map(item => r.mode === "ai" ? t(r.choices[item]) : r.choices?.[item] ?? item)
            .join(r.format === "ranking" ? " → " : " · ")}</span>
        </div>
      )}
    </section>
  );
}
export function Live({ cfg }: any) {
  const venue =
    cfg?.venue ||
    (location.hostname === "ssbs.app" ? "https://venue.ssbs.app" : "");
  if (venue && venue !== location.origin && !cfg?.edge && !cfg?.local)
    return <VenueEntrance venue={venue} />;
  return <VenueParticipation />;
}

function VenueEntrance({ venue }: { venue: string }) {
  const action = useAction();
  const snapshot = useLive();
  const round = snapshot.state?.round;
  const resume = useRef(false);
  const enter = () => action.run(async () => {
    try {
      const pass = await api("/api/v1/event-pass", {});
      location.assign(pass.venue + "/live#pass=" + encodeURIComponent(pass.pass));
    } catch (error: any) {
      if (error.status !== 401) throw error;
      location.assign("/login?next=" + encodeURIComponent("/live?entry=student"));
    }
  });
  useEffect(() => {
    if (!resume.current && new URLSearchParams(location.search).get("entry") === "student") {
      resume.current = true;
      history.replaceState(null, "", location.pathname);
      void enter();
    }
  }, []);
  return <LiveLobby venue={venue} title={round?.title} disconnected={snapshot.checked && !snapshot.connected}
    accountAction={<button disabled={action.busy} onClick={enter}>用账号接收中奖提醒</button>}
    feedback={<Feedback a={action} />} />;
}

export function VenueParticipation() {
  const { state, connected, checked, clockOffset } = useLive(),
    a = useAction(),
    [joined, set] = useState(false),
    [audienceId, identify] = useState(() => tabValue("nyp-audience-id")),
    personal = useData(joined ? "/live/v1/me" : "", 7000);
  const pass = useRef(new URLSearchParams(location.hash.slice(1)).get("pass"));
  const transient = useRef(true);
  const joining = useRef<AbortController | null>(null);
  const join = () => a.run(async () => {
    const controller = new AbortController();
    joining.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 7000);
    try {
      const identity = await api("/live/v1/join", pass.current ? { pass: pass.current } : {}, "POST", undefined, controller.signal);
      pass.current = null;
      try { sessionStorage.setItem("nyp-audience-id", identity.audienceId); } catch { /* memory only */ }
      identify(identity.audienceId);
      set(true);
    } catch (error: any) {
      if (error.status && error.status < 500 && error.status !== 429) {
        transient.current = false;
        throw error;
      }
      throw Error("与现场的连接中断，正在重试。");
    } finally { clearTimeout(timeout); joining.current = null; }
  });
  useEffect(() => {
    if (joined || !connected) return;
    if (pass.current) history.replaceState(null, "", location.pathname + location.search);
    const retry = () => { if (transient.current) void join(); };
    retry();
    window.addEventListener("online", retry);
    const timer = window.setInterval(retry, 5000);
    const cancel = () => joining.current?.abort();
    window.addEventListener("pagehide", cancel);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", retry);
      window.removeEventListener("pagehide", cancel);
      cancel();
    };
  }, [joined, connected]);
  const roundId = state?.round?.id;
  useEffect(() => {
    if (!connected) return;
    try {
      for (const key of Object.keys(sessionStorage))
        if (key.startsWith("attempt:") && key !== "attempt:" + roundId) sessionStorage.removeItem(key);
    } catch { /* Storage can be unavailable. */ }
  }, [connected, roundId]);
  const simple=state?.round && (quickPoll(state.round)||state.round.mode==="geo");
  return (
    <>
      {state?.round ? !simple && <header className="round-mast">
        <strong>{modeName[state.round.mode]}</strong>
        <span className="status"><i className={connected ? "on" : ""} />{connected ? "现场已连接" : "正在连接现场"}</span>
      </header> : <RoomHead room="live" title={checked && !connected ? "尚未连接现场" : "等候节目开始"}>
        <p className="house-cue" role="status">{checked && !connected
          ? "请连接到可访问现场的网络。连通后，此页面会自动更新。"
          : connected ? "已连接。节目开始时，题目将自动出现。" : "正在连接现场"}</p>
      </RoomHead>}
      {!connected && state && <p className="offline-note" role="status">当前显示上次收到的节目。答案须在截止前由现场确认。</p>}
      {!joined && !a.error && !audienceId && connected && <p role="status">正在加入观众席…</p>}
      {!joined && a.error && <button onClick={() => { pass.current = null; transient.current = true; void join(); }} disabled={a.busy}>以观众身份重试</button>}
      <Feedback a={a} />
      {state?.round && <div className={"audience-ballot-layout"+(simple?" direct-ballot":"")}>
        <div><Play key={state.round.id} r={state.round} joined={joined} audienceId={audienceId} clockOffset={clockOffset} /></div>
        {!simple && <RoundResult round={state.round} />}
      </div>}
      {personal.data?.messages?.length > 0 && (
        <section>
          <h2>我的弹幕</h2>
          {personal.data.messages.map((m: any) => (
            <p key={m.id}>
              <span translate="no">{m.value}</span> ·{" "}
              {
                (
                  {
                    PENDING: "待审核",
                    APPROVED: "已通过",
                    REJECTED: "未通过",
                    CLEARED: "已结束",
                  } as any
                )[m.status]
              }
            </p>
          ))}
        </section>
      )}
    </>
  );
}

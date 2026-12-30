import { DrawScreen } from "../admin/DrawScreen";
import { FestivalHeader } from "../../packages/ui/FestivalHeader";
import { t } from "../../packages/i18n/locale";
import { LanguageSwitch } from "../../packages/i18n/LanguageSwitch";
import { useEffect, useRef, useState } from "react";
import {
  api,
  Button,
  Feedback,
  Field,
  requestId,
  date,
  useAction,
  useData,
} from "../../packages/ui/forms";
import { Media } from "../../packages/ui/Media";
import { useLive, modeName } from "../web/Live";
import { Brand, EmptyLine, Flag, Icon, Panel, Rows } from "../admin/Desk";
import { Scene, roundStates, scenes } from "./Scene";
import { ActivityHost } from "./ActivityHost";
import { Editor } from "./Editor";
import { useProjectorMedia } from "./projector-media";
import { BeaconField, readBeacon } from "../admin/BeaconField";
import "../admin/staff.css";
import "./control.css";

export function Projection() {
  const { state, connected } = useLive();
  const publicMirror = location.hostname.startsWith("stage.");
  const capability = useData(publicMirror ? "" : "/live/v1/telemetry", 30000);
  const canReport = !publicMirror && capability.data?.enabled === true;
  useProjectionTelemetry(state, connected, canReport);
  useProjectorMedia(canReport);
  return <><Scene report={canReport} state={connected ? state : { scene: "slate" }} /><div className="projection-language"><LanguageSwitch /></div></>;
}
function useProjectionTelemetry(state: any, connected: boolean, canReport: boolean) {
  const offset = useRef<number | null>(null),
    delay = useRef<number | null>(null),
    sequence = useRef<number | null>(null);
  useEffect(() => {
    if (!connected || !state || sequence.current === state.seq) return;
    const received = Date.now();
    if (
      sequence.current !== null &&
      offset.current !== null &&
      state.serverTime
    ) {
      const ms = received + offset.current - state.serverTime;
      delay.current = ms >= 0 && ms < 60000 ? Math.round(ms) : null;
    }
    sequence.current = state.seq;
  }, [state, connected]);
  useEffect(() => {
    if (!canReport) return;
    let frame = 0,
      disposed = false,
      running = false;
    async function sample() {
      if (disposed || running || document.visibilityState !== "visible") return;
      running = true;
      try {
        const start = Date.now(),
          probe = await api("/live/v1/state"),
          end = Date.now();
        if (!disposed && probe.serverTime && end - start < 500)
          offset.current = probe.serverTime - (start + end) / 2;
        if (disposed) return;
        let count = 0;
        const first = performance.now();
        function measure(now: number) {
          if (disposed || document.visibilityState !== "visible") {
            running = false;
            return;
          }
          if (now - first < 1100) {
            count++;
            frame = requestAnimationFrame(measure);
            return;
          }
          const fps = Math.min(360, Math.round((count * 1000) / (now - first)));
          api("/live/v1/telemetry", {
            fps,
            cueDelayMs: delay.current ?? undefined,
          }).catch(() => {});
          delay.current = null;
          running = false;
        }
        frame = requestAnimationFrame(measure);
      } catch {
        running = false;
      }
    }
    sample();
    const timer = setInterval(sample, 20000);
    return () => {
      disposed = true;
      clearInterval(timer);
      cancelAnimationFrame(frame);
    };
  }, [canReport]);
}
function Diagnostics({ data }: { data: any }) {
  const t = data.telemetry;
  if (!t) return null;
  const measured = (v: any, unit: string) =>
    v == null ? "等待采样" : v + " " + unit;
  return (
    <details className="desk-disclosure">
      <summary>现场节点与投影诊断</summary>
      <Rows
        items={[
          ["已接入画面流", t.connectedStreams],
          ["重新接入次数", t.reconnects],
          ["提交成功 / 请求", t.accepted + " / " + t.submissions],
          ["提交响应 P95", measured(t.ackP95, "ms")],
          ["投影刷新率", measured(t.stageFps, "fps")],
          ["画面传输 P95", measured(t.stageDelayP95, "ms")],
          [
            "投影最近采样",
            t.lastStageReport ? date(t.lastStageReport) : "等待投影",
          ],
          ["中央日志同步序号", t.upstream?.cursor ?? "—"],
          ["待缓存奖项图片", t.upstream?.missingImages ?? "—"],
          [
            "最近上行确认",
            t.upstream?.lastAck ? date(t.upstream.lastAck) : "尚无确认",
          ],
        ]}
      />
    </details>
  );
}
const sections = [
  ["activities", "stage", "现场互动"],
  ["monitor", "stage", "播出监看"],
  ["rundown", "audit", "节目单"],
  ["moderation", "people", "弹幕审核"],
  ["awards", "slots", "现场开奖"],
  ["media", "assets", "现场素材"],
];
type Cue = (action: string, body?: Record<string, unknown>) => void;
function Monitors({ data, cue, busy }: { data: any; cue: Cue; busy: boolean }) {
  const [draftScene, setDraftScene] = useState<string | null>(null),
    [time, schedule] = useState<string | null>(null);
  const selected = draftScene ?? data.preview;
  const savedTime = data.previewCountdownAt
    ? new Date(data.previewCountdownAt - new Date(data.previewCountdownAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    : "";
  const inputTime = time ?? savedTime;
  const deadline = time === null ? data.previewCountdownAt : Date.parse(time);
  const dirty = selected !== data.preview || (selected === "countdown" && deadline !== data.previewCountdownAt);
  const canPrepare = dirty && (selected !== "countdown" || Number.isFinite(deadline) && deadline > Date.now());
  const canTake = !busy && !dirty && (data.scene !== data.preview ||
    (data.preview === "countdown" && data.countdownAt !== data.previewCountdownAt));
  useEffect(() => {
    if (!dirty) { setDraftScene(null); schedule(null); }
  }, [dirty]);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.altKey || event.metaKey || event.ctrlKey ||
          (event.target instanceof Element && event.target.closest("input, textarea, select, button, a, summary, [contenteditable=true], dialog"))) return;
      if (event.shiftKey && event.key === "Enter" && canTake) {
        event.preventDefault();
        cue("take");
      } else if (event.key === "Escape" && !busy) {
        event.preventDefault();
        cue("slate");
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [busy, canTake, cue]);
  return (
    <div className="monitor-pair">
      {[false, true].map((preview) => (
        <section
          className={"control-monitor " + (preview ? "preview" : "programme")}
          key={String(preview)}
        >
          <header>
            <div>
              <i />
              <h2>{preview ? "预览" : "当前播出"}</h2>
            </div>
            <strong className="monitor-scene">{scenes[preview ? data.preview : data.scene]}</strong>
          </header>
          <Scene
            mini
            state={
              preview
                ? {
                    ...data,
                    scene: data.preview,
                    countdownAt: data.previewCountdownAt,
                  }
                : data
            }
          />
          {((preview ? data.preview : data.scene) === "round" && data.round?.title ||
            (preview ? data.preview : data.scene) === "award" && data.award?.title) &&
            <p className="signal-title" translate="no">
              {(preview ? data.preview : data.scene) === "round" ? data.round.title : data.award.title}
            </p>}
          <div className="monitor-controls">
            {preview ? (
              <>
                <label>
                  <span className="sr-only">预览场景</span>
                  <select
                    value={selected}
                    onChange={(e) => setDraftScene(e.target.value)}
                  >
                    {Object.entries(scenes).map(([k, n]) => (
                      <option value={k} key={k}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                {selected === "countdown" && (
                  <Field
                    type="datetime-local"
                    label="倒计时目标（本机时间）"
                    value={inputTime}
                    onChange={(e) => schedule(e.target.value)}
                  />
                )}
                <button
                  disabled={busy || !canPrepare}
                  onClick={() =>
                    cue("preview", {
                      scene: selected,
                      ...(selected === "countdown"
                        ? { countdownAt: deadline }
                        : {}),
                    })
                  }
                >
                  准备预览
                </button>
                <Button
                  title="Shift + Enter"
                  disabled={!canTake}
                  onClick={() => cue("take")}
                >
                  播出预览 <Icon name="arrow" />
                </Button>
                {dirty && <small className="preview-hint" role="status">
                  {selected === "countdown" && !canPrepare ? "请选择未来的倒计时时间。" : "先准备预览，确认画面后再播出。"}
                </small>}
              </>
            ) : (
              <>
                <button
                  disabled={busy}
                  title="Esc"
                  onClick={() => cue("slate")}
                >
                  应急提示
                </button>
                <button disabled={busy} onClick={() => cue("blank")}>
                  紧急黑屏
                </button>
                {data.scene === "award" && data.award && (
                  <button disabled={busy} onClick={() => cue("replay")}>
                    重播中奖画面
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
const transitions: Record<string, [string, string][]> = {
  OPEN: [
    ["pause", "暂停计时"],
    ["lock", "截止作答"],
  ],
  PAUSED: [
    ["resume", "恢复计时"],
    ["lock", "截止作答"],
  ],
  LOCKED: [["reveal", "揭晓结果"]],
  REVEALED: [["finish", "结束节目"]],
};
function Rundown({
  data,
  cue,
  busy,
  compact = false,
  edit,
}: {
  data: any;
  cue: Cue;
  busy: boolean;
  compact?: boolean;
  edit?: (r: any) => void;
}) {
  const current = data.round,
    ready = (data.rounds || [])
      .filter((x: any) => x.state === "READY")
      .sort(
        (a: any, b: any) =>
          (a.config.scheduledAt || Infinity) -
          (b.config.scheduledAt || Infinity),
      ),
    chosen = compact ? ready.slice(0, 1) : ready;
  return (
    <Panel
      title={compact ? "当前与待播节目" : "节目次序"}
      action={<span>{ready.length} 项待播</span>}
    >
      {current && (
        <div className="current-cue">
          <Icon name="stage" />
          <div>
            <Flag active>{roundStates[current.state]}</Flag>
            <h3 translate="no">{current.title}</h3>
            <small>{modeName[current.mode]}</small>
          </div>
          <div className="desk-toolbar">
            {(transitions[current.state] || []).map(([k, n]) => (
              <button
                key={k}
                disabled={busy}
                onClick={() => {
                  if (k !== "lock" || confirm(t("确认截止本轮作答？"))) cue(k);
                }}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      )}
      {chosen.map((x: any, i: number) => (
        <div className="queued-cue" key={x.id}>
          <i>{String(i + 1).padStart(2, "0")}</i>
          <div>
            <strong translate="no">{x.config.title}</strong>
            <small>
              {modeName[x.config.mode]} · {x.config.duration} 秒
              {x.config.scheduledAt ? " · " + date(x.config.scheduledAt) : ""}
            </small>
          </div>
          {edit && (
            <button className="table-action" onClick={() => edit(x)}>
              编辑
            </button>
          )}
          <button
            disabled={
              busy ||
              (current && !["READY", "FINISHED"].includes(current.state))
            }
            onClick={() => cue("open", { id: x.id })}
          >
            开始播出
          </button>
        </div>
      ))}
      {!current && !ready.length && (
        <EmptyLine>暂无节目。前往节目单编排第一项。</EmptyLine>
      )}
      {!compact &&
        data.rounds
          .filter((x: any) => x.state === "FINISHED" && x.id !== current?.id)
          .map((x: any) => (
            <div key={x.id} className="queued-cue done">
              <Icon name="audit" />
              <div>
                <strong translate="no">{x.config.title}</strong>
                <small>已结束 · {modeName[x.config.mode]}</small>
              </div>
            </div>
          ))}
    </Panel>
  );
}
function Moderation({
  data,
  cue,
  busy,
}: {
  data: any;
  cue: Cue;
  busy: boolean;
}) {
  const [seconds, change] = useState(data.moderation?.cooldownSeconds || 15),
    [capacity, setCapacity] = useState(data.moderation?.capacity || 300);
  return (
    <div className="desk-columns">
      <Panel
        title="待审留言"
        action={<span>{data.queue.length} 条待处理</span>}
      >
        {data.queue.length ? (
          data.queue.map((m: any) => (
            <article className="mod-item" key={m.id}>
              <div>
                <p translate="no">{m.value}</p>
                {m.flag && (
                  <small className="review-flag">需复核 · {m.flag}</small>
                )}
              </div>
              <div className="desk-toolbar">
                {[
                  ["approve", "通过"],
                  ["reject", "拒绝"],
                  ["block", "屏蔽发送者"],
                  ["report", "标记举报"],
                ].map(([k, n]) => (
                  <button
                    key={k}
                    disabled={busy}
                    onClick={() => {
                      if (k !== "block" || confirm(t("屏蔽此发送者的后续留言？")))
                        cue(k, { id: m.id });
                    }}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </article>
          ))
        ) : (
          <EmptyLine>待审队列为空。新的留言到达后会自动出现。</EmptyLine>
        )}
        <div className="desk-toolbar">
          <button
            disabled={busy}
            onClick={() => cue("set-muted", { muted: !data.moderation?.muted })}
          >
            {data.moderation?.muted ? "恢复上屏" : "暂停弹幕上屏"}
          </button>
          <button
            disabled={busy || !data.messages.length}
            onClick={() => {
              if (confirm(t("清空已上屏弹幕？"))) cue("clear");
            }}
          >
            清空屏幕弹幕
          </button>
        </div>
      </Panel>
      <div className="mod-settings">
        <Panel title="现场屏幕">
          <Scene mini state={data} />
        </Panel>
        <Panel title="留言限速">
          <form
            className="desk-form"
            onSubmit={(e) => {
              e.preventDefault();
              cue("set-cooldown", { seconds });
            }}
          >
            <Field
              label="同一发送者两次留言间隔（秒）"
              type="number"
              min={1}
              max={120}
              value={seconds}
              onChange={(e) => change(e.target.valueAsNumber)}
              required
            />
            <Button
              disabled={busy || seconds === data.moderation?.cooldownSeconds}
            >
              保存限速
            </Button>
          </form>
        </Panel>
        <Panel title="单轮留言上限">
          <form
            className="desk-form"
            onSubmit={(e) => {
              e.preventDefault();
              cue("set-capacity", { capacity });
            }}
          >
            <Field
              label="单轮最多接收留言"
              type="number"
              min={1}
              max={10000}
              value={capacity}
              onChange={(e) => setCapacity(e.target.valueAsNumber)}
              required
            />
            <Button disabled={busy || capacity === data.moderation?.capacity}>
              保存上限
            </Button>
          </form>
        </Panel>
        <Panel title="最近审核记录">
          {data.moderation?.history?.length ? (
            <ul className="moderation-log">
              {data.moderation.history.map((m: any) => (
                <li key={m.id}>
                  <div>
                    <span translate="no">{m.value}</span>
                    {m.displayedAt && (
                      <small>已上屏 · {date(m.displayedAt)}</small>
                    )}
                    {m.status === "APPROVED" && (
                      <button
                        className="table-action"
                        disabled={busy}
                        onClick={() => cue("report", { id: m.id })}
                      >
                        标记并下屏
                      </button>
                    )}
                  </div>
                  <small>
                    {(
                      {
                        APPROVED: "通过",
                        REJECTED: "拒绝",
                        BLOCKED: "屏蔽",
                        REPORTED: "已举报",
                        CLEARED: "已清屏",
                      } as Record<string, string>
                    )[m.status] || m.status}
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyLine>尚无审核记录。</EmptyLine>
          )}
        </Panel>
      </div>
    </div>
  );
}
function Awards({
  data,
  cue,
  busy,
  after,
}: {
  data: any;
  cue: Cue;
  busy: boolean;
  after: () => void;
}) {
  const [seconds, set] = useState(120),
    a = useAction(),
    next = data.awards.find((s: any) => !s.revealed);
  return (
    <div className="desk-columns">
      <Panel title="现场揭晓顺序">
        {data.awards.length ? (
          data.awards.map((x: any, i: number) => (
            <div className="queued-cue" key={x.id}>
              <i>{String(i + 1).padStart(2, "0")}</i>
              <div>
                <strong translate="no">{x.title}</strong>
                <small>
                  {x.revealed
                    ? "已揭晓"
                    : next.id === x.id
                      ? "下一奖项"
                      : "等待揭晓"}
                </small>
              </div>
              {x.id === next?.id ? (
                <button
                  disabled={
                    busy ||
                    !Number.isInteger(seconds) ||
                    seconds < 0 ||
                    seconds > 600
                  }
                  onClick={() => {
                    if (confirm(t("确认揭晓{title}？", { title: x.title })))
                      cue("award", { id: x.id, callSeconds: seconds });
                  }}
                >
                  揭晓奖项
                </button>
              ) : (
                x.revealed &&
                data.award?.id === x.id &&
                data.award?.callUntil > Date.now() && (
                  <button
                    disabled={busy}
                    onClick={() => cue("end-call", { id: x.id })}
                  >
                    结束邀请
                  </button>
                )
              )}
            </div>
          ))
        ) : (
          <EmptyLine>{data.drawReady?.phase === "FROZEN" ? "导入已承诺的签名信标后，本地揭晓顺序将显示在此处。" : data.drawReady?.phase === "DRAWN" ? "此演出包没有现场揭晓奖项。" : "等待导入签名演出包。"}</EmptyLine>
        )}
        {next && (
          <Field
            type="number"
            min={0}
            max={600}
            label="上台邀请时长（秒，0 表示不邀请）"
            value={seconds}
            onChange={(e) => set(e.target.valueAsNumber)}
          />
        )}
      </Panel>
      <Panel title="签名演出包">
        {data.drawReady?.phase === "FROZEN" && <form className="desk-form local-beacon"
          onSubmit={event => {
            event.preventDefault();
            const file = new FormData(event.currentTarget).get("beacon");
            a.run(async () => {
              const beacon = await readBeacon(file, data.drawReady.round);
              if (!beacon) throw Error("请选择有效的 Quicknet JSON 文件。");
              if (!confirm(t("验证第 {round} 轮信标并在现场分配奖项？", {round: data.drawReady.round}))) return;
              await api("/live/v1/admin/beacon", {beacon}, "POST", requestId());
              after(); a.setNote("信标签名已验证，现场奖项已准备好。");
            });
          }}>
          <h3>等待已承诺的签名信标</h3>
          <BeaconField round={data.drawReady.round} />
          <Button disabled={busy || a.busy}>验证信标并准备揭晓</Button>
        </form>}
        <p className="desk-note">
          {data.pack
            ? "当前承诺摘要"
            : "从中央服务导出的演出包可在现场离线揭晓。"}
        </p>
        {data.pack && <code className="pack-hash">{data.pack}</code>}
        <form
          className="desk-form"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget).get("file") as File;
            a.run(async () => {
              if (f.size > 8000000) throw Error("文件超过 8 MB。");
              const pack = JSON.parse(await f.text());
              await api("/live/v1/admin/show-pack", pack);
              after();
              a.setNote("演出包已验证并载入。");
            });
          }}
        >
          <Field
            name="file"
            type="file"
            label="选择演出包"
            accept="application/json,.json"
            required
          />
          <Button disabled={busy || a.busy}>验证并导入</Button>
        </form>
        <Feedback a={a} />
      </Panel>
    </div>
  );
}
type ScreenReport = {screen: string; at: number; status: string; cached: number; failed: {digest: string; name: string | null}[]};
const cacheStatus: Record<string, string> = {
  checking: "正在核验文件", ready: "已核验", incomplete: "部分素材未缓存", unavailable: "缓存不可用",
  changed: "素材清单已更新", stale: "投影未报告",
};
function ProjectorReadiness({ cache }: { cache?: {expected: number; screens: ScreenReport[]} }) {
  const screens = cache?.screens || [];
  return <div className="projector-readiness">
    <h3>投影机素材缓存</h3>
    {screens.length ? <ul>{screens.map(screen => <li key={screen.screen}>
      <span>{t("投影机 {id}", {id: screen.screen.slice(0,8)})}</span>{" · "}
      <strong>{cacheStatus[screen.status]}</strong>{" · "}
      <span>{t("已缓存 {cached} / {total}", {cached: screen.cached, total: cache?.expected || 0})}</span>{" · "}
      <span>{date(screen.at)}</span>
      {!!screen.failed.length && <p>{t("失败素材：{files}", {files: screen.failed.map(file => file.name || file.digest.slice(0,12)).join(", ")})}</p>}
    </li>)}</ul> : <p>等待现场投影机打开投影页面并核验缓存。</p>}
    <p className="desk-note">请分别在主投影机和备用机打开现场投影页面。缓存失败会自动重试，超过 75 秒未收到报告会标记为断联。</p>
  </div>;
}
function LocalReadiness({ data, openAwards }: { data: any; openAwards: () => void }) {
  const relay = data.telemetry?.upstream;
  const readiness = data.drawReady;
  const cache = data.telemetry?.projectionCache;
  const screenReady = Boolean(cache?.screens.length && cache.screens.every((screen: ScreenReport) => screen.status === "ready"));
  const state = readiness?.phase || (data.pack ? "DRAWN" : "EMPTY");
  const drawState = state === "DRAWN" ? readiness?.signedAssignment ? "已载入签名分配包" : "已在本地验证，可应急揭晓"
    : state === "FROZEN" ? "等待已承诺的签名信标" : "尚未载入演出包";
  const pending = relay?.pendingEvents;
  const receipt = !relay?.configured ? "未配置中央同步" : relay.failures > 0 ? "等待重新连接中央服务"
    : !relay.lastAck ? "等待中央确认" : "最近同步已确认";
  return <details className="desk-disclosure venue-readiness">
    <summary><span>断网导播准备</span><span className="readiness-marker">{readiness?.doorsReady && screenReady ? "开场检查已通过" : "开场检查待完成"}</span></summary>
    <Rows items={[
      ["本机授权到期", date(data.sessionExpires)],
      ["中央日志", receipt],
      ["待同步事件", pending ?? "—"],
      ["本地开奖", drawState],
      ["离线核验器", readiness?.verifierMatches ? "已核对文件摘要" : readiness?.verifierSha256 ? "核验器文件缺失或版本不符" : "等待核对文件"],
      ["待缓存奖项图片", readiness?.missingImages ?? relay?.missingImages ?? "—"],
    ]} />
    <p className="desk-note">互联网中断时，保持导播机和投影连接现场节点。请在同一浏览器重新打开此页。现场操作会保存在本机，网络恢复后同步。</p>
    <ProjectorReadiness cache={cache} />
    {state === "DRAWN" && !readiness?.signedAssignment && <p className="desk-note">恢复中央连接后，载入完整签名分配包并复核开场检查。</p>}
    <button type="button" onClick={openAwards}>检查现场开奖</button>
  </details>;
}

function AudienceAccess({ state, busy, cue }: { state: any; busy: boolean; cue: Cue }) {
  const { audienceLocked, eventActive } = state;
  if (typeof audienceLocked !== "boolean" || typeof eventActive !== "boolean") return null;
  const status = eventActive ? "整场锁定" : audienceLocked ? "本轮锁定" : "自由浏览";
  const change = (start: boolean) => {
    const message = start
      ? "开始现场活动？学生将停留在现场互动页，直到导播结束整场活动。"
      : "结束现场活动？当前轮次也将结束，学生将恢复自由浏览。";
    if (confirm(t(message))) cue(start ? "start_event" : "end_event");
  };
  return (
    <section className="audience-access" aria-label="观众导航">
      <div>
        <h2>观众导航</h2>
        <p role="status"><Flag active={audienceLocked}>{status}</Flag>
          <span>{eventActive ? "切换轮次时，学生仍停留在现场页。" : audienceLocked
            ? "学生将在本轮结束后恢复自由浏览。" : "开始现场活动可将学生带入互动页。"}</span>
        </p>
      </div>
      <div className="desk-toolbar">
        {!eventActive && <button type="button" disabled={busy} onClick={() => change(true)}>开始现场活动</button>}
        {audienceLocked && <button type="button" disabled={busy} onClick={() => change(false)}>结束现场活动</button>}
      </div>
    </section>
  );
}

function currentDesk() {
  const id = location.hash.slice(1);
  return id==="show-access" ? "monitor" : sections.some(([key]) => key === id) ? id : "activities";
}

export function Control() {
  const r = useData("/live/v1/admin/state", 2000),
    cfg = useData("/api/v1/config"),
    a = useAction(),
    [tab, setTab] = useState(currentDesk),
    [editing, edit] = useState<any>(null),
    [prepareHunt,configure] = useState(false),
    [huntReady,setHuntReady] = useState("");
  const select = (id: string) => {
    if (id !== tab || location.hash !== "#" + id) {
      history.pushState(null, "", "#" + id);
      setTab(id);
    }
  };
  useEffect(() => {
    const restore = () => {
      if (location.hash !== "#show-access") setTab(currentDesk());
    };
    window.addEventListener("hashchange", restore);
    return () => window.removeEventListener("hashchange", restore);
  }, []);
  useEffect(() => {
    const pass = new URLSearchParams(location.hash.slice(1)).get("pass");
    if (pass) {
      history.replaceState(null, "", location.pathname + location.search);
      a.run(async () => {
        await api("/live/v1/admin/session", { pass });
        r.refresh();
      });
    }
  }, []);
  const data = (r.status === 401 || r.status === 403) ? null : r.data,
    mod = data?.role === "moderator",
    page = mod ? "moderation" : tab,
    busy = a.busy || !!r.error,
    cue: Cue = (action, body = {}) => {
      if (busy) return;
      a.run(async () => {
        await api(
          "/live/v1/admin/cue",
          { action, ...body },
          "POST",
          requestId(),
        );
        r.refresh();
      });
    };
  if(data && !mod && new URLSearchParams(location.search).get("projector")==="1")return <DrawScreen venue/>;
  if(data && page==="activities"){
    if(prepareHunt)return <main className="director"><div className="host-map-setup">
      <button onClick={()=>configure(false)}>返回现场互动</button>
      <h1>校园寻踪</h1>
      <Editor active initialHunt campus={data.rounds.findLast((x:any)=>x.config.mode==="geo"&&x.config.plans)?.config}
        after={id=>{setHuntReady(id||"");r.refresh();configure(false)}}/>
    </div></main>;
    return <ActivityHost data={data} connected={!r.error} refresh={r.refresh} initialHunt={huntReady}
      prepareMap={()=>configure(true)} more={()=>select("monitor")}/>;
  }
  return (
    <main className="director">
      <FestivalHeader home={(cfg.data?.admin || "") + "/admin#stage"} tools={<LanguageSwitch />}>
        <strong className="fh-section">{mod ? "弹幕审核台" : "现场导播台"}</strong>
      </FestivalHeader>
      <div className="control-actions">
        <span className="node-state">
          <Flag active={!!data && !r.error}>
            {!data ? "等待连接" : r.error ? "连接中断" : "现场节点在线"}
          </Flag>
        </span>
        <a
          className="mast-link"
          href={(cfg.data?.admin || "") + "/admin#stage"}
        >
          返回工作台
        </a>
        <div className="operator-extras">
          {data && <a className="mast-link operator-tools" href="#show-access" aria-label="导播设置" title="导播设置">
            <Icon name="settings" /><span>导播设置</span>
          </a>}
        </div>
        <a className="mast-link" href="/stage" target="_blank" rel="noreferrer">
          打开投影 ↗
        </a>
      </div>
      <div className="director-work">
        <Feedback a={a} />
        {!data ? (
          <Panel title="现场通行证">
            <p>{r.error || "正在连接现场节点…"}</p>
            {r.status === 401 || r.status === 403 ? <p className="desk-note">本浏览器需要有效的导播授权。已授权的浏览器可以直接打开此页。新授权需要连接中央工作台。</p>
              : r.error && <p className="desk-note">连接活动 Wi-Fi 或本机现场节点，页面将自动重试。</p>}
            <a
              className="desk-link"
              href={(cfg.data?.admin || "") + "/admin#stage"}
            >
              前往工作台领取通行证
            </a>
          </Panel>
        ) : (
          <>
            {r.error && <p role="alert">连接中断，正在自动重试。{r.error}</p>}
            {!mod && <label className="mobile-desk-switch">
              <span>导播工作区</span>
              <select value={page} onChange={e => select(e.target.value)}>
                {sections.map(([id, , name]) => <option key={id} value={id}>
                  {t(name)}{id === "moderation" && data.queue.length > 0 ? " (" + data.queue.length + ")" : ""}
                </option>)}
              </select>
            </label>}
            <nav aria-label="导播功能" className="director-tabs">
              {sections
                .filter(([id]) => !mod || id === "moderation")
                .map(([id, icon, n]) => (
                  <button
                    key={id}
                    onClick={() => select(id)}
                    aria-current={page === id ? "page" : undefined}
                  >
                    <Icon name={icon} />
                    {n}
                    {id === "moderation" && data.queue.length > 0 && (
                      <small>{data.queue.length}</small>
                    )}
                  </button>
                ))}
            </nav>
            <div className="desk-content">
              {page === "monitor" ? (
                <>
                  <Monitors data={data} busy={busy} cue={cue} />
                  <Rundown compact data={data} busy={busy} cue={cue} />
                  <Diagnostics data={data} />
                </>
              ) : page === "moderation" ? (
                <Moderation data={data} busy={busy} cue={cue} />
              ) : page === "awards" ? (
                <Awards data={data} busy={busy} cue={cue} after={r.refresh} />
              ) : page === "media" ? (
                <Panel title="预载现场素材">
                  <Media path="/live/v1/admin/assets" />
                </Panel>
              ) : null}
              {!mod && (
                <div hidden={page !== "rundown"}><div className="desk-columns">
                  <Rundown data={data} busy={busy} cue={cue} edit={round => {
                    edit(round);
                    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.director [name="title"]')?.focus());
                  }} />
                  <Panel
                    title={editing ? "编辑待播节目" : "编排新节目"}
                    action={
                      editing ? (
                        <button onClick={() => edit(null)}>改为新建</button>
                      ) : undefined
                    }
                  >
                    <Editor
                      key={editing?.id || "new"}
                      active={page === "rundown"}
                      round={editing}
                      after={r.refresh}
                    />
                  </Panel>
                </div></div>
              )}
              <section id="show-access" aria-label="导播设置" className="desk-stack">
                {!mod && <><AudienceAccess state={data} busy={busy} cue={cue} />
                <LocalReadiness data={data} openAwards={() => {
                  select("awards");
                  requestAnimationFrame(() => document.querySelector(".director-work")?.scrollIntoView({block:"start"}));
                }} /></>}
                <div className="desk-toolbar"><button type="button" disabled={busy} onClick={() => {
          if (confirm(t("退出本机导播授权？再次授权需要连接中央工作台。"))) a.run(async () => {
            await api("/live/v1/admin/logout", {});
            r.refresh();
          });
        }}>退出本机</button></div>
              </section>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

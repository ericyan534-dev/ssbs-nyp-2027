import { useSyncExternalStore } from "react";

type Snapshot = { state: any; connected: boolean; checked: boolean; locked: boolean; clockOffset: number };
const idle: Snapshot = { state: null, connected: false, checked: false, locked: false, clockOffset: 0 };
const storageKey = "nyp-last-public-round";
const stageTab = location.hostname.startsWith("stage.") || ["/stage","/activities"].includes(location.pathname);
const audienceTab = !stageTab && !location.hostname.startsWith("admin.") &&
  !["/control","/admin"].includes(location.pathname);
const screenQuery = stageTab ? "?view=stage" : "";

function previous(): Snapshot {
  try {
    if (!audienceTab) return idle;
    const locked = sessionStorage.getItem("nyp-audience-locked") === "1";
    const stored = sessionStorage.getItem(storageKey) || localStorage.getItem(storageKey);
    const saved = JSON.parse(stored || "null");
    if (saved?.state?.audienceLocked && Date.now() - saved.receivedAt < 86400000) {
      return { ...idle, locked: true, state: saved.state, clockOffset: saved.clockOffset || 0 };
    }
    return { ...idle, locked };
  } catch { return idle; }
}
let current = previous();
if (!navigator.onLine) current = { ...current, checked: true };
if (document.getElementById("entrance-programme") && navigator.onLine) {
  current = { ...idle, checked: true };
}
let lastQuestion = "";
function remember(state: any, clockOffset: number) {
  if (!audienceTab) return;
  try {
    sessionStorage.setItem("nyp-audience-locked", state.audienceLocked ? "1" : "0");
    if (!state.audienceLocked) {
      sessionStorage.removeItem(storageKey);
      localStorage.removeItem(storageKey);
      lastQuestion = "";
      return;
    }
    // Retain the public question across an offline reopen. Personal votes, winner details, messages
    // and the live scoreboard all come from the venue after a connection returns.
    const round = state.round && { ...state.round, result: {}, count: null, showLiveCounts: false };
    const question = JSON.stringify([state.originId, state.eventActive, round]);
    if (lastQuestion === question) return;
    const snapshot = { originId: state.originId, seq: state.seq, audienceLocked: true, eventActive: state.eventActive, round };
    const record = JSON.stringify({ state: snapshot, clockOffset, receivedAt: Date.now() });
    sessionStorage.setItem(storageKey, record);
    localStorage.setItem(storageKey, record);
    lastQuestion = question;
  } catch { /* The current page still works with storage disabled. */ }
}

let stop: (() => void) | undefined;
const subscribers = new Set<() => void>();
function publish(value: Snapshot) {
  current = value;
  for (const listener of subscribers) listener();
}
function connect() {
  let alive = true, revision = 0, lastConfirmed = 0;
  let request: AbortController | undefined;
  const accept = (state: any) => {
    if (!alive || !state || !Number.isFinite(state.seq)) return;
    if (lastConfirmed && current.state?.originId === state.originId && current.state.seq > state.seq) return;
    lastConfirmed = Date.now();
    const clockOffset = Number.isFinite(state.serverTime) ? state.serverTime - lastConfirmed : 0;
    remember(state, clockOffset);
    publish({ state, connected: true, checked: true, locked: state.audienceLocked === true, clockOffset });
  };
  const disconnected = () => { if (alive && (current.connected || !current.checked)) publish({ ...current, checked: true, connected: false }); };
  async function refresh() {
    if (request) return;
    request = new AbortController();
    const activeRequest = request, atStart = revision;
    const timeout = window.setTimeout(() => activeRequest.abort(), 8000);
    try {
      const response = await fetch("/live/v1/state"+screenQuery, { signal: activeRequest.signal, cache: "no-store" });
      if (!response.ok) throw Error();
      const state = await response.json();
      if (atStart === revision) accept(state);
    } catch { if (atStart === revision) disconnected(); }
    finally { clearTimeout(timeout); request = undefined; }
  }
  // The API already follows the venue. Race its unlocked-only indication against
  // the direct spectator stream, never displacing a known lock or newer state.
  const startup = new AbortController();
  if (!current.checked && !current.locked && location.hostname === "ssbs.app") {
    void fetch("/api/v1/entrance-status", { cache: "no-store", signal: startup.signal })
      .then(r => r.ok ? r.json() : null).then(value => {
        if (alive && !revision && !current.checked && !current.locked && value?.unlocked === true)
          publish({ ...current, checked: true });
      }).catch(() => {});
  }
  const events = new EventSource("/live/v1/events"+screenQuery);
  events.onmessage = event => {
    try { const state = JSON.parse(event.data); revision++; accept(state); } catch { void refresh(); }
  };
  events.onerror = disconnected;
  void refresh();
  const initialCheck = window.setTimeout(() => { if (!current.checked) disconnected(); }, 1800);
  const timer = window.setInterval(() => {
    if (!current.connected || Date.now() - lastConfirmed > 25000) void refresh();
  }, 5000);
  window.addEventListener("offline", disconnected);
  window.addEventListener("online", refresh);
  window.addEventListener("pageshow", refresh);
  return () => {
    alive = false;
    request?.abort();
    startup.abort();
    events.close();
    clearInterval(timer);
    clearTimeout(initialCheck);
    window.removeEventListener("offline", disconnected);
    window.removeEventListener("online", refresh);
    window.removeEventListener("pageshow", refresh);
  };
}
function subscribe(listener: () => void) {
  subscribers.add(listener);
  stop ??= connect();
  return () => {
    subscribers.delete(listener);
    if (!subscribers.size) { stop?.(); stop = undefined; }
  };
}
const noop = () => () => {};
export function useLive(enabled = true) {
  return useSyncExternalStore(enabled ? subscribe : noop, enabled ? () => current : () => idle);
}

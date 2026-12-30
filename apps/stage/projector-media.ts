import { useEffect } from "react";
import { api, requestId } from "../../packages/ui/forms";

const mediaPath = /^\/media\/([a-f0-9]{64})\.webp$/;

async function matches(response: Response | undefined, digest: string) {
  if (!response?.ok || !response.headers.get("content-type")?.includes("image/webp")) return false;
  const bytes = await response.arrayBuffer();
  const hashed = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hashed, value => value.toString(16).padStart(2, "0")).join("") === digest;
}

async function ensureCached(cache: Cache, url: string, signal: AbortSignal) {
  const digest = mediaPath.exec(url)?.[1];
  if (!digest) throw Error("Invalid media path");
  const existing = await cache.match(url);
  if (await matches(existing, digest)) return;
  if (existing) await cache.delete(url);
  const fresh = await fetch(url, {cache:"reload", credentials:"omit", redirect:"error", signal});
  if (!(await matches(fresh.clone(), digest))) {
    await cache.delete(url);
    throw Error("Media hash mismatch");
  }
  await cache.put(url, fresh);
}

async function bounded<T>(parent: AbortSignal, milliseconds: number, work: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (parent.aborted) cancel();
  else parent.addEventListener("abort", cancel, {once:true});
  const timer = window.setTimeout(cancel, milliseconds);
  try { return await work(controller.signal); }
  finally { window.clearTimeout(timer); parent.removeEventListener("abort", cancel); }
}

function projectorId() {
  const fresh = requestId().replace(/-/g, "");
  try {
    const previous = localStorage.getItem("nyp-projector-screen");
    if (previous && /^[a-f0-9]{32}$/.test(previous)) return previous;
    localStorage.setItem("nyp-projector-screen", fresh);
  } catch { /* Storage-restricted displays can report for the lifetime of this page. */ }
  return fresh;
}

export function useProjectorMedia(canReport: boolean) {
  useEffect(() => {
    // Tabs in the same browser profile share both their media cache and their station id.
    const screen = canReport ? projectorId() : null;
    const stop = new AbortController();
    let running = false, disposed = false, timer: number | undefined;
    let previousManifest: string | null = null;

    async function sample() {
      if (disposed || running || document.visibilityState !== "visible") return;
      window.clearTimeout(timer);
      running = true;
      let digest: string | null = null, cached = 0, readable = false, complete = false;
      let reportedAt = Date.now();
      const failed: string[] = [];
      async function report(checking: boolean) {
        if (!screen || disposed) return;
        reportedAt = Date.now();
        try {
          await bounded(stop.signal, 6000, signal => api("/live/v1/telemetry",
            {screen, digest, cached, failed, readable, checking}, "POST", undefined, signal));
        } catch { /* The previous report will expire on the private desk. */ }
      }
      try {
        const list = await bounded(stop.signal, 10000, signal =>
          api(canReport ? "/live/v1/telemetry?media=1" : "/live/v1/media", undefined, "GET", undefined, signal));
        digest = list.digest;
        if (typeof digest !== "string" || !Array.isArray(list.urls) || !crypto.subtle) throw Error("Cannot verify media");
        const cache = await caches.open("nyp-stage-media");
        readable = true;
        if (digest !== previousManifest && list.urls.length) await report(true);
        previousManifest = digest;
        for (const url of list.urls) {
          if (disposed) return;
          if (Date.now() - reportedAt >= 15000) await report(true);
          try {
            await bounded(stop.signal, 50000, signal => ensureCached(cache, url, signal));
            cached++;
          } catch {
            const id = mediaPath.exec(url)?.[1];
            if (id && failed.length < 5) failed.push(id);
          }
        }
        complete = cached === list.urls.length;
      } catch { /* A missing list or inaccessible cache is reported, then retried. */ }
      finally {
        if (!disposed) {
          await report(false);
          if (!disposed) timer = window.setTimeout(sample, complete ? 30000 : 6000);
        }
        running = false;
      }
    }

    void sample();
    document.addEventListener("visibilitychange", sample);
    window.addEventListener("online", sample);
    return () => {
      disposed = true;
      stop.abort();
      window.clearTimeout(timer);
      window.removeEventListener("online", sample);
      document.removeEventListener("visibilitychange", sample);
    };
  }, [canReport]);
}

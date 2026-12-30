import { createInterface } from "node:readline";
import { Readable } from "node:stream";

// One spectator connection per API process. It carries only the public show state.
// Forget the last observation immediately if the connection closes or stops sending heartbeats.
export function venuePresence(app: any, origin: string) {
  let unlocked = false, closed = false;
  let controller: AbortController | undefined;
  let retry: NodeJS.Timeout | undefined;
  async function watch() {
    const connection = new AbortController();
    controller = connection;
    const deadline = setTimeout(() => connection.abort(), 22000);
    try {
      const response = await fetch(new URL("/live/v1/events", origin), {
        signal: connection.signal, redirect: "error", headers: { Accept: "text/event-stream" },
      });
      if (!response.ok || !response.headers.get("content-type")?.includes("text/event-stream") || !response.body) return;
      const lines = createInterface({ input: Readable.fromWeb(response.body as any), crlfDelay: Infinity });
      for await (const line of lines) {
        deadline.refresh();
        if (line.startsWith("data:")) {
          const state = JSON.parse(line.slice(5));
          unlocked = Number.isFinite(state.seq) && state.audienceLocked === false &&
            state.eventActive === false && state.round?.state !== "OPEN";
        }
      }
    } catch { /* The browser checks the venue directly when the relay is unavailable. */ }
    finally {
      unlocked = false;
      clearTimeout(deadline);
      connection.abort();
      if (!closed) retry = setTimeout(watch, 1000);
    }
  }
  app.addHook("onReady", async () => { void watch(); });
  app.addHook("onClose", async () => { closed = true; clearTimeout(retry); controller?.abort(); });
  return () => unlocked;
}

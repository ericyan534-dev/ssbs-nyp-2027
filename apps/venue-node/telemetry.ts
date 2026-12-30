type ProjectorReport = {
  screen: string;
  digest: string | null;
  cached: number;
  readable: boolean;
  checking?: boolean;
  failed: string[];
};
export function venueTelemetry() {
  let connections = 0,
    connectionsOpened = 0,
    reconnects = 0,
    submissions = 0,
    accepted = 0;
  const ack: number[] = [],
    delays: number[] = [],
    frames: number[] = [];
  let lastStageReport: number | null = null;
  const projectors = new Map<string, ProjectorReport & {at: number}>();

  function sample(list: number[], n: number) {
    list.push(n);
    if (list.length > 1000) list.shift();
  }
  function percentile(list: number[], ratio: number) {
    if (!list.length) return null;
    const sorted = [...list].sort((a, b) => a - b);
    return Math.round(sorted[Math.ceil(ratio * sorted.length) - 1] * 10) / 10;
  }
  return {
    open(replay: boolean) {
      connections++;
      connectionsOpened++;
      if (replay) reconnects++;
    },
    close() {
      connections = Math.max(0, connections - 1);
    },
    submit(ok: boolean, ms: number) {
      submissions++;
      if (ok) {
        accepted++;
        sample(ack, ms);
      }
    },
    stage(fps: number, delay: number | null) {
      // Projector diagnostics are sampled; they cannot change show or draw state.
      if (lastStageReport && Date.now() - lastStageReport < 5000) return;
      sample(frames, fps);
      if (delay !== null) sample(delays, delay);
      lastStageReport = Date.now();
    },
    projector(report: ProjectorReport, now = Date.now()) {
      // Bound a venue-LAN diagnostic to eight recent screens; it never changes a scene.
      projectors.delete(report.screen);
      if (projectors.size >= 8) projectors.delete(projectors.keys().next().value!);
      projectors.set(report.screen, {...report, at: now});
    },
    projectionCache(digest: string, urls: string[], nameOf: (digest: string) => string | null, now = Date.now()) {
      const screens: {screen: string; at: number; status: string; cached: number; failed: {digest: string; name: string | null}[]}[] = [];
      const expected = new Set(urls);
      for (const [id, report] of projectors) {
        if (now - report.at > 600000) { projectors.delete(id); continue; }
        const status = now - report.at > 75000 ? "stale" : !report.readable ? "unavailable" :
          report.digest !== digest ? "changed" : report.checking ? "checking" :
          report.cached === urls.length && !report.failed.length ? "ready" : "incomplete";
        screens.push({screen: id, at: report.at, status,
          cached: report.digest === digest ? report.cached : 0,
          failed: report.digest === digest ? report.failed.filter(id => expected.has("/media/"+id+".webp")).map(id => ({digest: id, name: nameOf(id)})) : []});
      }
      return {expected: urls.length, screens};
    },
    snapshot() {
      return {
        connectedStreams: connections,
        connectionsOpened,
        reconnects,
        submissions,
        accepted,
        ackP50: percentile(ack, 0.5),
        ackP95: percentile(ack, 0.95),
        ackP99: percentile(ack, 0.99),
        stageFps: percentile(frames, 0.5),
        stageDelayP95: percentile(delays, 0.95),
        lastStageReport,
      };
    },
  };
}

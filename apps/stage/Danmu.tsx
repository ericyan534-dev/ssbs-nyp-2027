import { useEffect, useRef, useState } from "react";
import { api } from "../../packages/ui/forms";

export function Danmu({
  messages,
  paused,
  report = false,
}: {
  messages: any[];
  paused: boolean;
  report?: boolean;
}) {
  const [visible, display] = useState<any[]>([]),
    seen = useRef(new Set<string>()),
    queue = useRef<any[]>([]),
    lane = useRef(0),
    reported = useRef(new Set<string>());
  useEffect(() => {
    const ids = new Set(messages.map((m) => m.id));
    queue.current = queue.current.filter((m) => ids.has(m.id));
    display((old) => {
      const keep = old.filter((m) => ids.has(m.id));
      return keep.length === old.length ? old : keep;
    });
    for (const message of messages) {
      if (seen.current.has(message.id)) continue;
      seen.current.add(message.id);
      queue.current.push(message);
    }
  }, [messages]);
  useEffect(() => {
    if (paused) return;
    const timer = setInterval(() => {
      const m = queue.current.shift();
      if (m) {
        const next = { ...m, lane: lane.current++ % 4 };
        display((old) => [...old.slice(-11), next]);
      }
    }, 250);
    return () => clearInterval(timer);
  }, [paused]);
  useEffect(() => {
    if (!report || document.visibilityState !== "visible") return;
    const frame = requestAnimationFrame(() => {
      for (const m of visible) {
        if (reported.current.has(m.id)) continue;
        reported.current.add(m.id);
        api("/live/v1/displayed", { id: m.id }).catch(() =>
          reported.current.delete(m.id),
        );
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [visible, report]);
  return (
    <div className={"danmu-layer " + (paused ? "paused" : "")}>
      {visible.map((m) => (
        <span
          key={m.id} translate="no"
          style={{ top: m.lane * 22 + "%" }}
          onAnimationEnd={() =>
            display((old) => old.filter((x) => x.id !== m.id))
          }
        >
          {m.value}
        </span>
      ))}
    </div>
  );
}

import { useEffect } from "react";
import { api } from "../../packages/ui/forms";

const priorPage = "nyp-before-event";
let resuming = false;
export function resumePage() {
  if (resuming || new URLSearchParams(location.search).get("resume") !== "audience") return;
  resuming = true;
  let destination = "/";
  try {
    const saved = sessionStorage.getItem(priorPage);
    sessionStorage.removeItem(priorPage);
    if (saved?.startsWith("/") && new URL(saved, location.origin).origin === location.origin) destination = saved;
  } catch { /* Home remains available when browser storage is disabled. */ }
  location.replace(destination);
}
export function VenueTransfer({ venue }: { venue: string }) {
  useEffect(() => {
    let mounted = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2200);
    async function move() {
      try {
        const path = location.pathname;
        // Preserve the booking choice. One-use sign-in and payment tokens stay out of storage.
        const safe = new URLSearchParams();
        const params = new URLSearchParams(location.search);
        for (const key of ["bundle", "qty"]) if (params.has(key)) safe.set(key, params.get(key)!);
        const dest = path === "/checkout/wechat" ? "/tickets" : path + (safe.size ? "?" + safe : "");
        if (!sessionStorage.getItem(priorPage)) sessionStorage.setItem(priorPage, dest);
      } catch { /* Return to the home page when storage is unavailable. */ }
      const next = new URL("/live?return=site", venue);
      try {
        const signed = await api("/api/v1/event-pass", {}, "POST", undefined, controller.signal);
        if (signed.pass) next.hash = new URLSearchParams({ pass: signed.pass }).toString();
      } catch { /* Public participation also works without a central account. */ }
      if (mounted) location.replace(next.href);
    }
    void move();
    return () => { mounted = false; clearTimeout(timer); controller.abort(); };
  }, [venue]);
  return <main className="audience-transfer" role="status"><h1>正在进入现场节目…</h1></main>;
}

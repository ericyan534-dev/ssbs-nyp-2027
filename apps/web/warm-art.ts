import { phoneArt, deskArt } from "../../packages/ui/phone-art";

const rooms = { "/lottery":"tickets", "/live":"live", "/account":"account" } as const;

// Start the exact image a link opens. Keep the original pixels and honour data saving.
export function warmRoomLinks() {
  const hints = new Map<string, HTMLImageElement>();
  let stopped = false;
  function warm(path: string) {
    const room = rooms[path as keyof typeof rooms];
    if (!room || stopped || document.hidden || !navigator.onLine) return;
    const portrait = room === "tickets" && matchMedia("(min-width:761px)").matches;
    const print = portrait ? "/programme/rooms/tickets-portrait.webp"
      : matchMedia("(max-width:700px)").matches ? phoneArt[room] : deskArt[room];
    if (hints.has(print)) return;
    // Keep the same decoded resource available to the in-page route change.
    const image = new Image();
    image.fetchPriority = "low";
    image.src = print;
    hints.set(print, image);
    image.onerror = () => hints.delete(print);
    void image.decode().catch(() => {});
  }
  function intent(event: Event) {
    const link = event.target instanceof Element && event.target.closest("a");
    if (link instanceof HTMLAnchorElement && link.origin === location.origin) warm(link.pathname);
  }
  document.addEventListener("pointerover", intent, {passive:true});
  document.addEventListener("focusin", intent);
  // The ticket desk is the primary action. Other room prints warm only on intent.
  const connection = (navigator as Navigator & {connection?: {saveData?:boolean; effectiveType?:string}}).connection;
  const start = () => {
    if (!connection?.saveData && !["2g","slow-2g"].includes(connection?.effectiveType || "") && location.pathname === "/")
      warm("/lottery");
  };
  if (document.readyState === "complete") start(); else window.addEventListener("load", start, {once:true});
  return () => {
    stopped = true;
    window.removeEventListener("load", start);
    document.removeEventListener("pointerover", intent);
    document.removeEventListener("focusin", intent);
    hints.clear();
  };
}

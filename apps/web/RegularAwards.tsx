import { useEffect, useRef, useState } from "react";
import { getLocale } from "../../packages/i18n/locale";
import { ticketSalesOpen } from "../../packages/ui/event-phase";

import { top, special } from "../../packages/awards/lineup";
export { top, special };
const art = (file: string) => "/programme/regular-2027/" + file;

export function BuyerGifts() {
  const en = getLocale() === "en";
  return <p className="buyer-gifts">{en
    ? "Every buyer gets a ballpoint pen and a Nestlé wafer. The ¥648 pack also includes a commemorative ticket and a mystery souvenir."
    : "每位购票者可获一支圆珠笔和一条脆脆鲨。购买 648 元档还可获得特别版纪念票和神秘纪念品。"}</p>;
}

const awards = [...top, ...special];

// The first visit can finish loading originals before the offline worker
// controls the tab. Copy only existing HTTP cache entries, never refetch.
async function saveFirstVisit(image: HTMLImageElement) {
  if (!navigator.serviceWorker || navigator.serviceWorker.controller || !window.caches) return;
  const url = image.currentSrc;
  try {
    const cached = await fetch(url, {cache: "only-if-cached", mode: "same-origin"});
    if (cached.ok && /^image\/(jpeg|png)\b/.test(cached.headers.get("content-type") || "")) {
      await (await caches.open("nyp-stage-media")).put(url, cached);
    }
  } catch { /* Offline storage is optional. */ }
}

function awardName(index: number, lang: number) {
  const name = awards[index].name[lang];
  return index === 1 ? name + (lang === 0 ? " noise-cancelling headphones" : " 降噪耳机") : name;
}

function PrizePhoto({ index, expanded = false }: { index: number; expanded?: boolean }) {
  const en = getLocale() === "en";
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!failed) return;
    const retry = () => setFailed(false);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [failed]);
  if (failed) {
    return expanded
      ? <div className="photo-unavailable"><button type="button" onClick={() => setFailed(false)}>
          {en ? "Retry photo" : "重新加载图片"}
        </button></div>
      : <span>{en ? "Open photo" : "查看图片"}</span>;
  }
  return <img src={art(awards[index].file)} alt={expanded ? awardName(index, en ? 0 : 1) : ""}
    decoding="async"
    fetchPriority={expanded || index === 0 ? "high" : index >= top.length ? "low" : "auto"}
    onLoad={e => void saveFirstVisit(e.currentTarget)} onError={() => setFailed(true)} />;
}

function PrizeViewer({ index, close }: { index: number; close: () => void }) {
  const en = getLocale() === "en", lang = en ? 0 : 1;
  const [current, setCurrent] = useState(index);
  const dialog = useRef<HTMLDialogElement>(null);
  const change = (step: number) => setCurrent(i => (i + step + awards.length) % awards.length);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="prize-viewer" onClose={close} aria-labelledby="viewer-title"
    onClick={e => { if (e.target === dialog.current) dialog.current.close(); }}
    onKeyDown={e => {
      if (e.key === "ArrowLeft") change(-1);
      if (e.key === "ArrowRight") change(1);
    }}>
    <div>
      <div className="viewer-tools">
        <button type="button" onClick={() => dialog.current?.close()}>{en ? "Close" : "关闭"}</button>
        <a href={art(awards[current].file)} target="_blank" rel="noreferrer">{en ? "Full resolution" : "查看原图"}</a>
      </div>
      <PrizePhoto key={current} index={current} expanded />
      <h2 id="viewer-title" aria-live="polite">{awardName(current, lang)}</h2>
      <div className="viewer-tools">
        <button type="button" onClick={() => change(-1)}>{en ? "Previous prize" : "上一件"}</button>
        <button type="button" onClick={() => change(1)}>{en ? "Next prize" : "下一件"}</button>
      </div>
    </div>
  </dialog>;
}

// Native lazy loading reaches several screens ahead on phones. Keep the original
// files and the links, but spend bandwidth on the first photo and visible rows.
function useExhibitPhotos() {
  const book = useRef<HTMLElement>(null);
  const [started, setStarted] = useState(() => new Set([0]));
  useEffect(() => {
    const root = book.current!;
    const tiles = [...root.querySelectorAll<HTMLElement>(".exhibit-print")];
    const visible = new Set<number>();
    const requested = new Set([0]);
    const active = new Set([0]);
    function advance() {
      if (active.has(0)) return;
      const before = requested.size;
      // The keyboard original is 5 MB. Let the rest of its row start first.
      const order = [...visible].sort((a, b) => priority(a) - priority(b));
      for (const i of order) {
        if (active.size >= 2) break;
        if (requested.has(i)) continue;
        requested.add(i);
        active.add(i);
      }
      if (before !== requested.size) setStarted(new Set(requested));
    }
    function priority(i: number) {
      return awards[i].file === "cherry.png" ? awards.length : i;
    }
    function settled(event: Event) {
      const tile = (event.target as Element).closest<HTMLElement>(".exhibit-print");
      if (tile && active.delete(tiles.indexOf(tile))) advance();
    }
    root.addEventListener("load", settled, true);
    root.addEventListener("error", settled, true);
    const observer = typeof IntersectionObserver === "undefined" ? null :
      new IntersectionObserver(entries => {
        for (const entry of entries) {
          const i = tiles.indexOf(entry.target as HTMLElement);
          if (entry.isIntersecting) visible.add(i);
          else visible.delete(i);
        }
        advance();
      }, {rootMargin: "80px 0px"});
    tiles.forEach((tile, i) => observer ? observer.observe(tile) : visible.add(i));
    if (tiles[0].querySelector("img")?.complete !== false) active.delete(0);
    advance();
    // A stalled first photo should never block the rest of the catalogue.
    const timer = window.setTimeout(() => { active.delete(0); advance(); }, 1600);
    return () => {
      clearTimeout(timer);
      observer?.disconnect();
      root.removeEventListener("load", settled, true);
      root.removeEventListener("error", settled, true);
    };
  }, []);
  return {book, started};
}

export function RegularCatalogue() {
  const en = getLocale() === "en", lang = en ? 0 : 1;
  const {book, started} = useExhibitPhotos();
  const [view, setView] = useState<number | null>(null);
  function exhibit(index: number) {
    const prize = awards[index];
    return <li key={prize.file}>
      <a href={art(prize.file)} onClick={event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        setView(index);
      }} aria-haspopup="dialog">
        <div className="exhibit-print">
          {started.has(index) && <PrizePhoto index={index} />}
        </div>
        {top[index] && <span>{top[index].rank[lang]}</span>}
        <strong>{awardName(index, lang)}</strong>
      </a>
    </li>;
  }
  return <section ref={book} className="prize-book">
    <div className="prize-head">
      <h1>{en ? "Prizes" : "晚会奖品"}</h1>
      <p>{en ? "Live draw · December 29" : "12 月 29 日现场开奖"}</p>
      <a className="book-tickets" href="/lottery">{en ? "View tickets" : "查看抽奖券"}</a>
    </div>
    <ol className="ranked-prizes">{top.map((_, i) => exhibit(i))}</ol>
    <h2>{en ? "Special prizes" : "特别奖"}</h2>
    <ul className="special-prizes">{special.map((_, i) => exhibit(i + top.length))}</ul>
    <footer>
      <BuyerGifts />
      <p>{en ? "Early-bird tickets remain valid. Every ticket has the same chance to win." : "早鸟票继续有效，每张票的中奖机会相同。"}</p>
      <a className="book-tickets" href="/lottery">{en ? "View tickets" : "查看抽奖券"}</a>
    </footer>
    {view !== null && <PrizeViewer index={view} close={() => setView(null)} />}
  </section>;
}

export function RegularShowcase({programme}:{programme:any}) {
  const en = getLocale() === "en", lang = en ? 0 : 1;
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(false);
  const prize = top[index];
  const firstPhoto = useRef(true);
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;
    let loading: HTMLImageElement | undefined;
    // Keep the displayed photo until the following original is ready, even on a slow connection.
    function schedule() {
      clearTimeout(timer);
      if (loading) loading.onload = loading.onerror = null;
      if (paused || document.hidden || motion.matches || programme.offlineCopy) return;
      let next = (index + 1) % top.length;
      const due = performance.now() + (failed ? 0 : 4800);
      function loadNext() {
        if (next === index) return;
        const photo = new Image();
        loading = photo;
        photo.fetchPriority = "low";
        photo.onload = () => {
          timer = window.setTimeout(() => { firstPhoto.current = false; setFailed(false); setIndex(next); }, Math.max(0, due - performance.now()));
        };
        photo.onerror = () => { next = (next + 1) % top.length; loadNext(); };
        photo.src = art(top[next].file);
      }
      const connection = (navigator as Navigator & {connection?: {saveData?: boolean; effectiveType?: string}}).connection;
      const conserve = connection?.saveData || connection?.effectiveType?.includes("2g");
      timer = window.setTimeout(loadNext, failed ? 0 : conserve ? 4800 : 1600);
    }
    const retry = () => { setFailed(false); schedule(); };
    schedule();
    motion.addEventListener("change", schedule);
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("online", retry);
    return () => {
      clearTimeout(timer);
      if (loading) loading.onload = loading.onerror = null;
      motion.removeEventListener("change", schedule);
      document.removeEventListener("visibilitychange", schedule);
      window.removeEventListener("online", retry);
    };
  }, [index, paused, failed, programme.offlineCopy]);
  return <section className="prize-stage" data-rotating={!firstPhoto.current || undefined} aria-label={en ? "Top prizes" : "本届大奖"}>
    <a className="hero-print" href={art(prize.file)} aria-label={en ? "View original photo of "+prize.name[lang] : "查看"+prize.name[lang]+"原图"}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      {failed ? <span>{en ? "Reconnect to load the photograph." : "联网后可查看奖品原图。"}</span> :
        <img key={prize.file} src={art(prize.file)} alt={prize.name[lang]} width={prize.width} height={prize.height} fetchPriority="high" onLoad={e => void saveFirstVisit(e.currentTarget)} onError={() => setFailed(true)} />}
    </a>
    <div className="stage-bill">
      <div className="stage-title" data-long={index > 0 || undefined} key={prize.file}>
        <h1><span>{prize.rank[lang]}</span>{index === 1
          ? <>{en ? "Sony" : "索尼"} <b className="headphone-model">WH-1000XM6</b></>
          : prize.name[lang]}</h1>
      </div>
      <p>{en ? "December 29 · New Year Party draw" : "12 月 29 日 · 新年晚会现场开奖"}</p>
      <div className="stage-links">
        <a className="book-tickets" href="/lottery">{ticketSalesOpen(programme) ? (en ? "Buy tickets" : "购票") : (en ? "View tickets" : "查看抽奖券")}</a>
        <a href="/prizes">{en ? "All prizes" : "全部奖品"}</a>
      </div>
    </div>
  </section>;
}

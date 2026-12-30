import { createHash } from "node:crypto";
import { cookie } from "./auth.ts";
import { venuePresence } from "./venue-presence.ts";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Only public programme data and a fresh unlocked venue state qualify for early rendering.
export function entrance(app: any, root: string, origin: string, local: boolean, venueOrigin = origin) {
  let pending: Promise<any> | undefined;
  let resource: { key: string; css: Record<string,string>; mobilePrints: Record<string,string>; deskPrintUrl?: string; render: Function; ticketBoot: string; ticketHash: string } | undefined;
  const isUnlocked = local ? undefined : venuePresence(app, origin);
  // A warm browser can confirm the idle venue with the public server in one short request.
  app.get("/api/v1/entrance-status", async (_req: any, reply: any) =>
    reply.header("Cache-Control", "no-store").send({ unlocked: isUnlocked?.() === true }));
  async function publicState() {
    if (isUnlocked && !isUnlocked()) return null;
    if (local) {
      const live = (await app.inject({ method: "GET", url: "/live/v1/state" })).json();
      if (live.audienceLocked !== false || live.eventActive || live.round?.state === "OPEN") return null;
    }
    const response = await app.inject({ method: "GET", url: "/api/v1/programme" });
    if (response.statusCode !== 200 || (isUnlocked && !isUnlocked())) return null;
    return response.json();
  }
  return async (html: string, req: any, path = "", reply?: any) => {
    const key = html.match(/<!--ssr:(entrance-[0-9a-f]{16}\.mjs)-->/)?.[1];
    const style = html.match(/<link rel="stylesheet"[^>]+href="(\/assets\/index-[\w-]+\.css)"[^>]*>/);
    if (!key || !style || req.query?.resume || req.hostname !== new URL(origin).hostname) return html;
    try {
      pending ??= publicState().finally(() => { pending = undefined; });
      const programme = await pending;
      if (!programme) return html;
      const json = JSON.stringify(programme).replace(/</g, "\\u003c");
      const guest = !cookie(req, "nyp_student");
      const bootstrap = '<script type="application/json" id="entrance-programme" data-guest="' + guest + '">' + json + '</script>';
      if (path === "live" && (local || venueOrigin === origin)) return html.replace('<div id="root">', () => bootstrap + '<div id="root">');
      if (resource?.key !== key) {
        const module = await import(pathToFileURL(join(root, "assets", key)).href);
        if (!module.routeCss) return html;
        resource = { key, render: module.renderEntrance, mobilePrints: module.mobilePrints, deskPrintUrl: module.deskPrintUrl, css: module.routeCss, ticketBoot: module.ticketBoot,
          ticketHash: createHash("sha256").update(module.ticketBoot).digest("base64") };
      }
      const explicit = req.query?.lang;
      const saved = /(?:^|;\s*)nyp_language=(en|zh-CN)(?:;|$)/.exec(req.headers.cookie || "")?.[1];
      const locale = (explicit === "en" || explicit === "zh-CN" ? explicit : saved) === "en" ? "en" : "zh-CN";
      // Inline only where a handset will use the poster. Other viewport widths still
      // choose the right content-addressed source through the picture element.
      const handset = req.headers["sec-ch-ua-mobile"] === "?1" ||
        /Android|iPhone|iPod|Mobile/i.test(String(req.headers["user-agent"] || ""));
      const route = "/" + path;
      const room = ({lottery:"tickets", live:"live", account:"account", "":"street"} as Record<string,string>)[path];
      const markup = resource.render(locale, programme, handset ? resource.mobilePrints[room] : undefined, {
        guest, path:route, search: new URL(req.url, origin).search, venue:venueOrigin,
      });
      const scripts = html.match(/<script type="module"[^>]*><\/script>/)?.[0] || "";
      const imageHints = ''; // The homepage advertises the current prize photograph in its rendered markup.
      const ticketEntry = path === "lottery" && reply;
      if (ticketEntry) {
        const policy = String(reply.getHeader("Content-Security-Policy"));
        reply.header("Content-Security-Policy", policy.replace("script-src 'self'", "script-src 'self' 'sha256-" + resource.ticketHash + "'"));
      }
      return html.replace(scripts, imageHints)
        .replace("</body>", () => (ticketEntry ? "<script>" + resource!.ticketBoot + "</script>" : "") + scripts.replace('type="module"', 'type="module" fetchpriority="low"') + "</body>")
        .replace('lang="zh-CN"', () => 'lang="' + locale + '"')
        .replace(style[0], () => "<style>" + resource!.css[route] + "</style>" + style[0].replace('rel="stylesheet"', 'rel="stylesheet" data-full-style media="print"'))
        .replace('<div id="root"></div>', () => bootstrap + '<div id="root">' + markup + '</div>');
    } catch {
      // A missing release, unreachable venue or interrupted lookup falls back to the live-aware client.
      return html;
    }
  };
}

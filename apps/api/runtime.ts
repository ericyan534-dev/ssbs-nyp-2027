import { pathToFileURL } from "node:url";
import { entrance } from "./entrance.ts";
import { watchErrors } from "../../infrastructure/production/services.ts";
import Fastify from "fastify";
import { createHmac, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { fail } from "./db.ts";
export function server(
  origin: string,
  adminOrigin: string,
  venueOrigin: string,
  prod: boolean,
  ready?: () => Promise<void>,
) {
  const report =
    prod && process.env.SENTRY_DSN ? watchErrors(process.env.SENTRY_DSN) : null;
  const trusted = [origin, adminOrigin, venueOrigin];
  const stage = new URL(origin);
  stage.hostname = "stage." + stage.hostname;
  const app = Fastify({
    logger: false,
    bodyLimit: 65536,
    trustProxy: prod ? ["127.0.0.1", "::1", "172.16.0.0/12"] : false,
  });
  if (prod) {
    const bootKey = randomBytes(32);
    app.addHook("onResponse", async (req, reply) => {
      const route = req.routeOptions.url,
        params = req.params as Record<string, string> | undefined;
      const session =
        /(?:^|;\s*)nyp_(?:student|staff|live|operator)=([a-f0-9]{64})(?:;|$)/.exec(
          req.headers.cookie || "",
        );
      console.log(
        JSON.stringify({
          event_id: "nyp-2027",
          request_id: req.id,
          method: req.method,
          route,
          status: reply.statusCode,
          elapsed_ms: Math.round(reply.elapsedTime),
          order_id:
            route?.includes("/orders/:id") || route?.includes("/order/:id")
              ? params?.id
              : undefined,
          client_session: session
            ? createHmac("sha256", bootKey)
                .update(session[1])
                .digest("hex")
                .slice(0, 16)
            : undefined,
        }),
      );
    });
  }
  app.addHook("onRequest", async (req, reply) => {
    reply
      .header("Cache-Control", "no-store")
      .header("X-Content-Type-Options", "nosniff")
      .header("Referrer-Policy", "same-origin")
      .header("X-Frame-Options", "DENY");
    if (prod) reply.header("Strict-Transport-Security", "max-age=31536000");
    // Module and font requests include the read-only projector mirror as their origin.
    const projectionRead =
      ["GET", "HEAD"].includes(req.method) &&
      req.hostname === stage.hostname &&
      req.headers.origin === stage.origin;
    if (
      req.headers.origin &&
      !trusted.includes(req.headers.origin) &&
      !projectionRead
    )
      fail(403, "来源无效");
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.headers["sec-fetch-site"] === "cross-site"
    )
      fail(403, "请从本站提交");
    if (
      prod &&
      req.url.startsWith("/api/v1/admin/") &&
      req.hostname !== new URL(adminOrigin).hostname
    )
      fail(403, "请使用管理入口");
  });
  app.setErrorHandler((error: any, req, reply) => {
    const status = error.statusCode || 500;
    if (status >= 500 && report) report(error);
    if (status >= 500)
      console.error(
        JSON.stringify({
          id: req.id,
          route: req.routeOptions.url,
          code: error.code || "SERVER_ERROR",
        }),
      );
    reply
      .code(status)
      .send({ error: status === 500 ? "服务暂时无法完成操作" : error.message });
  });
  app.get("/health", async () => {
    if (ready) {
      try {
        await ready();
      } catch {
        fail(503, "服务暂不可用");
      }
    }
    return { ok: true };
  });
  return app;
}
export function frontend(app: any, root = resolve("dist"), home?: { origin: string; venueOrigin?: string; local: boolean }) {
  const renderHome = home && entrance(app, root, home.origin, home.local, home.venueOrigin);
  const mime: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript",
    ".css": "text/css",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".woff2": "font/woff2",
    ".webmanifest": "application/manifest+json",
    ".json": "application/json",
  };
  app.get("/*", async (req: any, reply: any) => {
    const p = req.params["*"];
    if (
      p.startsWith("api/") ||
      p.startsWith("live/v1/") ||
      p.includes("..") ||
      p.includes("\\")
    )
      fail(404, "未找到");
    const file = resolve(root, extname(p) ? p : "index.html");
    if (!file.startsWith(root + sep)) fail(404, "未找到");
    try {
      const encoded = /^assets\/[A-Za-z0-9_.-]+\.(js|css)$/.test(p);
      let body: Buffer | undefined;
      if (encoded) {
        reply.header("Vary", "Accept-Encoding");
        const br = (req.headers["accept-encoding"] || "").split(",").find((v: string) => v.trim().split(";")[0] === "br");
        if (br && !/;\s*q=0(?:\.0*)?(?:\s*$|;)/i.test(br)) {
          try { body = await readFile(file + ".br"); reply.header("Content-Encoding", "br"); }
          catch (error: any) { if (error.code !== "ENOENT") throw error; }
        }
      }
      body ??= await readFile(file);
      reply.header(
        "Content-Security-Policy",
        p === "verify-offline.html"
          ? "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
          : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      );
      if (p.startsWith("assets/"))
        reply.header("Cache-Control", "public, max-age=31536000, immutable");
      // Fonts, theatre prints and icons change only between releases and carry no
      // interface text; browsers may keep them a day and refresh in the background.
      // Pages and the offline worker stay no-store so text is never stale.
      else if (/^(?:fonts|programme)\//.test(p) || /^(?:icon-\d+\.png|mark\.svg)$/.test(p))
        reply.header("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
      const explicit = req.query?.lang;
      if (!extname(p) && (explicit === "en" || explicit === "zh-CN")) {
        const domain = /(^|\.)ssbs\.app$/i.test(req.hostname) ? "; Domain=ssbs.app" : "";
        reply.header("Set-Cookie", "nyp_language=" + explicit + "; Path=/; Max-Age=31536000; SameSite=Lax" + domain + (req.protocol === "https" ? "; Secure" : ""));
      }
      const room = ({ lottery: "tickets", live: "live", account: "account" } as Record<string,string>)[p];
      const isEntry = renderHome && ["", "lottery", "prizes", "account", "live"].includes(p);
      let pageHtml = isEntry ? await renderHome(body.toString("utf8"), req, p, reply) : null;
      if (req.hostname.startsWith("admin.") && (p === "" || p === "admin")) {
        const html = body.toString("utf8");
        const files = html.match(/<!--office:([A-Za-z0-9.,_-]+)-->/)?.[1].split(",") || [];
        const anonymous = !/(?:^|;\s*)nyp_staff=[^;]+/.test(req.headers.cookie || "");
        const modules = anonymous ? files.filter(name => /^(StaffLogin|Desk)-.*\.js$/.test(name)) : files;
        const hints = modules.map(name => name.endsWith(".js")
          ? '<link rel="modulepreload" crossorigin href="/assets/' + name + '">'
          : '<link rel="preload" as="style" href="/assets/' + name + '">').join("");
        pageHtml = html.replace("</head>", hints + (anonymous ? '<meta name="staff-entry" content="signin">' : '') + "</head>");
        const entry = html.match(/<!--office-entry:(office-entry-[a-f0-9]{16}\.mjs)-->/)?.[1];
        if (anonymous && entry && home) {
          const lang = explicit || /(?:^|;\s*)nyp_language=(en|zh-CN)(?:;|$)/.exec(req.headers.cookie || "")?.[1];
          const locale = lang === "en" ? "en" : "zh-CN";
          const { entries, style } = await import(pathToFileURL(resolve(root, "assets", entry)).href);
          const form = entries[locale].replaceAll("https://student.invalid/", new URL(home.origin).origin + "/");
          pageHtml = pageHtml.replace('lang="zh-CN"', 'lang="' + locale + '"')
            .replace(/<link rel="stylesheet"[^>]+>/, sheet => "<style>" + style + "</style>" + sheet.replace('rel="stylesheet"', 'rel="stylesheet" media="print"'))
            .replace('<div id="root"></div>', () => '<div id="root" data-staff-signin="true">' + form + '</div>');
        }
      }
      if (room && !pageHtml?.includes("data:image/avif;base64,")) {
        const photo = body.toString("utf8").match(new RegExp("<!--phone-" + room + ":(/assets/[0-9a-f]+-" + room + "-phone\\.avif)-->"))?.[1];
        if (photo) reply.header("Link", `<${photo}>; rel=preload; as=image; type="image/avif"; media="(max-width: 700px)"`);
      }
      return reply
        .type(mime[extname(file)] || "application/octet-stream")
        .send(pageHtml ?? body);
    } catch {
      fail(404, "未找到页面或素材");
    }
  });
}

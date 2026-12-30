// Render the shipped components with deterministic HTTP responses for visual review.
import { build } from "vite";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
const directory = process.argv[2] || "test-results/visual";
await mkdir(directory, { recursive: true });
const result = await build({
  configFile: false,
  logLevel: "error",
  build: {
    write: false,
    cssCodeSplit: false,
    lib: { entry: "apps/web/main.tsx", name: "NYP", formats: ["iife"] },
  },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
});
const output = result[0]?.output || result.output,
  bundle = output.find((x) => x.type === "chunk").code,
  css = output.find((x) => x.fileName.endsWith(".css")).source;
const icon =
  "data:image/svg+xml;base64," +
  (await readFile("public/mark.svg")).toString("base64");
const packages = [
  { id: "one", name: "单张入场券", fen: 990, entries: 1 },
  { id: "five", name: "五连抽", fen: 3990, entries: 5 },
  { id: "520", name: "新年 520", fen: 52000, entries: 80 },
];
const data = {
  "/api/v1/config": { local: true },
  "/api/v1/programme": { packages, phase: "OPEN", channels: ["sandbox"] },
  "/api/v1/me/profile": {
    username: "student",
    email: "student@example.test",
    className: "G10",
    realName: "测试同学",
  },
  "/api/v1/admin/me": { username: "show_caller", role: "admin" },
  "/api/v1/admin/overview": {
    phase: "OPEN",
    revenue: 52000,
    entries: 80,
    orders: 1,
    mail_pending: 0,
  },
  "/api/v1/me/claims": [],
  "/live/v1/state": { seq: 1, scene: "opening", round: null, messages: [] },
  "/live/v1/me": { role: "guest", wins: [], messages: [] },
  "/api/v1/me/tickets": [
    {
      id: "d615a71b354d490591ab92a1b510e471",
      created: 1795449600000,
      status: "ENTRIES_ISSUED",
      package_name: "新年 520",
      entries: 80,
      fen: 52000,
      first: 1,
      last: 80,
    },
  ],
  "/api/v1/prizes": [],
  "/api/v1/results": [],
  "/api/v1/draw/proof": { phase: "OPEN" },
};
const rendered = bundle
  .replaceAll("/mark.svg", icon)
  .replaceAll("location.pathname", "qaPath");
const files = [
  "home",
  "signup",
  "lottery",
  "tickets",
  "live",
  "admin",
  "stage",
  "claims",
  "prizes",
  "results",
  "verify",
  "login",
  "account",
  "checkout",
  "control",
];
for (const name of files) {
  const path = name === "home" ? "/" : "/" + name;
  const endpoints = { ...data };
  if (name === "control")
    endpoints["/live/v1/admin/state"] = {
      ...data["/live/v1/state"],
      preview: "opening",
      rounds: [],
      queue: [],
      awards: [],
    };
  const fixture =
    (name === "checkout"
      ? "history.replaceState(null,'',location.pathname+'?bundle=520&qty=1');"
      : "") +
    "const qaPath=" +
    JSON.stringify(path) +
    "; const responses=" +
    JSON.stringify(endpoints) +
    ";window.fetch=async raw=>{const p=String(raw).split('?')[0];return new Response(JSON.stringify(responses[p]??{}),{status:p in responses?200:404})};window.EventSource=class{close(){}};";
  const html =
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="google" content="notranslate"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
    css +
    '</style></head><body><div id="root"></div><script>' +
    fixture +
    rendered.replaceAll("</script", "<\\/script") +
    "</script></body></html>";
  await writeFile(join(directory, name + ".html"), html);
}
const frames = [
  ["home", 390, 844],
  ["signup", 390, 844],
  ["tickets", 390, 844],
  ["lottery", 390, 844],
  ["admin", 1000, 750],
  ["stage", 1024, 576],
];
const sheet =
  "<!doctype html><meta charset=utf-8><title>NYP visual review</title><style>*{box-sizing:border-box}body{margin:0;background:#444;color:white;font:12px system-ui}main{display:flex;gap:8px;flex-wrap:wrap}figure{overflow:hidden;margin:0}iframe{display:block;transform-origin:top left;border:0;pointer-events:none}h2{font-size:13px;line-height:20px;margin:0}@media print{@page{size:1600px 1400px;margin:8px}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style><main>" +
  frames
    .map(([n, w, h]) => {
      const scale = w > 400 ? 0.64 : 0.78;
      return (
        '<figure style="width:' +
        w * scale +
        "px;height:" +
        (h * scale + 24) +
        'px"><h2>' +
        n +
        " · " +
        w +
        " × " +
        h +
        '</h2><iframe src="' +
        n +
        '.html" style="width:' +
        w +
        "px;height:" +
        h +
        "px;transform:scale(" +
        scale +
        ')"></iframe></figure>'
      );
    })
    .join("") +
  "</main>";
await writeFile(join(directory, "review.html"), sheet);

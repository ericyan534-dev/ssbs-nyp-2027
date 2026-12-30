import { enablePrintedCounter } from "../apps/web/ticket-entry.mjs";
import { build } from "vite";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { brotliCompressSync, constants } from "node:zlib";
import { phoneUrls, deskUrls } from "./mobile-prints.mjs";
import { entranceCss } from "./entrance-css.mjs";

const english = (await readdir("dist/assets")).find(name => /^english-[\w-]+\.js$/.test(name));
if (!english) throw Error("Missing English bundle");
const result = await build({
  configFile: false,
  define: { __ENGLISH_BUNDLE__: JSON.stringify("/assets/" + english), __PHONE_ART__: JSON.stringify(phoneUrls), __DESK_ART__: JSON.stringify(deskUrls) },
  resolve: { alias: { "@nyp/i18n": new URL("../packages/i18n", import.meta.url).pathname } },
  build: { ssr: "apps/web/entrance-server.tsx", write: false, minify: true, rollupOptions: { output: { inlineDynamicImports: true } } },
});
const chunk = result.output.find(item => item.type === "chunk" && item.isEntry);
const index = await readFile("dist/index.html", "utf8");
const stylesheet = index.match(/<link rel="stylesheet"[^>]+href="([^"]+\.css)"/)[1];
const css = await readFile("dist" + stylesheet);
const mobilePrints = Object.fromEntries(await Promise.all(Object.keys(phoneUrls).map(async room => {
  const bytes = await readFile("public/programme/rooms/" + room + "-phone.avif");
  return [room, "data:image/avif;base64," + bytes.toString("base64")];
})));
const ticketBoot = "(" + enablePrintedCounter.toString() + ")();";
const key = createHash("sha256").update(chunk.code).update(ticketBoot).update(css).update(JSON.stringify(mobilePrints)).digest("hex").slice(0, 16);
const name = "entrance-" + key + ".mjs", file = resolve("dist/assets", name);
await writeFile(file, chunk.code);
const { renderEntrance, renderStaffEntry } = await import(pathToFileURL(file));
const sample = { starts: Date.now() + 600000, phase: "DRAFT", packages: [{id:"one", name:"单张入场券", entries:1, fen:100}],
  channels: ["complimentary"], grandPrize: {stage:2, progressPercent:50, round:"earlyBird", category:{zh:"门票", en:"Tickets"}} };
const routeCss = Object.fromEntries(["/", "/lottery", "/live", "/account", "/prizes"].map(path => {
  const guest = { path, guest:true, venue:"https://venue.ssbs.app" };
  const regular = {...sample, phase:"OPEN", cutoff:Date.now()+86400000, channels:["jinshuju"], grandPrize:{stage:4, round:"regular", progressPercent:100}, packages:[1,6,16,42,88].map(n=>({id:"regular-"+n, entries:n, fen:n*100}))};
  const markup = renderEntrance("en", regular, undefined, guest) + renderEntrance("zh-CN", regular, undefined, guest) + renderEntrance("en", sample, undefined, guest) +
    renderEntrance("zh-CN", { ...sample, grandPrize:{...sample.grandPrize,stage:1}, starts:0, phase:"PUBLISHED" }, undefined, {...guest, guest:false});
  return [path, entranceCss(css, markup)];
}));
await writeFile(file, chunk.code + "\nexport const routeCss=" + JSON.stringify(routeCss) +
  ";\nexport const ticketBoot=" + JSON.stringify(ticketBoot) + ";\nexport const deskPrintUrl=" + JSON.stringify(deskUrls.street) + ";\nexport const mobilePrints=" +
  JSON.stringify(mobilePrints) + ";");
const assets = await readdir("dist/assets");
const officeFiles = assets.filter(name => /^(Admin|StaffLogin|StaffAccess|Desk|staff|lottery-verifier)-[\w-]+\.(js|css)$/.test(name));
const staffStyle = (await Promise.all(officeFiles.filter(name => name.endsWith(".css")).map(name => readFile("dist/assets/"+name,"utf8")))).join("\n");
const staffEntries = Object.fromEntries(["en", "zh-CN"].map(language => [language, renderStaffEntry(language)]));
const staffCss = entranceCss(css + "\n" + staffStyle, Object.values(staffEntries).join("") + '<p class="error notice"></p>');
const staffModule = "export const entries=" + JSON.stringify(staffEntries) + ";export const style=" + JSON.stringify(staffCss) + ";";
const staffEntryName = "office-entry-" + createHash("sha256").update(staffModule).digest("hex").slice(0,16) + ".mjs";
await writeFile("dist/assets/" + staffEntryName, staffModule);
const officeHints = "<!--office:" + officeFiles.join(",") + "-->";
const hints = "<!--office-entry:" + staffEntryName + "-->" + officeHints + Object.entries(phoneUrls).map(([room, url]) => "<!--phone-" + room + ":" + url + "-->").join("");
await writeFile("dist/index.html", index.replace("</head>", "<!--ssr:" + name + "-->" + hints + "</head>"));

// Compress immutable text once at release time. Fastify negotiates the representation at request time.
for (const asset of await readdir("dist/assets")) {
  if (!/\.(?:js|css)$/.test(asset)) continue;
  const path = "dist/assets/" + asset;
  await writeFile(path + ".br", brotliCompressSync(await readFile(path), {
    params: { [constants.BROTLI_PARAM_QUALITY]:11, [constants.BROTLI_PARAM_MODE]:constants.BROTLI_MODE_TEXT },
  }));
}

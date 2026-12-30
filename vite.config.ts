import { prints, phoneUrls, deskUrls } from "./scripts/mobile-prints.mjs";
import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
export default defineConfig({
  define: { __SHOW_LAB__: "false", __PHONE_ART__: JSON.stringify(phoneUrls), __DESK_ART__: JSON.stringify(deskUrls) },
  resolve: { alias: { "@nyp/i18n": new URL("./packages/i18n", import.meta.url).pathname } },
  plugins: [
    {
      name: "offline-shell",
      generateBundle(_, bundle) {
        for (const { fileName, source } of prints) this.emitFile({ type: "asset", fileName, source });
        const assets = Object.keys(bundle)
          .filter((x) => x.endsWith(".js") || x.endsWith(".css"))
          .map((x) => "/" + x);
        const resources = [
          "/mark.svg",
          "/programme/rooms/street-handset.webp",
          "/icon-180.png",
          "/icon-192.png",
          "/icon-512.png",
          "/app.webmanifest",
          "/app.en.webmanifest",
          "/fonts/programme-serif.woff2",
          "/programme/stage.webp",
          "/programme/box.webp",
          "/fonts/gloock.woff2",
          ...["tickets","live","account"].flatMap(room => [
            "/programme/rooms/" + room + "-portrait.webp", "/programme/rooms/" + room + "-handset.webp",
          ]),
          ...["street","tickets","live","account"].flatMap(room => [
            "/programme/rooms/" + room + ".webp", "/programme/rooms/" + room + "-small.webp",
          ]),
        ];
        const resourceDigest = createHash("sha256");
        for (const file of resources)
          resourceDigest.update(readFileSync("public" + file));
        const worker = readFileSync("apps/web/offline-worker.js", "utf8");
        const cache =
          "nyp-shell-" +
          createHash("sha256")
            .update(worker + Object.values(deskUrls).join("|") + Object.values(phoneUrls).join("|") + assets.join("|") + resourceDigest.digest("hex"))
            .digest("hex")
            .slice(0, 12);
        const shell = [
          "/index.html",
          ...Object.values(phoneUrls),
          ...Object.values(deskUrls),
          ...resources,
          ...assets.filter((path) => !path.startsWith("/assets/jsQR-")),
        ];
        this.emitFile({
          type: "asset",
          fileName: "sw.js",
          source: worker.replace("__CACHE_NAME__", JSON.stringify(cache)).replace("__SHELL_FILES__", JSON.stringify(shell)),
        });
      },
    },
  ],
});

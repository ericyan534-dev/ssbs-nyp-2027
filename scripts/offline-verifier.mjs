import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
// A release image already contains the signed-pack verifier and omits build tools.
if (process.env.npm_lifecycle_event === "pretest" && existsSync("dist/verify-offline.html"))
  process.exit(0);
const { build } = await import("vite");
const result = await build({
  configFile: false,
  logLevel: "warn",
  build: {
    write: false,
    minify: false,
    lib: {
      entry: "packages/lottery-verifier/index.ts",
      name: "NypDraw",
      formats: ["iife"],
    },
  },
});
const bundle = (Array.isArray(result) ? result[0] : result).output.find(
  (f) => f.type === "chunk",
).code;
const source = await readFile("packages/lottery-verifier/index.ts", "utf8");
const escape = (s) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const template = await readFile("infrastructure/offline-verifier.html", "utf8");
await mkdir("dist", { recursive: true });
await writeFile(
  "dist/verify-offline.html",
  template
    .replace("<!-- VERIFIER_SOURCE -->", () => escape(source))
    .replace("/* VERIFIER_BUNDLE */", () => bundle.replaceAll("</script", "<\\/script")),
);

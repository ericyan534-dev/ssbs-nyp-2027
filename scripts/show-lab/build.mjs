import { build } from "vite";
import { resolve } from "node:path";
import { phoneUrls,deskUrls } from "../mobile-prints.mjs";
await build({
  configFile:false, publicDir:false,
  define:{ __SHOW_LAB__:"true", __PHONE_ART__:JSON.stringify(phoneUrls), __DESK_ART__:JSON.stringify(deskUrls) },
  resolve:{alias:{"@nyp/i18n":resolve("packages/i18n")}},
  build:{ outDir:resolve(process.env.REHEARSAL_SITE || "../show-lab/site"), emptyOutDir:true, cssCodeSplit:false,
    rollupOptions:{input:resolve("scripts/show-lab/client.tsx"),output:{
      entryFileNames:"show.js",chunkFileNames:"[name]-[hash].js", assetFileNames:"[name][extname]"}}}
});

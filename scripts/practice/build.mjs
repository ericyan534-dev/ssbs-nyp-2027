import {build} from "vite";
import {mkdir,copyFile,readFile,writeFile,readdir} from "node:fs/promises";
import {resolve,join} from "node:path";
import {randomBytes,createHash} from "node:crypto";
import {brotliCompressSync} from "node:zlib";

const release=resolve(process.argv[2]);
const out=join(release,"practice");
const name="hunt-"+randomBytes(12).toString("hex");
// Keep the same entry and map URLs on a photo update. Other assets are immutable.
const slug=process.argv[3]||name;
if(!/^hunt-[a-f0-9]{24}$/.test(slug))throw Error("Invalid practice route");
const page=join(out,slug),assets=join(out,"assets");
const mapPrefix="/assets/"+slug+"-";
const prefix="/assets/"+name+"-";
await mkdir(page,{recursive:true});
await mkdir(assets,{recursive:true});
await build({
  publicDir:false,configFile:false,
  define:{__MAP__:JSON.stringify(mapPrefix),__MEDIA__:JSON.stringify(prefix)},
  resolve:{alias:{"@nyp/i18n/jsx-runtime":"react/jsx-runtime","../../packages/i18n/locale":resolve("scripts/practice/locale.ts")}},
  build:{outDir:assets,emptyOutDir:false,cssCodeSplit:false,rollupOptions:{
    input:resolve("scripts/practice/play.tsx"),
    output:{entryFileNames:name+".js",assetFileNames:name+"[extname]"}
  }}
});
for(const ext of ["css","js"]){
  const file=join(assets,name+"."+ext);
  await writeFile(file+".br",brotliCompressSync(await readFile(file)));
}
for(const name of await readdir("scripts/campus/renders")){
  if(/^(plan|view)-(B1|[1-5]F)\.webp$/.test(name))
    await copyFile("scripts/campus/renders/"+name,join(out,mapPrefix+name));
}
for(const id of [1,2,3])await copyFile("scripts/practice/art/"+id+".webp",join(out,prefix+id+".webp"));
const files=(await readdir(assets)).filter(n=>(n.startsWith(name)||n.startsWith(slug+"-plan-")||n.startsWith(slug+"-view-"))&&!n.endsWith(".br")).map(n=>"/assets/"+n);
if(files.length!==17)throw Error("Unexpected assets");
const html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#102923"><title>SSBS · Campus Hunt 校园寻踪</title><link rel="icon" href="/mark.svg"><link rel="preload" as="image" href="'+prefix+'1.webp"><link rel="stylesheet" href="/assets/'+name+'.css"><script type="module" src="/assets/'+name+'.js"></script></head><body><div id="root"><noscript>Enable JavaScript to play. 请启用 JavaScript。</noscript></div></body></html>';
await writeFile(join(page,"play.html"),html);
const manifest=["/"+slug+"/play.html",...files,"/fonts/gloock.woff2","/mark.svg"];
await writeFile(join(page,"offline.js"),"const urls="+JSON.stringify(manifest)+";\n"+await readFile("scripts/practice/offline.js","utf8"));
const paths=files.map(f=>f.slice(1)).concat([slug+"/play.html",slug+"/offline.js","assets/"+name+".js.br","assets/"+name+".css.br"]);
const checks=await Promise.all(paths.map(async file=>createHash("sha256").update(await readFile(join(out,file))).digest("hex")+"  "+file));
await writeFile(join(release,"practice.sha256"),checks.join("\n")+"\n");
await writeFile(join(release,"practice-path"),slug+"/play.html");

import { createDraw } from "./pool.mjs";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { basename,join } from "node:path";
import { tmpdir } from "node:os";
import { server } from "../../apps/api/runtime.ts";
import { venue } from "../../apps/venue-node/live.ts";
import { issuePass } from "../../packages/live-protocol/pass.ts";
import {installCampus} from "../campus/preset.mjs";
import {campusFloors} from "../../packages/game-scoring/campus.ts";
import { fail } from "../../apps/api/db.ts";

process.umask(0o077);
const host="127.0.0.1",port=Number(process.env.REHEARSAL_PORT||4517),origin="http://"+host+":"+port;
const scratch=process.argv[2] || mkdtempSync(join(tmpdir(),"nyp-lab-"));
const openFile=join(scratch,"open");
let secret=randomBytes(32).toString("hex");
if(process.argv[2] && process.env.REUSE_STAGE==="1"){
  const [base,key]=readFileSync(openFile,"utf8").trim().split("#");
  if(new URL(base).origin!==origin || !/^[a-f0-9]{64}$/.test(key))throw Error("Different stage session");
  secret=key;
}
let draw;
if(process.argv[2]){
  if(process.stdin.isTTY) throw Error("Supply a read-only ticket snapshot on stdin");
  let input="";
  for await (const chunk of process.stdin.setEncoding("utf8")) input+=chunk;
  draw=await createDraw(JSON.parse(input));
  input="";
  setTimeout(async()=>{const session=draw;draw=undefined;await session.close()},12*3600000).unref();
}
const app=server(origin,origin,origin,false);
app.addHook("onRequest",async (req,reply)=>{
  if(req.headers.host!==host+":"+port) fail(403,"Local only");
  reply.header("Referrer-Policy","no-referrer").header("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
});
const keys=generateKeyPairSync("ed25519",{privateKeyEncoding:{type:"pkcs8",format:"pem"},publicKeyEncoding:{type:"spki",format:"pem"}});
const mediaDirectory=join(scratch,"media");
const campus=await installCampus(mediaDirectory);
const {snapshot}=venue(app,{file:":memory:",publicKey:keys.publicKey,secure:false,mediaDirectory,campusRound:campus});
app.get("/api/v1/config",()=>({local:true,venue:origin,public:origin,admin:origin}));
app.get("/mark.svg",(_,reply)=>reply.type("image/svg+xml").send(readFileSync("public/mark.svg")));
app.get("/admin",(_,reply)=>reply.redirect("/activities"));
function privateDraw(req){
  if(!draw || req.headers.authorization!=="Bearer "+secret) fail(403,"Open the private rehearsal link on this Mac.");
  return draw;
}
app.get("/private-show",async req=>privateDraw(req).read());
app.post("/private-show/run",async req=>{
  const session=privateDraw(req);
  if(req.headers.origin!==origin || !Number.isSafeInteger(req.body?.previous))fail(400,"Reload this stage.");
  return session.start(req.body.previous);
});
const site=process.env.REHEARSAL_SITE || "../show-lab/site";
app.get("/site/:name",(req,reply)=>{
 const name=req.params.name;
 if(!/^[\w-]+\.(js|css)$/.test(name)) fail(404,"Unknown file");
 return reply.type(name.endsWith(".js")?"text/javascript":"text/css").send(readFileSync(join(site,name)));
});
for(const [folder,match,type] of [["fonts",/^[\w-]+\.woff2$/,"font/woff2"],["programme/regular-2027",/^[\w-]+\.(jpg|png)$/,"image/"]]) {
  app.get("/"+folder+"/:file",(req,reply)=>{
    const name=basename(req.params.file);
    if(!match.test(name))fail(404,"Unknown asset");
    return reply.type(type==="image/"?(name.endsWith("jpg")?"image/jpeg":"image/png"):type)
       .header("Cache-Control","private, max-age=86400").send(readFileSync(join("public",folder,name)));
  });
}
const shell='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SSBS 2027 · Private rehearsal</title><link rel="stylesheet" href="/site/style.css"><script type="module" src="/site/show.js"></script></head><body><div id="root"></div></body></html>';
app.get("/",(req,res)=>res.redirect("/activities"+new URL(req.url,origin).search));
for(const route of ["/draw","/activities","/audience","/stage","/control"]) app.get(route,(_,res)=>res.type("text/html").send(shell));
let operator="";
async function post(url,payload,cookie=operator){
 const r=await app.inject({method:"POST",url,headers:{host:host+":"+port,cookie,"Idempotency-Key":randomUUID()},payload});
 if(r.statusCode!==200) throw Error(url+" "+r.statusCode+" "+r.body.slice(0,120));
 return r;
}
app.post("/lab/photo",{ bodyLimit:9*1024*1024 },async (req,reply)=>{
  const response=await app.inject({method:"POST",url:"/live/v1/admin/assets",
    headers:{host:host+":"+port,cookie:operator,"Idempotency-Key":randomUUID()},
    payload:{name:"Campus Hunt",source:"Local rehearsal",data:req.body.data}});
  return reply.code(response.statusCode).send(response.json());
});
app.post("/lab/locations",async ()=>({
  clues:Object.fromEntries(campusFloors.map(level=>[level,campus(level,"en").image])),
  plans:campus("1F","en").plans
}));
app.post("/lab/start",async req=>{
  const {kind,lang,question,a,b,duration}=req.body;
  if(!["ring","columns","dots","geo"].includes(kind)) fail(400,"Unknown activity");
  const level=req.body.level ?? "2F";
  if(kind==="geo" && !campusFloors.includes(level)) fail(400,"Unknown floor");
  const current=snapshot().round;
  if(current && current.state!=="FINISHED") await post("/live/v1/admin/cue",{action:"end_event"});
  const config=kind==="geo"?{campusLevel:level,lang,heading:req.body.heading,photo:req.body.photo}
     :{mode:"poll",format:"single",title:question,choices:[a,b],chart:kind,showLiveCounts:true};
  const round=(await post("/live/v1/admin/rounds",{...config,duration:duration||180})).json();
  await post("/live/v1/admin/cue",{action:"open",id:round.id});
  return snapshot();
});
app.post("/lab/cue",async req=>{
 if(!["pause","resume","lock","reveal","finish"].includes(req.body.action)) fail(400,"Unknown cue");
 await post("/live/v1/admin/cue",{action:req.body.action});
 return snapshot();
});
app.post("/lab/simulate",async req=>{
 const r=snapshot().round;
 if(r?.state!=="OPEN" || r.id!==req.body.id || !r.chart) fail(409,"Open a poll first.");
 const count=[45,59,65][["ring","columns","dots"].indexOf(r.chart)];
 for(let i=0;i<100;i++){
    const pass=issuePass("sample-"+i,"student",keys.privateKey,60000);
    const voter=(await post("/live/v1/join",{pass},"")).headers["set-cookie"].split(";")[0];
    await post("/live/v1/round/"+r.id+"/submit",{value:(i*37)%100<count?0:1},voter);
 }
 return snapshot();
});
app.post("/lab/operator",async(_,reply)=>reply.header("Set-Cookie",operator+"; Path=/; HttpOnly; SameSite=Strict").send({ok:true}));
const pass=issuePass("rehearsal","operator",keys.privateKey,60000);
operator=(await post("/live/v1/admin/session",{pass},"")).headers["set-cookie"].split(";")[0];
await app.listen({host,port});
if(process.argv[2]) writeFileSync(openFile,origin+"/draw?lang=en#"+secret,{mode:0o600});
console.log("Local stage ready",origin);

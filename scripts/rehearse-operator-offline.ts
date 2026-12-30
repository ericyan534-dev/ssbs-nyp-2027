import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer as httpServer, request } from "node:http";
import { createServer as httpsServer } from "node:https";
import type { Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, webkit } from "playwright";
import { frontend, server } from "../apps/api/runtime.ts";
import { venue } from "../apps/venue-node/live.ts";
import { issuePass } from "../packages/live-protocol/pass.ts";
import { sealPack } from "../packages/live-protocol/show-pack.ts";
import { chain, manifestHash, permutation } from "../packages/lottery-verifier/index.ts";

async function listen(service: Server) {
  await new Promise<void>((ok, no) => service.once("error", no).listen(0, "127.0.0.1", ok));
  return (service.address() as {port: number}).port;
}

const scratch = await mkdtemp(join(tmpdir(), "nyp-offline-console-"));
const out = join(process.cwd(), "test-results/offline-operator");
await mkdir(out, { recursive: true });
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
  "-subj", "/CN=localhost", "-keyout", join(scratch,"tls.key"), "-out", join(scratch,"tls.pem")], {stdio: "ignore"});
const keys = generateKeyPairSync("ed25519", {
  privateKeyEncoding: {type: "pkcs8", format: "pem"}, publicKeyEncoding: {type: "spki", format: "pem"}
});
const packKey = randomBytes(32).toString("hex");
const { nonce, beacon } = JSON.parse(await readFile(new URL("../test-fixtures/quicknet-42-draw.json", import.meta.url), "utf8"));
const entries = ["00000001", "00000002"], digest = manifestHash(entries, nonce);
const slots = [
  {id: "live", seq: 1, title: "Auditorium prize", tier: "TOP", mode: "LIVE"},
  {id: "later", seq: 2, title: "Private deferred award", tier: "SPECIAL", mode: "POST_EVENT"},
];
const verifierSha256 = createHash("sha256").update(await readFile("dist/verify-offline.html")).digest("hex");
const numbers = permutation(entries, nonce, beacon.round, beacon.randomness);
const proof = {version: 1, entries, nonce, digest, chain, total: entries.length, round: beacon.round, slots, beacon,
  winners: slots.map((slot,i)=>({id:slot.id,number:numbers[i]}))};
const signed = sealPack({event:"nyp-2027",commitment:digest, verifierSha256, proof,
  slots:[{...slots[0], number:numbers[0], recipient: numbers[0]===entries[0]?"anon-a":"anon-b"}],media:[]},packKey,keys.privateKey);
const pack = sealPack({event:"nyp-2027", commitment:digest, verifierSha256,
  frozen:{version:1, entries, nonce, digest, chain, round: beacon.round, total: entries.length, slots},
  recipients:["anon-a","anon-b"], slots:[slots[0]], media:[]},packKey,keys.privateKey);
const file = (v: unknown) => ({ name:"data.json", mimeType:"application/json", buffer:Buffer.from(JSON.stringify(v)) });

async function rehearsal(browserType: typeof chromium, lang: string) {
  const label = (zh:string,en:string)=>lang==="en"?en:zh;
  let port = 0, online = false, received = 0;
  const upstream = httpServer(async (req,res) => {
    if (!online) { req.socket.destroy(); return; }
    if (req.url === "/api/v1/internal/show-pack") {res.setHeader("Content-Type","application/json"); res.end(JSON.stringify(signed)); return;}
    if (req.url !== "/api/v1/internal/journal") { res.writeHead(404).end(); return; }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const { events } = JSON.parse(Buffer.concat(chunks).toString());
    received = Math.max(received, events.at(-1).seq);
    res.setHeader("Content-Type","application/json");
    res.end(JSON.stringify({cursor: received}));
  });
  const central = "http://127.0.0.1:"+await listen(upstream);
  const tls = httpsServer({key:await readFile(join(scratch,"tls.key")),cert:await readFile(join(scratch,"tls.pem"))}, (req,res)=>{
    const local = request({hostname:"127.0.0.1",port,path:req.url,method:req.method,headers:req.headers}, reply=>{
      res.writeHead(reply.statusCode!,reply.headers); reply.pipe(res);
    });
    local.on("error",()=>res.destroy());res.on("close",()=>local.destroy());req.pipe(local);
  });
  const origin = "https://127.0.0.1:"+await listen(tls);
  async function start() {
    const app = server(central, central, origin, true);
    venue(app, {file: join(scratch,browserType.name()+".sqlite"), publicKey:keys.publicKey,
      secure:true, packKey, central, bridgeToken:"disposable-rehearsal", mediaDirectory:join(scratch,"media-"+browserType.name())});
    app.get("/api/v1/config",()=>({ public:central,admin:central,venue:origin,edge:true,local:false }));
    frontend(app,process.env.NYP_STAFF_QA_DIST || undefined);
    const address=await app.listen({port:0,host:"127.0.0.1"});
    port=Number(new URL(address).port);
    return app;
  }
  let app = await start();
  const profile = join(scratch,browserType.name()+"-browser");
  const external = new Set<string>();
  async function launch() {
    const ctx = await browserType.launchPersistentContext(profile, {headless:true,ignoreHTTPSErrors:true,
      serviceWorkers:"block",viewport:{width:1440,height:900}});
    await ctx.route("**/*",route=>{
      if(new URL(route.request().url()).origin===origin)return route.continue();
      external.add(new URL(route.request().url()).origin);return route.abort("internetdisconnected");
    });
    return ctx;
  }
  let ctx = await launch();
  const state = async ()=>(await app.inject("/live/v1/state")).json();
  try {
    const pass=issuePass("caller","operator",keys.privateKey,30000);
    const invalid=await app.inject({method:"POST",url:"/live/v1/admin/session",payload:{pass:issuePass("buyer","student",keys.privateKey,30000)}});
    assert.equal(invalid.statusCode,403);
    let desk=await ctx.newPage();
    await desk.goto(origin+"/control?lang="+lang+"#pass="+encodeURIComponent(pass));
    await desk.locator(".host-head summary").waitFor();
    assert.equal(new URL(desk.url()).hash,"");
    await desk.locator(".host-head summary").click();
    await desk.getByRole("button",{name:label("完整导播台","Full controls")}).click();
    await desk.locator(".venue-readiness").waitFor();
    const cookie=(await ctx.cookies(origin)).find(c=>c.name==="nyp_operator")!;
    assert(cookie.httpOnly && cookie.secure && cookie.sameSite==="Strict" && cookie.expires*1000>Date.now()+11*3600000);
    assert.equal((await app.inject({method:"POST",url:"/live/v1/admin/session",payload:{pass}})).statusCode,403);
    const publicDisplay = await ctx.newPage();
    let publicWrites = 0;
    await publicDisplay.route(origin+"/live/v1/telemetry", route => {
      if (route.request().method() !== "GET") publicWrites++;
      return route.fulfill({status:403,contentType:"application/json",body:'{"error":"Read-only mirror"}'});
    });
    const denied = publicDisplay.waitForResponse(response=>response.url().endsWith("/telemetry")&&response.status()===403);
    await publicDisplay.goto(origin+"/stage?lang="+lang);
    await denied;
    await publicDisplay.locator(".show-screen").waitFor();
    // The first FPS sample finishes after 1.1 seconds. An ordinary audience connection remains read-only.
    await publicDisplay.waitForTimeout(1500);
    assert.equal(publicWrites,0);
    await ctx.close(); await app.close();
    app=await start(); ctx=await launch(); desk=await ctx.newPage(); desk.on("dialog",d=>d.accept());
    await desk.goto(origin+"/control?lang="+lang+"#monitor");
    await desk.locator(".venue-readiness summary").click();
    const mediaUrls: string[] = [];
    for (const [name,path] of [["Rehearsal pin","gala-pin.webp"],["Rehearsal plan","campus-demo.svg"]]) {
      const data = (await readFile(new URL("../test-fixtures/"+path,import.meta.url))).toString("base64");
      const stored = await app.inject({method:"POST",url:"/live/v1/admin/assets",headers:{cookie:cookie.name+"="+cookie.value},
        payload:{name,source:"Rehearsal fixture",data}});
      assert.equal(stored.statusCode,200,stored.body);
      mediaUrls.push(stored.json().url);
    }
    const projection=await ctx.newPage();
    await projection.route(origin+mediaUrls[0],route=>route.fulfill({
      status:200,contentType:"image/webp",body:Buffer.from("Deliberately corrupt rehearsal image")
    }));
    await projection.goto(origin+"/stage?lang="+lang);
    const preload=desk.locator(".projector-readiness");
    await preload.getByText(label("部分素材未缓存","Some media is missing"),{exact:true}).waitFor();
    await preload.getByText(label("已缓存 1 / 2","1 / 2 cached"),{exact:true}).waitFor();
    await preload.getByText(/Rehearsal pin/).waitFor();
    await preload.screenshot({path:join(out,browserType.name()+"-projector-cache-retry.png")});
    await projection.unroute(origin+mediaUrls[0]);
    await preload.getByText(label("已缓存 2 / 2","2 / 2 cached"),{exact:true}).waitFor({timeout:20000});
    const locallySaved = await projection.evaluate(async(urls)=>{
      const cache=await caches.open("nyp-stage-media");
      const checks=await Promise.all(urls.map(async url=>{
        const response=await cache.match(url);
        if(!response)return false;
        const digest=await crypto.subtle.digest("SHA-256",await response.arrayBuffer());
        return new Uint8Array(digest).every((byte,i)=>byte===parseInt(url.slice(7+2*i,9+2*i),16));
      }));
      return checks.every(Boolean);
    },mediaUrls);
    assert(locallySaved);
    await preload.screenshot({path:join(out,browserType.name()+"-projector-cache-verified.png")});
    await desk.getByRole("button",{name:label("节目单","Programme"),exact:true}).click();
    await desk.getByLabel(label("节目题目","Question"),{exact:true}).fill("Local poll in the auditorium");
    await desk.getByLabel(label("选项（每行一个）","Options (one per line)")).fill("Brass\nStrings");
    await desk.getByRole("button",{name:label("加入节目单","Add to programme")}).click();
    await desk.getByRole("button",{name:label("开始播出","Go live")}).click();
    await projection.getByText("Local poll in the auditorium",{exact:true}).waitFor();
    const current=(await state()).round.id;
    const guest=(await app.inject({method:"POST",url:"/live/v1/join",payload:{}})).cookies[0];
    const submitted=await app.inject({method:"POST",url:"/live/v1/round/"+current+"/submit",
      headers:{cookie:guest.name+"="+guest.value,"idempotency-key":"isolated-guest-vote"},payload:{value:0}});
    assert.equal(submitted.statusCode,200);
    for (const [zh,en] of [["暂停计时","Pause timer"],["恢复计时","Resume timer"],["截止作答","Close answers"],["揭晓结果","Reveal result"]]) {
      await desk.getByRole("button",{name:label(zh,en),exact:true}).click();
    }
    await desk.getByRole("button",{name:label("结束节目","End round"),exact:true}).waitFor();
    const round=(await state()).round;
    assert.equal(round.state,"REVEALED"); assert.equal(round.count,1);
    await desk.getByRole("button",{name:label("结束节目","End round"),exact:true}).click();
    await desk.getByRole("button",{name:label("检查现场开奖","Check local prize draw")}).click();
    await desk.locator('input[name="file"]').setInputFiles(file(pack));
    await desk.getByRole("button",{name:label("验证并导入","Verify and import")}).click();
    await desk.locator('input[name="beacon"]').waitFor();
    assert.equal(await desk.getByText("Private deferred award").count(),0);
    await desk.locator('input[name="beacon"]').setInputFiles(file({...beacon,round:41}));
    await desk.locator(".local-beacon button").click();
    await desk.getByRole("alert").filter({hasText:/42/}).waitFor();
    await desk.locator('input[name="beacon"]').setInputFiles(file({...beacon,signature:"00".repeat(48)}));
    const rejection=desk.waitForResponse(r=>r.url().endsWith("/live/v1/admin/beacon"));
    await desk.locator(".local-beacon button").click();
    assert.equal((await rejection).status(),409);
    await desk.locator('input[name="beacon"]').setInputFiles(file(beacon));
    await desk.locator(".local-beacon button").click();
    await desk.getByText("Auditorium prize",{exact:true}).waitFor();
    assert.equal((await state()).award,null);
    await desk.screenshot({path:join(out,browserType.name()+"-console.png"),fullPage:true});
    await desk.getByRole("button",{name:label("揭晓奖项","Reveal prize")}).click();
    await projection.getByText(/^0000000[12]$/).waitFor();
    assert.equal(await projection.getByText("Private deferred award").count(),0);
    await projection.screenshot({path:join(out,browserType.name()+"-projection.png")});
    // The WAN is still down; reopening the console and the local process preserved both cue and authorisation.
    await ctx.close(); await app.close();app=await start();ctx=await launch();desk=await ctx.newPage();
    await desk.goto(origin+"/control?lang="+lang+"#monitor");await desk.locator(".venue-readiness summary").click();
    assert((await state()).award.number);
    await desk.getByText(label("已在本地验证，可应急揭晓","Verified locally for contingency reveals")).waitFor();
    const activeScreen=await ctx.newPage();
    await activeScreen.goto(origin+"/stage?lang="+lang);
    if (browserType.name()==="chromium") {
      await desk.locator(".projector-readiness").getByText(label("已缓存 2 / 2","2 / 2 cached"),{exact:true}).waitFor();
      await activeScreen.close();
      await desk.locator(".projector-readiness").getByText(label("投影未报告","Projector stopped reporting"),{exact:true}).waitFor({timeout:90000});
      await desk.locator(".projector-readiness").screenshot({path:join(out,"chromium-projector-stale.png")});
      console.log("PASS closed projection browser marked stale after 75 seconds.");
      // A fresh node has no projector claim until the current machine verifies its own cache.
      await ctx.close();await app.close();app=await start();ctx=await launch();desk=await ctx.newPage();
      await desk.goto(origin+"/control?lang="+lang+"#monitor");await desk.locator(".venue-readiness summary").click();
      const recoveredProjection=await ctx.newPage();
      await recoveredProjection.goto(origin+"/stage?lang="+lang);
    }
    online=true;
    await desk.getByText(label("最近同步已确认","Last batch acknowledged")).waitFor({timeout:15000});
    await desk.getByText(label("开场检查已通过","Doors checklist complete")).waitFor({timeout:15000});
    assert(received>0 && external.size===0, "The local rehearsal should need only the venue origin");
    desk.on("dialog",d=>d.accept());await desk.getByRole("button",{name:label("退出本机","Sign out locally")}).click();
    await desk.getByText(label("现场通行证","Venue pass"),{exact:true}).waitFor();
    assert.equal((await app.inject({url:"/live/v1/admin/state",headers:{cookie:cookie.name+"="+cookie.value}})).statusCode,401);
    console.log("PASS",browserType.name(),lang,"private pass, browser/node restart without WAN, local poll, vote, pause/resume, result, frozen pack, signature checks, local award on projector, ordered sync after reconnect, sign-out.");
  } finally {
    await ctx.close(); await app.close();tls.closeAllConnections();tls.close();upstream.closeAllConnections();upstream.close();
  }
}
try { await rehearsal(chromium, "en"); await rehearsal(webkit,"zh-CN"); }
finally { await rm(scratch,{recursive:true,force:true}); }

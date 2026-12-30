import assert from "node:assert/strict";
import {randomUUID,generateKeyPairSync} from "node:crypto";
import {mkdtemp,rm} from "node:fs/promises";
import http from "node:http";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {setTimeout as pause} from "node:timers/promises";
import {server} from "../../apps/api/runtime.ts";
import {venue} from "../../apps/venue-node/live.ts";
import {issuePass} from "../../packages/live-protocol/pass.ts";
import {installCampus} from "../campus/preset.mjs";
import {campusFloors} from "../../packages/game-scoring/campus.ts";
import {floorCredit} from "../../packages/game-scoring/floors.ts";
import {wave,count,summary} from "./metrics.mjs";

const dir=await mkdtemp(join(tmpdir(),"ssbs-load-"));
const keys=generateKeyPairSync("ed25519",{privateKeyEncoding:{type:"pkcs8",format:"pem"},publicKeyEncoding:{type:"spki",format:"pem"}});
const app=server("http://localhost","http://localhost","http://localhost",false);
const campusRound=await installCampus(dir);
venue(app,{file:join(dir,"venue.sqlite"),secure:false,mediaDirectory:dir,publicKey:keys.publicKey,campusRound});
const base=await app.listen({host:"127.0.0.1",port:0});
const clients=Array.from({length:count},()=>({}));
const duration=Number(process.env.SOAK_SECONDS||60);
const get=async(route,cookie="",body,expected=200,key=randomUUID())=>{
 const r=await fetch(base+"/live/v1/"+route,{method:body?"POST":"GET",body:body?JSON.stringify(body):undefined,headers:{cookie,...(body?{"content-type":"application/json","idempotency-key":key}:{})},signal:AbortSignal.timeout(15000)});
 const content=await r.text();
 assert.equal(r.status,expected,route+" "+r.status+" "+content.slice(0,120));
 return {cookie:r.headers.get("set-cookie")?.split(";")[0],data:JSON.parse(content)};
};
let delivery;
const watch=(i,again=false)=>new Promise((resolve,reject)=>{
 const c=clients[i];c.sse?.destroy();
 const start=performance.now();
 const req=http.get(base+"/live/v1/events",{agent:false,headers:again?{"last-event-id":String(c.snap.seq)}:{}},r=>{
   assert.equal(r.statusCode,200);
   let text="";
   r.setEncoding("utf8");
   r.on("data",chunk=>{
     text+=chunk;let end;
     while((end=text.indexOf("\n\n"))!==-1){
       const line=text.slice(0,end).split("\n").find(x=>x.startsWith("data: "));
       text=text.slice(end+2);
       if(!line)continue;
       c.snap=JSON.parse(line.slice(6));
       if(c.snap.round?.mode==="geo")assert(!("image" in c.snap.round));
       resolve(performance.now()-start);
       if(delivery&&delivery.match(c.snap)&&!delivery.seen.has(i))delivery.seen.set(i,performance.now()-delivery.start);
     }
   });
 });
 req.on("error",reject);c.sse=req;
});
try{
 const op=(await get("admin/session","",{pass:issuePass("qa","operator",keys.privateKey,3600000)})).cookie;
 const cue=(action,id,extra={})=>get("admin/cue",op,{action,id,...extra});
 async function broadcast(action,id,match){
   delivery={seen:new Map(),start:performance.now(),match};
   await cue(action,id);
   for(let j=0;delivery.seen.size!==count&&j<300;j++)await pause(20);
   assert.equal(delivery.seen.size,count,action);
   summary("SSE "+action,[...delivery.seen.values()]);delivery=null;
 }
 await wave("guest join (one IP)",async i=>{
   const r=await get("join","",{});clients[i].cookie=r.cookie;clients[i].id=r.data.audienceId;
 });
 assert.equal(new Set(clients.map(c=>c.id)).size,count);
 await wave("SSE subscribe",i=>watch(i));
 await cue("start_event");
 let id;
 const submit=(i,value,key,expected=200)=>get("round/"+id+"/submit",clients[i].cookie,{value},expected,key);
 const open=async config=>{
  id=(await get("admin/rounds",op,{duration:1800,title:"QA",...config})).data.id;
  await broadcast("open",id,s=>s.round?.id===id&&s.round.state==="OPEN");
  assert(clients.every(c=>c.snap.audienceLocked));
 };
 const reveal=async()=>{
   await cue("lock");
   await submit(0,0,undefined,409);
   await broadcast("reveal",id,s=>s.round?.id===id&&s.round.state==="REVEALED");
   const s=await get("state");assert.equal(s.data.round.count,count);
   return s.data.round.result;
 };
 for(const level of campusFloors){
   const key=campusRound(level,"en");
   await open({campusLevel:level,heading:.2,lang:"en"});
   const stage=(await get("state?view=stage")).data.round;
   assert.equal(stage.image,key.image);
   assert(!("floor" in stage)&&!("x" in stage));
   await wave("map "+level,async i=>{
     const r=await fetch(base+(i%2?key.plans:key.views)[level]);
     assert.equal(r.status,200);assert((await r.arrayBuffer()).byteLength>5000);
   });
   const target=i=>campusFloors[i%6];
   await wave("pin "+level,i=>submit(i,{x:0,y:0,floor:level}));
   await cue("pause");await submit(1,{x:1,y:1,floor:level},undefined,409);await cue("resume");
   await wave("move pin "+level,async i=>{
     const answer={x:key.x,y:key.y,floor:target(i)},seq=randomUUID();
     const r=await submit(i,answer,seq);
     assert.equal(r.data.status,"ACCEPTED");
     if(i%5===0)assert.deepEqual((await submit(i,answer,seq)).data,r.data);
   });
   if(level==="3F")await wave("reconnect all",i=>watch(i,true));
   const result=await reveal();
   assert.equal(result.points.length,clients.filter((_,i)=>target(i)===level).length);
   assert.equal(result.otherFloors,count-result.points.length);
   await wave("own score "+level,async i=>{
     const v=(await get("me",clients[i].cookie)).data.vote;
     assert.equal(v.score,Math.round(5000*floorCredit(target(i),level)));assert.equal(v.distance,0);
   });
   await cue("finish");
 }
 await open({mode:"poll",choices:["A","B"],showLiveCounts:true});
 const times=[],last=new Map(),start=performance.now();
 let n=0;
 while(performance.now()-start<duration*1000){
   const cycle=performance.now();
   const tasks=Array.from({length:25},async()=>{
    const i=n++%count,v=(Math.floor((n-1)/count)+i)%2;
    last.set(i,v);const t=performance.now();
    await submit(i,v);times.push(performance.now()-t);
   });
   if(n%200===0)tasks.push(get("admin/state",op));
   if(n%100===0)tasks.push(get("state?view=stage"));
   if(n%300===0)tasks.push(...clients.slice(0,60).map(c=>get("me",c.cookie)));
   await Promise.all(tasks);
   await pause(Math.max(0,125-performance.now()+cycle));
 }
 summary("sustained poll "+duration+"s",times);
 const ones=[...last.values()].reduce((a,b)=>a+b,0);
 assert.deepEqual((await reveal()).counts,[count-ones,ones]);await cue("finish");
 const tests=[
   [{mode:"poll",format:"multiple",choices:["a","b","c"]},i=>[0,1+i%2]],
   [{mode:"poll",format:"numeric",min:0,max:count},i=>i],
   [{mode:"poll",format:"ranking",choices:["a","b","c"]},i=>i%2?[2,1,0]:[1,0,2]],
   [{mode:"ai",answer:1,explanation:"Fixture",source:"Fixture"},i=>i%2],
   [{mode:"wrapped",choices:["a","b"],fact:"Fixture",source:"Fixture"},i=>i%2],
   [{mode:"danmu"},i=>"NYP "+i],
   [{mode:"poll",format:"word"},i=>"New Year "+i],
 ];
 await cue("set-capacity",undefined,{capacity:count+10});
 for(const [config,choose] of tests){
   await open(config);
   if(config.format==="word"){await submit(0,choose(0),undefined,429);await pause(15500);}
   await wave(config.format||config.mode,async i=>{
     const data=(await submit(i,choose(i))).data;
     assert.equal(data.status,config.mode==="danmu"||config.format==="word"?"PENDING":"ACCEPTED");
   });
   const r=await reveal();
   if(config.format==="numeric")assert.equal(r.median,(count-1)/2);
   await cue("finish");
 }
 await cue("end_event");
 await broadcast("slate",undefined,s=>s.scene==="slate");
 console.log("Finished all venue checks");
}finally{
 for(const c of clients)c.sse?.destroy();
 await app.close();
 await rm(dir,{force:true,recursive:true});
}

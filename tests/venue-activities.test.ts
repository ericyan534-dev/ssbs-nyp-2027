import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,randomUUID} from "node:crypto";
import {venue} from "../apps/venue-node/live.ts";
import {server} from "../apps/api/runtime.ts";
import {issuePass} from "../packages/live-protocol/pass.ts";

async function prepare(t:any){
  const app=server("http://localhost","http://localhost","http://localhost",false);
  const keys=generateKeyPairSync("ed25519",{privateKeyEncoding:{type:"pkcs8",format:"pem"},publicKeyEncoding:{type:"spki",format:"pem"}});
  venue(app,{file:":memory:",secure:false,publicKey:keys.publicKey});
  t.after(()=>app.close());
  async function call(url:string,payload?:any,cookie="",status=200,key=randomUUID()){
    const res=await app.inject({method:payload?"POST":"GET",url:"/live/v1/"+url,payload,headers:{cookie,"Idempotency-Key":key}});
    assert.equal(res.statusCode,status,res.body.slice(0,180));
    return {data:res.json(),cookie:String(res.headers["set-cookie"]).split(";")[0]};
  }
  const operator=(await call("admin/session",{pass:issuePass("host","operator",keys.privateKey,60000)})).cookie;
  const student=(await call("join",{})).cookie;
  const cue=(action:string,id?:string)=>call("admin/cue",{action,id},operator);
  const open=async (config:any)=>{
    const {data:{id}}=await call("admin/rounds",config,operator);
    await cue("open",id);
    return (value:any,status=200,key?:ReturnType<typeof randomUUID>)=>call("round/"+id+"/submit",{value},student,status,key);
  };
  return {call,operator,student,cue,open,state:async()=>(await call("state")).data.round};
}
test("Only the revealed venue result exposes the answer floor. Wrong floors do not overlay the correct plan.",async t=>{
  const {call,operator,student,cue,open,state}=await prepare(t);
  const gym="/media/"+"c".repeat(64)+".webp", main="/media/"+"b".repeat(64)+".webp";
  const geo={mode:"geo",title:"Room",width:130,height:70,x:.41,y:.3,plans:{"3F":main,Gym:gym},floor:"3F",image:"/media/clue.webp"};
  await call("admin/rounds",{...geo,floor:"5F"},operator,400);
  const vote=await open(geo);
  const before=await state();
  assert.deepEqual(before.plans,geo.plans);
  for(const key of ["floor","map","x","y","image"]) assert(!(key in before));
  assert.equal((await call("state?view=stage")).data.round.image,geo.image);
  assert.deepEqual((await call("media")).data.urls,[main,gym]);
  await vote({x:.41,y:.3},400);
  await vote({x:.41,y:.3,floor:"1F"},400);
  await vote({x:.41,y:.3,floor:"Gym",unwanted:"field"});
  const personal=(await call("me",undefined,student)).data.vote;
  assert(!("score" in personal));
  assert(!("unwanted" in JSON.parse(personal.value)));
  await cue("lock");
  assert.deepEqual((await state()).result,{});
  await cue("reveal");
  const {result}=await state();
  assert.equal(result.floor,"3F");
  assert.equal(result.points.length,0);
  assert.equal(result.otherFloors,1);
  const scored=(await call("me",undefined,student)).data.vote;
  assert.equal(scored.score,0);
  assert.equal(scored.distance,null);
  await cue("finish");
  const legacy=await open({...geo,plans:undefined,floor:undefined,map:main});
  await legacy({x:.41,y:.3});await cue("lock");await cue("reveal");
  assert.equal((await call("me",undefined,student)).data.vote.score,5000);
});
test("A nearby floor earns partial credit only after reveal and never overlays the right floor",async t=>{
  const {student,call,cue,open,state}=await prepare(t);
  const vote=await open({mode:"geo",title:"Photo",width:112,height:68,x:.5,y:.5,
    plans:{B1:"/media/b.webp","1F":"/media/1.webp","3F":"/media/3.webp"},
    floor:"1F",image:"/media/photo.webp"});
  await vote({floor:"B1",x:.5,y:.5,credit:1,score:5000});
  await cue("lock");
  const locked=(await call("me",undefined,student)).data.vote;
  assert(!("score" in locked || "distance" in locked));
  assert(!("image" in await state()));
  await cue("reveal");
  const personal=(await call("me",undefined,student)).data.vote;
  assert.equal(personal.distance,0);
  assert.equal(personal.score,1000);
  const {result}=await state();
  assert.deepEqual(result.points,[]);
  assert.equal(result.otherFloors,1);
  assert.equal(result.leaders[0].score,1000);
});
test("Two-option poll counts changes once and respects hidden totals and closing",async t=>{
 const {state,open,cue}=await prepare(t);
 for(const chart of ["ring","columns","dots"]){
  const vote=await open({mode:"poll",title:"Choose",choices:["A","B"],chart,showLiveCounts:true,hideCount:chart==="dots"});
  const key=randomUUID();
  await vote(0,200,key);await vote(0,200,key);await vote(1,409,key);await vote(1);
  const current=await state();
  assert.equal(current.chart,chart);
  if(chart==="dots"){assert.equal(current.count,null);assert.deepEqual(current.result,{})}
  else{assert.equal(current.count,1);assert.deepEqual(current.result.counts,[0,1])}
  await cue("pause");await vote(0,409);await cue("resume");await cue("lock");await vote(0,409);
  await cue("reveal");assert.deepEqual((await state()).result.counts,[0,1]);await cue("finish");
 }
});

test("Delayed host actions cannot close the next activity",async t=>{
  const {operator,open,call,state,cue}=await prepare(t);
  const poll={mode:"poll",title:"Pick a colour",choices:["Blue","Green"]};
  await open(poll);
  const roundId=(await state()).id;
  await cue("lock");await cue("reveal");await cue("finish");
  await open(poll);
  await call("admin/cue",{action:"lock",roundId},operator,409);
  assert.equal((await state()).state,"OPEN");
});

test("Campus panos keep the camera and score private, and preload both map styles",async t=>{
  const {call,state,operator,student,open,cue}=await prepare(t);
  const url=(n:number)=>"/media/"+n.toString(16).padStart(64,"0")+".webp";
  const floorSet=["B1","1F","2F","3F","4F","5F"];
  const maps=(offset:number)=>Object.fromEntries(floorSet.map((level,i)=>[level,url(i+offset)]));
  const round={mode:"geo",title:"Where?",panorama:true,floor:"3F",width:112,height:68,x:.5,y:.5,
    maxDistance:90,plans:maps(1),views:maps(7),image:url(13),heading:.32};
  await call("admin/rounds",{...round,heading:1.1},operator,400);
  await call("admin/rounds",{...round,maxDistance:0},operator,400);
  await call("admin/rounds",{...round,views:{"3F":url(1)}},operator,400);
  const vote=await open(round);
  const before=await state();
  for(const k of ["x","y","floor","maxDistance","image","heading"])assert(!(k in before));
  const stage=(await call("state?view=stage")).data.round;
  assert.equal(stage.image,round.image);
  assert.equal(stage.heading,round.heading);
  for(const k of ["x","y","floor","maxDistance"])assert(!(k in stage));
  assert.equal((await call("media")).data.urls.length,13);
  await vote({floor:"3F",x:.5+9/112,y:.5,score:5000});
  await cue("lock");
  assert.deepEqual((await state()).result,{});
  await cue("reveal");
  const personal=(await call("me",undefined,student)).data.vote;
  assert.equal(personal.score,1839);
  assert(Math.abs(personal.distance-9)<1e-8);
});

import {server,frontend} from "../../apps/api/runtime.ts";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {wave,count} from "./metrics.mjs";
import assert from "node:assert/strict";
import {request,Agent} from "node:http";
const root=process.argv[2],slug=process.argv[3];
assert(/^hunt-[0-9a-f]{24}$/.test(slug));
const host="https://ssbs.app";
const app=server(host,"https://admin.ssbs.app","https://venue.ssbs.app",false);
frontend(app,root);
const base=await app.listen({host:"127.0.0.1",port:0});
const clients=new Agent({maxSockets:360,keepAlive:true});
const html=slug+"/play.html",asset="assets/"+slug;
const files=[html,asset+".js",asset+".css",asset+"-1.webp",asset+"-plan-1F.webp",slug+"/offline.js","fonts/gloock.woff2","mark.svg"];
for(const f of ["B1","1F","2F","3F","4F","5F"])for(const type of ["plan","view"]){
 const file=asset+"-"+type+"-"+f+".webp";
 if(!files.includes(file))files.push(file);
}
files.push(asset+"-2.webp",asset+"-3.webp");
const hash=b=>createHash("sha256").update(b).digest("hex");
const expected=Object.fromEntries(files.map(f=>[f,hash(readFileSync(join(root,f+(/\.(js|css)$/.test(f)&&f.startsWith("assets/")?".br":""))))]));
let requests=0,bytes=0;
const read=f=>new Promise((ok,no)=>{
  const req=request(base+"/"+f,{agent:clients,headers:{"host":"ssbs.app",origin:host,"accept-encoding":"br"}},r=>{
    const h=createHash("sha256");
    r.on("data",b=>{bytes+=b.length;h.update(b)});
    r.on("error",no);
    r.on("end",()=>{
      if(r.statusCode!==200||h.digest("hex")!==expected[f])no(Error("Unexpected response "+f+" "+r.statusCode));
      else{requests++;ok()}
    });
  });
  req.on("error",no);req.setTimeout(30000,()=>req.destroy(Error("timeout")));req.end();
});
try{
 for(let round=0;round<3;round++){
   await wave("practice cold start "+round,async()=>{
     await read(files[0]);await Promise.all(files.slice(1,5).map(read));
   });
   await wave("remaining offline pack "+round,async i=>{
     const rest=files.slice(5);
     for(let j=0;j<rest.length;j++)await read(rest[(j+i)%rest.length]);
   });
 }
 assert.equal(requests,files.length*count*3);
 console.log(JSON.stringify({requests,bytes,verified:files.length}));
}finally{clients.destroy();await app.close()}

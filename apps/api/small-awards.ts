import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {fail, one, rows, type Store} from "./db.ts";
export function smallAwards(app:any,db:Store){
  app.get("/api/v1/draw/small-awards",async(req:any,reply:any)=>{
    const {draw}=await one(db,"SELECT draw FROM event");
    const extra=await rows(db,"SELECT seq,winner FROM small_awards WHERE draw_digest=$1 ORDER BY seq",[draw?.digest||""]);
    if(extra.length!==350)fail(404,"尚未公布");
    const number=(n:number)=>String(n).padStart(8,"0");
    const originalWinners=(await rows(db,"SELECT winner FROM slots WHERE revealed IS NOT NULL ORDER BY seq")).map(s=>number(s.winner));
    if(originalWinners.length!==10)fail(409,"结果未公布");
    const picks=extra.map(s=>({number:number(s.winner),group:s.seq<=210?200:s.seq<=310?100:50}));
    const resultHash=createHash("sha256").update(JSON.stringify(picks)).digest("hex");
    const {entries,nonce,digest,round,beacon:{signature,randomness}}=draw;
    const data={entries,nonce,digest,round,signature,randomness,originalWinners,resultHash};
    if(req.query.code==="python"){
      const code=await readFile("scripts/replay-small-awards.py","utf8");
      return reply.header("Content-Disposition",'attachment; filename="ssbs-small-awards.py"')
        .type("text/plain; charset=utf-8").send(code.replace("__REPLAY_DATA__",JSON.stringify(data)));
    }
    return {...data,groups:[200,100,50],picks};
  });
}

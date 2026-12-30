import {audit, fail, integer, one, rows, type Store} from "./db.ts";
import {numberOf} from "./commerce.ts";
import {freezeTickets} from "./draw.ts";
import {currentRound, roundTime, validSlots} from "../../packages/lottery-verifier/index.ts";
import {isProgramme} from "../../packages/awards/lineup.ts";
import {createHash} from "node:crypto";

// The calling route authenticates the staff member. Only the local operations
// command can supply a reconciled snapshot and pre-stage the event Mac.
type Snapshot = {sha256:string; cutoff:number; tickets:number; buyers:number};
export async function freezePool(db:Store, actor:string, selectedRound:unknown, snapshot?:Snapshot) {
  return db.transaction(async tx=>{
    const event=await one(tx,"SELECT phase,cutoff,policy,draw FROM event WHERE id=1 FOR UPDATE");
    if(event.phase!=="CLOSED" || event.draw) fail(409,"请先结束销售");
    if(await one(tx,"SELECT id FROM orders WHERE status IN ('AWAITING_PAYMENT','REVIEW_REQUIRED','CANCELLING') LIMIT 1"))
      fail(409,"仍有订单需要对账");
    const round=integer(selectedRound,currentRound(Date.now())+2,Number.MAX_SAFE_INTEGER);
    const slots=await rows(tx,"SELECT id,title,tier,mode,seq FROM slots ORDER BY seq");
    if(!validSlots(slots)) fail(409,"请先设置奖项");
    if(event.policy?.length && (event.policy.length!==slots.length || slots.some((s,i)=>
       Object.keys(s).some(k=>event.policy[i][k]!==s[k])))) fail(409,"奖项与已公布的名单不符");
    if(await one(tx,"SELECT 1 FROM slots WHERE winner IS NOT NULL OR revealed IS NOT NULL LIMIT 1"))
      fail(409,"奖项已分配");
    const tickets=(await rows(tx,"SELECT id,user_id FROM entries WHERE eligible"))
      .map(t=>({number:numberOf(t.id),buyer:t.user_id as string}))
      .sort((a,b)=>a.number<b.number?-1:a.number>b.number?1:0);
    if(tickets.length<slots.length)fail(409,"有效抽奖券不足");
    const buyers=new Set(tickets.map(t=>t.buyer)).size;
    const sha256=createHash("sha256").update(tickets.map(t=>t.number+"\n").join("")).digest("hex");
    if(snapshot && (snapshot.sha256!==sha256 || snapshot.tickets!==tickets.length ||
        snapshot.buyers!==buyers || snapshot.cutoff!==Number(event.cutoff) || !isProgramme(slots)))
      fail(409,"清单与对账记录不符");
    const draw=freezeTickets(tickets,round,slots.length);
    if(round<currentRound(Date.now())+2)fail(409,"信标轮次即将到达，请重新选择未来轮次");
    const authority=snapshot?"venue":"central";
    await tx.query("UPDATE event SET phase='FROZEN',draw=$1,policy=$2,reveal_authority=$3 WHERE id=1",
      [JSON.stringify(draw),JSON.stringify(slots),authority]);
    await tx.query("DELETE FROM approvals WHERE action='freeze'");
    const record={digest:draw.digest,total:draw.total,round,roundAt:roundTime(round),authority};
    await audit(tx,actor,"event.freeze",{...record,buyers,sha256,process:snapshot?"owner-directed operations":"single administrator"});
    return {ok:true,...record};
  });
}

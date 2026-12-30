import {awardSlots, breakAfter, isProgramme} from "../../packages/awards/lineup.ts";
import {templateMail} from "./mail-templates.ts";
import {staff} from "./auth.ts";
import {numberOf} from "./commerce.ts";
import {one, rows, fail, type Query, type Store} from "./db.ts";

// One assignment across both acts. Each act releases its own private alerts
// in the same transaction as the opening cue, including on journal replay.
export async function notifyLiveWinners(tx: Query, origin: string, batch:"special"|"grand"|"all", recipients:Set<string>) {
  // Also check the actual account IDs before committing any win or mail.
  const counts = await one(tx, `SELECT count(*) AS total, count(DISTINCT t.user_id) AS buyers
    FROM slots s LEFT JOIN entries t ON t.id=s.winner AND t.eligible`);
  if (counts.total !== counts.buyers) fail(409,"冻结记录核验失败，请检查已存档的摘要");
  const winners = await rows(tx, `SELECT s.id,s.title,s.seq,s.winner,o.profile->>'email' AS email,t.user_id
    FROM slots s LEFT JOIN entries t ON s.winner=t.id
    LEFT JOIN orders o ON t.order_id=o.id AND o.user_id=t.user_id
    WHERE s.mode='LIVE' ORDER BY s.seq`);
  for (const win of winners) {
    if (!win.email || !win.user_id) throw Error("Missing winner delivery details");
    if (batch==="special" && win.seq>breakAfter || batch==="grand" && win.seq<=breakAfter) continue;
    recipients.add(win.user_id);
    await templateMail(tx,"win:"+win.id,win.email,win.user_id,"winner",{
      prize:win.title, number:numberOf(win.winner), link:origin+"/claims"
    });
  }
}

export async function hasInterlude(db: Query, digest: string) {
  return !!await one(db, "SELECT 1 FROM audit WHERE action='event.interlude' AND detail->>'digest'=$1 LIMIT 1", [digest]);
}

// Only the signed-in projector sees the name/class on the current slide.
// No unrevealed assignments, claim codes, email addresses or advance roster.
export function drawShow(app: any, db: Store) {
  app.get("/api/v1/admin/draw-screen", async (req:any) => {
    const viewer=await staff(db,req);
    return db.transaction(async tx => {
      const e=await one(tx,"SELECT phase,policy,reveal_authority,draw->>'digest' AS digest,draw->>'total' AS total,draw->>'round' AS round FROM event FOR SHARE");
      const current=await one(tx,`SELECT s.id,s.seq,s.winner,o.profile->>'realName' AS name,o.profile->>'className' AS room
        FROM slots s JOIN entries t ON t.id=s.winner JOIN orders o ON o.id=t.order_id
        WHERE s.revealed IS NOT NULL ORDER BY s.seq DESC LIMIT 1`);
      const index=current ? current.seq-1 : -1;
      const matches=isProgramme(e.policy?.length?e.policy:await rows(tx,"SELECT id,title,tier,seq,mode FROM slots ORDER BY seq"));
      const interlude=matches && index===breakAfter-1 && await hasInterlude(tx,e.digest);
      const counts=await one(tx,`SELECT count(*)::int AS queued,
        count(delivered)::int AS accepted,
        count(*) FILTER (WHERE delivered IS NULL AND (failure IS NOT NULL OR stopped_at IS NOT NULL))::int AS problems
        FROM outbox WHERE template_kind='winner'`);
      const orders=await one(tx,`SELECT count(*)::int AS unresolved,
        count(*) FILTER (WHERE status='AWAITING_PAYMENT' AND provider='jinshuju')::int AS pending
        FROM orders WHERE status IN ('AWAITING_PAYMENT','REVIEW_REQUIRED','CANCELLING')`);
      const approval=e.phase==="DRAWN" && await one(tx,`SELECT actor, round, expires FROM approvals
        WHERE action=$1 AND expires>$2`,["publish",Date.now()]);
      const total=Number(e.total || (await one(tx,"SELECT count(*) FROM entries WHERE eligible")).count);
      const winner=matches && current && !interlude && current.id===awardSlots[index]?.id
        ? {number:numberOf(current.winner),name:current.name,room:current.room} : undefined;
      return {phase:e.phase,round:Number(e.round), authority:e.reveal_authority, matches, total, ...orders, mail:counts,
        approval:approval?{mine:viewer.id===approval.actor,round:Number(approval.round),expires:Number(approval.expires)}:null,
        freshUntil:Number(viewer.authenticated)+300000,
        index:matches?index:-1, interlude, winner};
    });
  });
}

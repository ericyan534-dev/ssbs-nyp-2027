import {staff,limit} from "./auth.ts";
import {audit,fail,one,rows,type Store} from "./db.ts";
import {merchantPage,isMerchantPaid} from "./jinshuju.ts";

const retry="请等待金数据同步完成后重新核对";
const wait="请在结束销售五分钟后核对未付款订单";

async function closed(db: Parameters<typeof one>[0]) {
  const event=await one(db,"SELECT phase FROM event FOR UPDATE");
  if(event.phase!=="CLOSED")fail(409,"请先结束销售");
  const close=await one(db,"SELECT max(at) AS at FROM audit WHERE action='event.close'");
  if(!close.at || Date.now()-Number(close.at)<300000)fail(409,wait);
}

// Validate the entire form against the recorded ledger. No payment is
// inferred from an amount or a buyer. Missing pages or a new paid submission
// leave all orders untouched for the normal sync worker to reconcile.
export async function closeUnpaid(db:Store,actor:string,read:(cursor?:string)=>Promise<any>) {
  await db.transaction(closed);
  const form=new Map<number,any>();
  let next, pages=0;
  do {
    if(++pages>40)fail(409,retry);
    const page=await read(next);
    if(!page?.data?.length)fail(409,retry);
    for(const row of page.data){
      const serial=row.serial_number;
      if(!Number.isSafeInteger(serial)||form.has(serial))fail(409,retry);
      form.set(serial,row);
    }
    next=page.next;
  } while(next);
  return db.transaction(async tx=>{
    await closed(tx);
    const saved=await rows(tx,`SELECT m.serial,m.trade_state,m.reference,m.txn,m.fen,m.outcome,
      p.order_id,p.fen AS paid_fen FROM merchant_entries m LEFT JOIN payments p
      ON p.provider='jinshuju' AND p.txn=m.txn`);
    if(saved.length!==form.size)fail(409,retry);
    const unpaid=new Map<string,number>();
    const referenced=new Set<string>();
    for(const m of saved){
      const row=form.get(Number(m.serial));
      if(!row || m.trade_state!==row.trade_status)fail(409,retry);
      for(const ref of [m.reference,row.x_field_1,row.field_2])if(ref)referenced.add(String(ref).trim());
      if(isMerchantPaid(row.trade_status)){
        if (!m.order_id || m.reference!==m.order_id || m.outcome!=="ENTRIES_ISSUED" ||
            !m.txn || m.txn!==row.trade_no || Number(m.fen)!==Number(m.paid_fen) ||
            Math.round(Number(row.total_price)*100)!==Number(m.fen)) fail(409,retry);
      }else if(["WAIT_BUYER_PAY","TRADE_CLOSED"].includes(row.trade_status)){
        if(m.reference && ["PENDING","CLOSED"].includes(m.outcome)) unpaid.set(m.reference,row.serial_number);
      }else fail(409,retry);
    }
    const awaiting=await rows(tx,`SELECT o.id,o.request_key,o.hosted_id FROM orders o WHERE
      o.status='AWAITING_PAYMENT' AND o.provider='jinshuju' AND o.paid IS NULL
      AND o.created<$1 AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id)
      AND NOT EXISTS (SELECT 1 FROM entries t WHERE t.order_id=o.id) FOR UPDATE`,[Date.now()-300000]);
    let expired=0;
    for(const o of awaiting){
      const confirmed=o.hosted_id && unpaid.has(o.id) && o.request_key==="merchant-entry:"+unpaid.get(o.id);
      // Older direct orders were created even if no merchant form was submitted.
      const neverSubmitted=!o.hosted_id && !o.request_key.startsWith("merchant-entry:") && !referenced.has(o.id);
      if(!confirmed && !neverSubmitted)continue;
      await tx.query("UPDATE orders SET status='EXPIRED' WHERE id=$1 AND status='AWAITING_PAYMENT'",[o.id]);
      await audit(tx,actor,"order.closed",{id:o.id,reason:confirmed?"merchant-unpaid":"no-submission"});
      expired++;
    }
    return {expired};
  });
}

export function drawReconciliation(app:any,db:Store,file:string){
  app.post("/api/v1/admin/draw-reconcile",async(req:any)=>{
    const user=await staff(db,req);
    if(req.body?.confirm!==true)fail(400,"请检查输入内容");
    await limit(db,"draw:merchant-review",3,3600000);
    return closeUnpaid(db,user.id,cursor=>merchantPage(file,cursor).catch(()=>fail(503,retry)));
  });
}

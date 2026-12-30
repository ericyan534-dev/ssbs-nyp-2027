import { disabledRanges } from "./ticket-eligibility.ts";
import { EventEmitter } from "node:events";
import QRCode from "qrcode";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { session, limit } from "./auth.ts";
import { one, fail, string, type Store } from "./db.ts";
import { hostedLink, merchantPage, reconcileEntry, isMerchantPaid } from "./jinshuju.ts";

export function merchantCashier(app: any, db: Store, file: string, origin: string, hourlyLimit = 100) {
  const paymentPath=(id:string)=>"/api/v1/hosted-checkouts/"+id+"/open";
  // Messaging apps can discard a shared URL's query string. Put the opaque
  // reference in the shared path and add the provider parameter at the last hop.
  app.get("/api/v1/hosted-checkouts/:id/open", async (req:any,reply:any)=>{
    reply.header("Cache-Control","private, no-store").header("Referrer-Policy","no-referrer");
    const id=String(req.params.id);
    if (!/^[a-f0-9]{32}$/.test(id) || !await one(db,"SELECT 1 FROM hosted_checkouts WHERE id=$1",[id]))
      fail(404,"未找到订单");
    const event=await one(db,"SELECT phase,cutoff FROM event WHERE id=1");
    if (event.phase!=="OPEN" || Number(event.cutoff)<=Date.now()) fail(409,"销售已结束");
    return reply.redirect(hostedLink(id));
  });
  app.post("/api/v1/hosted-checkouts", async (req: any) => {
    const user = await session(db, req);
    const key = string(req.headers["idempotency-key"], 100);
    const { email, realName, className } = user.profile;
    if (!email || !realName || !className) fail(422, "请先保存购票资料");
    const link = await db.transaction(async tx => {
      const event = await one(tx,"SELECT phase,cutoff FROM event WHERE id=1 FOR SHARE");
      if (event.phase !== "OPEN" || Number(event.cutoff) <= Date.now()) fail(409,"销售已结束");
      await limit(tx,"checkout:hosted:"+user.id,30,60000);
      const checkout = await one(tx,`INSERT INTO hosted_checkouts(id,user_id,request_key,profile,created)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT(user_id,request_key) DO UPDATE SET request_key=excluded.request_key RETURNING id`,
        [randomUUID().replaceAll("-",""),user.id,key,JSON.stringify(user.profile),Date.now()]);
      return {id: checkout.id, url: new URL(paymentPath(checkout.id),origin).href};
    });
    watch(link.id);
    return link;
  });
  // One merchant request serves every checkout in progress, even if phones suspend
  // SSBS inside WeChat. Reserve capacity for notifications, staff and the recovery sweep.
  const updates=new EventEmitter();
  updates.setMaxListeners(0);
  const watching = new Map<string, number>();
  const notifications = new Map<number, {again: boolean; work: Promise<void>}>();
  const budget = Math.floor((Number.isSafeInteger(hourlyLimit) && hourlyLimit >= 100 ? hourlyLimit : 100) * 0.6);
  let rateLimitedUntil = 0;
  let reads: number[] = [], nextRead = 0, active: Promise<void> | undefined;
  function watch(id: string) {
    if (!watching.has(id)) watching.set(id, Date.now() + 150000);
  }
  let manualReads:number[]=[];
  function refresh(priority=false) {
    const now = Date.now();
    if (active || now < rateLimitedUntil) return active;
    manualReads=manualReads.filter(at=>at>now-3600000);
    const expedite=priority && manualReads.length < Math.floor(budget / 10) && now-(reads.at(-1)||0)>1200;
    if (now < nextRead && !expedite) return;
    for (const [id,expiry] of watching) if (expiry <= now) watching.delete(id);
    if (!watching.size) return;
    reads = reads.filter(at => at > now - 3600000);
    if (reads.length >= (expedite ? budget + Math.floor(budget / 10) : budget)) return;
    if (expedite) manualReads.push(now);
    const spacing = reads.length < budget / 2 ? 0 : reads.length < budget * 0.75 ? 9000 : 30000;
    reads.push(now);
    nextRead = now + Math.max(spacing,3000);
    active = (async () => {
      const page = await merchantPage(file, undefined, undefined, undefined, false, true);
      const confirmed = new Set<string>();
      for (const row of page.data) {
        const id = row.x_field_1;
        if (!watching.has(id) || row.field_2) continue;
        if (isMerchantPaid(row.trade_status)) {
          if (await reconcileEntry(db,row,origin) === "ENTRIES_ISSUED") confirmed.add(id);
        } else if (row.trade_status === "WAIT_BUYER_PAY") nextRead = Math.min(nextRead,now+Math.max(spacing,1200));
      }
      for (const id of confirmed) { watching.delete(id); updates.emit(id); }
    })().catch((error: Error) => {
      if (error.message.includes("429")) rateLimitedUntil = Date.now() + 65000;
      nextRead = Math.max(Date.now()+7000,rateLimitedUntil);
      console.error("Merchant return lookup:", error.message);
    }).finally(() => { active = undefined; });
    return active;
  }
  const ticker = setInterval(()=>void refresh(),500);
  ticker.unref();
  app.addHook("onClose",async () => {clearInterval(ticker); await Promise.all([active,...Array.from(notifications.values(), entry=>entry.work)]);});

  app.post("/api/v1/hosted-checkouts/:id/status", async (req: any, reply: any) => {
    reply.header("Cache-Control", "private, no-store");
    const user = await session(db, req);
    const id = String(req.params.id);
    if (!/^[a-f0-9]{32}$/.test(id) || !await one(db,
      "SELECT 1 FROM hosted_checkouts WHERE id=$1 AND user_id=$2", [id,user.id])) fail(404,"未找到订单");
    await limit(db, "checkout:return:"+user.id, 45, 60000);
    const readOrder = () => one(db, `SELECT o.id,o.status,o.fen,o.entries,${disabledRanges} AS disabled_ranges,
      (SELECT min(id) FROM entries WHERE order_id=o.id) AS first,
      (SELECT max(id) FROM entries WHERE order_id=o.id) AS last
      FROM orders o WHERE o.hosted_id=$1 AND o.user_id=$2
      ORDER BY split_part(o.request_key,':',2)::bigint DESC LIMIT 1`,[id,user.id]);
    let order = await readOrder();
    if (!order || order.status === "AWAITING_PAYMENT") {
      watch(id);
      if (req.body?.prepare === true) void refresh();
      else {
        await refresh(req.body?.priority===true);
        order = await readOrder();
      }
    }
    if (req.body?.wait===true && (!order || order.status==="AWAITING_PAYMENT")) {
      // Wake on settlement even when the buyer's browser has throttled timers.
      let wake!:()=>void;
      const changed=new Promise<void>(resolve=>{wake=resolve;});
      updates.once(id,wake); reply.raw.once("close",wake);
      const timeout=setTimeout(wake,8000); timeout.unref();
      try {
        order=await readOrder();
        if ((!order || order.status==="AWAITING_PAYMENT") && !reply.raw.destroyed) {
          await changed; order=await readOrder();
        }
      } finally {
        clearTimeout(timeout); updates.removeListener(id,wake); reply.raw.removeListener("close",wake);
      }
    }
    if (order?.first && order.last && (order.status === "ENTRIES_ISSUED" || order.disabled_ranges.length))
      return {state:"issued", id:order.id, fen:order.fen, count:order.entries, first:order.first, last:order.last, ...(order.disabled_ranges.length ? {disabled_ranges:order.disabled_ranges, downloadable:order.status==="ENTRIES_ISSUED"} : {})};
    return {state:order?.status === "EXPIRED" ? "closed" : order?.status === "REVIEW_REQUIRED" ? "review" : "pending"};
  });

  app.get("/api/v1/hosted-checkouts/:id/qr", async (req:any, reply:any) => {
    const user=await session(db,req), id=String(req.params.id);
    if (!/^[a-f0-9]{32}$/.test(id) || !await one(db,"SELECT 1 FROM hosted_checkouts WHERE id=$1 AND user_id=$2",[id,user.id])) fail(404,"未找到订单");
    return reply.header("Cache-Control","private, no-store").type("image/png")
      .send(await QRCode.toBuffer(new URL(paymentPath(id),origin).href,{width:224,margin:4,color:{dark:"#153b31",light:"#ffffff"}}));
  });
  // A provider notification is a wake-up. Only the authenticated merchant API
  // determines whether the payment settled and who receives the tickets.
  app.post("/api/v1/payments/jinshuju/notify/:key", async (req:any,reply:any) => {
    const raw=String(req.params.key);
    if (!/^[a-f0-9]{64}$/.test(raw)) fail(404,"未找到订单");
    const token=(await readFile(file,"utf8")).trim();
    const key=createHmac("sha256",token).update("ssbs/jinshuju/A8pgGO/notify/v1").digest();
    if (!timingSafeEqual(Buffer.from(raw,"hex"),key)) fail(404,"未找到订单");
    const serial=req.body?.entry?.serial_number;
    if (req.body?.form === "A8pgGO" && Number.isSafeInteger(serial) && serial > 0) {
      const pending=notifications.get(serial);
      if (pending) pending.again=true;
      else {
        // A new notification during a read may describe a later payment state.
        // Read once more after that request, coalescing any duplicate deliveries.
        const task={again:false,work:Promise.resolve()};
        notifications.set(serial,task);
        task.work=(async () => {
          do {
            task.again=false;
            try {
              const page=await merchantPage(file,undefined,undefined,serial);
              const row=page.data.find((entry:any)=>entry.serial_number===serial);
              if (!row) continue;
              const outcome=await reconcileEntry(db,row,origin);
              const ref=row.x_field_1;
              if (typeof ref==="string" && /^[a-f0-9]{32}$/.test(ref) && !row.field_2) {
                if (outcome==="PENDING") watch(ref);
                else { watching.delete(ref); updates.emit(ref); }
              }
            } catch (error) {
              console.error("Merchant notification lookup deferred",serial);
            }
          } while(task.again);
        })().finally(()=>notifications.delete(serial));
      }
    }
    return reply.code(204).send();
  });
  // Bookmarks and older clients may still open a previously quoted SSBS order.
  app.get("/api/v1/orders/:id/cashier", async (req:any, reply:any) => {
    const user = await session(db,req);
    const order = await one(db,`SELECT o.status,o.request_key,e.phase,e.cutoff FROM orders o JOIN event e ON e.id=1
      WHERE o.id=$1 AND o.user_id=$2 AND o.provider='jinshuju'`,[req.params.id,user.id]);
    if (!order) fail(404,"未找到订单");
    if (order.status !== "AWAITING_PAYMENT" || order.request_key.startsWith("merchant-entry:")) return reply.redirect("/tickets");
    if (order.phase !== "OPEN" || Number(order.cutoff)<=Date.now()) fail(409,"销售已结束");
    return reply.redirect(hostedLink(req.params.id));
  });
}

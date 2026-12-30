import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { audit, one, type Store } from "./db.ts";
import { settle } from "./commerce.ts";

const endpoint = "https://jinshuju.net/api/v1/forms/A8pgGO/entries";
export const hostedForm = "https://lwnrdxvp.jsjform.com/f/A8pgGO";
const fields = "serial_number,updated_at,total_price,preferential_price,trade_no,trade_status,payment_method,field_1,field_2,x_field_1";
const products = [
  { id: "one", name: "Single", fen: 990, entries: 1 },
  { id: "five", name: "Multiple", fen: 3990, entries: 5 },
  { id: "regular-1", name: "1 张 / 1 ticket", fen: 1190, entries: 1 },
  { id: "regular-6", name: "6 张 / 6 tickets", fen: 4990, entries: 6 },
  { id: "regular-16", name: "16 张 / 16 tickets", fen: 12800, entries: 16 },
  { id: "regular-42", name: "42 张 / 42 tickets", fen: 32800, entries: 42 },
  { id: "regular-88", name: "88 张 / 88 tickets", fen: 64800, entries: 88 },
];
export function hostedProduct(id: string, fen: number, entries: number, quantity = 1) {
  return products.find(p => p.id === id && p.fen * quantity === fen && p.entries * quantity === entries);
}
export function hostedLink(reference: string) {
  const url = new URL(hostedForm);
  url.searchParams.set("x_field_1",reference);
  return url.href;
}

function basket(items: any, fen: number) {
  if (!Array.isArray(items) || !items.length || items.length > products.length) return null;
  let total = 0, entries = 0, quantity = 0;
  const lines = new Map<string,string>();
  for (const item of items) {
    const product = products.find(p => p.name === item?.name);
    if (!product || cents(item.price) !== product.fen || lines.has(product.id) ||
        !Number.isSafeInteger(item.number) || item.number < 1 || item.number > 1000) return null;
    lines.set(product.id, product.name + " × " + item.number);
    quantity += item.number;
    entries += product.entries * item.number;
    total += product.fen * item.number;
  }
  if (total !== fen) return null;
  return {entries, quantity, id:lines.size === 1 ? [...lines.keys()][0] : "mixed", name:[...lines.values()].join(" + ")};
}

function cents(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return NaN;
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(String(value));
  return match ? Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0")) : NaN;
}
export async function merchantPage(tokenFile: string, cursor?: string, reference?: string, serial?: number, linked = false, newest = false) {
  const url = new URL(serial ? endpoint + "/" + serial : endpoint);
  url.searchParams.set("fields", fields);
  url.searchParams.set("limit", "50");
  if (newest) url.searchParams.set("sort", JSON.stringify([{api_code:"serial_number",order:"desc"}]));
  if (cursor) url.searchParams.set("next", cursor);
  if (reference) url.searchParams.set("filters", JSON.stringify([{field:linked ? "x_field_1" : "field_2", operator:"eq", value:reference}]));
  const token = (await readFile(tokenFile, "utf8")).trim();
  const res = await fetch(url, {headers:{ Authorization:"Bearer " + token, Accept:"application/json" },
    redirect:"error", signal:AbortSignal.timeout(15000)});
  if (!res.ok) throw new Error("Jinshuju HTTP " + res.status);
  const page = await res.json();
  if (serial && page.entry?.serial_number === serial) return { data:[page.entry],next:null };
  if (!Array.isArray(page.data)) throw new Error("Invalid Jinshuju entries response");
  return page;
}
export function isMerchantPaid(state: unknown) {
  return state === "SUCCESS" || state === "TRADE_SUCCESS";
}
export async function reconcileEntry(db: Store, row: any, origin: string) {
  if (!row || !Number.isSafeInteger(row.serial_number) || row.serial_number < 1) throw Error("Invalid merchant serial");
  const state = String(row.trade_status || "UNKNOWN");
  const paid = isMerchantPaid(state);
  let linked = String(row.x_field_1 || "").trim();
  let legacy = String(row.field_2 || "").trim();
  // The same provider submission may lose its tracking field on payment.
  // Only reuse its recorded binding; other submissions at the same price are unrelated.
  if (!linked && !legacy && paid && row.trade_no) {
    const prior = await one(db, `SELECT o.id,o.hosted_id FROM merchant_entries m
      JOIN orders o ON o.id=m.reference AND o.provider='jinshuju'
      WHERE m.serial=$1 AND m.fen=$2 AND
        (m.outcome='PENDING' OR (m.txn=$3 AND m.outcome IN ('LINK_CONFIRMED','ENTRIES_ISSUED','REVIEW_REQUIRED')))`,
      [row.serial_number, Number.isSafeInteger(cents(row.total_price)) ? cents(row.total_price) : null, row.trade_no]);
    if (prior?.hosted_id) linked = prior.hosted_id;
    else if (prior) legacy = prior.id;
  }
  const ref = linked || legacy;
  let id = /^[a-f0-9]{32}$/.test(ref) ? ref : null;
  const wallet = typeof row.payment_method === "string" ? row.payment_method.trim().slice(0,80) : "";
  const txn = typeof row.trade_no === "string" ? row.trade_no.trim() : "";
  const fen = cents(row.total_price);
  let result = "PENDING";
  const cart = basket(row.field_1,fen);
  const checkout = id && linked && !legacy && await one(db,
    "SELECT id,user_id,profile,created FROM hosted_checkouts WHERE id=$1",[id]);
  if (checkout) {
    // A saved link can produce several real payments. Each provider submission owns one order.
    id = createHash("sha256").update("A8pgGO/" + checkout.id + "/" + row.serial_number).digest("hex").slice(0,32);
    if (cart && cents(row.preferential_price) === 0 && (state === "WAIT_BUYER_PAY" || paid))
      await db.query(`INSERT INTO orders(id,user_id,request_key,package_id,package_name,quantity,fen,entries,
        profile,provider,status,created,checkout_started,hosted_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'jinshuju','AWAITING_PAYMENT',$10,$10,$11)
        ON CONFLICT(id) DO UPDATE SET hosted_id=excluded.hosted_id WHERE orders.hosted_id IS NULL`, [id,checkout.user_id,"merchant-entry:"+row.serial_number,cart.id,cart.name,
        cart.quantity,fen,cart.entries,JSON.stringify(checkout.profile),checkout.created,checkout.id]);
  }
  const order = id && (!linked || !legacy || linked === legacy) && await one(db,
    `SELECT * FROM orders WHERE id=$1 AND provider='jinshuju'
      AND (hosted_id=$2 OR (hosted_id IS NULL AND request_key NOT LIKE 'merchant-entry:%'))`, [id, checkout?.id || null]);
  if (paid) {
    if (order && cart && cart.id === order.package_id && cart.entries === order.entries && cart.quantity === order.quantity && order.checkout_started && txn && txn.length <= 128 && /^(?:(?:wechat(?:pay)?|weixin(?:pay)?|wxpay|wx|wepay)(?:[_-](?:native|h5|jsapi|pay|pub|qr|wap|h5pay))?|微信(?:支付)?)$/i.test(wallet) && fen === order.fen &&
        cents(row.preferential_price) === 0) {
      const existing = await one(db, "SELECT p.order_id,p.txn,o.status FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.provider='jinshuju' AND (p.txn=$1 OR p.order_id=$2)", [txn,id]);
      if (!existing) {
        const timestamp = typeof row.updated_at === "string" && /(?:Z|[+-]\d\d:\d\d)$/.test(row.updated_at)
          ? Date.parse(row.updated_at) : NaN;
        try { result = await settle(db, "jinshuju", id!, txn, fen, origin, wallet,
          Number.isFinite(timestamp) ? timestamp : Date.now()); }
        catch (err: any) { if (err.statusCode !== 409) throw err; result = "REVIEW"; }
      } else result = existing.order_id === id && existing.txn === txn ? existing.status : "REVIEW";
    } else result = "REVIEW";
  } else if (order?.paid || !["WAIT_BUYER_PAY","TRADE_CLOSED"].includes(state)) result = "REVIEW";
  else if (state === "TRADE_CLOSED") result = "CLOSED";
  if (checkout && result === "CLOSED")
    await db.query("UPDATE orders SET status='EXPIRED' WHERE id=$1 AND status='AWAITING_PAYMENT'",[id]);
  // Retain merchant exceptions, including wrong or missing references, for the staff audit trail.
  await db.transaction(async tx => {
    const change = await one(tx, `INSERT INTO merchant_entries(serial,reference,trade_state,outcome,txn,wallet,fen)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(serial) DO UPDATE SET
      reference=excluded.reference,trade_state=excluded.trade_state,outcome=excluded.outcome,
      txn=excluded.txn,wallet=excluded.wallet,fen=excluded.fen
      WHERE NOT (excluded.trade_state='WAIT_BUYER_PAY' AND merchant_entries.trade_state IN ('SUCCESS','TRADE_SUCCESS','TRADE_CLOSED'))
      AND NOT (excluded.reference IS NULL AND merchant_entries.reference IS NOT NULL AND
        ((merchant_entries.outcome='PENDING' AND excluded.trade_state='WAIT_BUYER_PAY') OR
         (merchant_entries.outcome IN ('LINK_CONFIRMED','ENTRIES_ISSUED') AND merchant_entries.txn=excluded.txn)))
      AND (merchant_entries.reference,merchant_entries.trade_state,merchant_entries.outcome,merchant_entries.txn,
      merchant_entries.wallet,merchant_entries.fen) IS DISTINCT FROM
      (excluded.reference,excluded.trade_state,excluded.outcome,excluded.txn,excluded.wallet,excluded.fen) RETURNING serial`,
      [row.serial_number,id,state.slice(0,80),result,txn.slice(0,128),wallet,Number.isSafeInteger(fen) ? fen : null]);
    if (!change && state === "WAIT_BUYER_PAY")
      result = (await one(tx,"SELECT outcome FROM merchant_entries WHERE serial=$1",[row.serial_number])).outcome;
    if (change && ["REVIEW","REVIEW_REQUIRED"].includes(result))
      await audit(tx,"jinshuju","payment.review",{serial:row.serial_number,id,transaction:txn.slice(0,128),state,fen,wallet});
  });
  return result;
}
// Operator-only recovery. The caller supplies both the WeChat transaction and a
// verified buyer order. Persist the decision before settlement so a retry can finish it.
export async function creditUnlinkedPayment(db: Store, file: string, origin: string, serial: number, txn: string, orderId: string) {
  if (!Number.isSafeInteger(serial) || serial < 1 || !/^[a-f0-9]{32}$/.test(orderId) || !txn || txn.length>128)
    throw Error("Invalid recovery identifiers");
  const page = await merchantPage(file,undefined,undefined,serial);
  const row = page.data.find((r:any)=>r.serial_number===serial);
  if (!row || !isMerchantPaid(row.trade_status) || row.trade_no!==txn || row.x_field_1 || row.field_2 ||
      row.payment_method!=="wxpay" || cents(row.preferential_price)!==0)
    throw Error("Expected an unlinked, confirmed WeChat payment");
  const fen=cents(row.total_price), cart=basket(row.field_1,fen);
  if (!cart) throw Error("Unrecognised paid basket");
  await db.transaction(async tx=>{
    const entry=await one(tx,"SELECT * FROM merchant_entries WHERE serial=$1 FOR UPDATE",[serial]);
    const source=await one(tx,`SELECT o.*,h.user_id AS checkout_owner FROM orders o
      JOIN hosted_checkouts h ON h.id=o.hosted_id WHERE o.id=$1 AND o.provider='jinshuju' FOR SHARE OF o,h`,[orderId]);
    if (!entry || entry.txn!==txn || Number(entry.fen)!==fen || !isMerchantPaid(entry.trade_state) ||
        !source || source.user_id!==source.checkout_owner || source.fen!==fen || source.entries!==cart.entries ||
        source.quantity!==cart.quantity || source.package_id!==cart.id)
      throw Error("Payment and buyer order do not match");
    const existing=await one(tx,`SELECT o.hosted_id,o.request_key FROM payments p JOIN orders o ON o.id=p.order_id
      WHERE p.provider='jinshuju' AND p.txn=$1`,[txn]);
    if (existing && existing.hosted_id===source.hosted_id && existing.request_key==="merchant-entry:"+serial) return;
    if (existing || source.status!=="AWAITING_PAYMENT" || source.paid) throw Error("Order already settled or closed");
    if (entry.reference===orderId && entry.outcome==="LINK_CONFIRMED") return;
    if (entry.reference || entry.outcome!=="REVIEW") throw Error("Payment already attributed or awaiting review");
    await tx.query("UPDATE merchant_entries SET reference=$1,outcome='LINK_CONFIRMED' WHERE serial=$2",[orderId,serial]);
    await audit(tx,"merchant-operations","payment.reference_confirmed",{serial,order:orderId});
  });
  return reconcileEntry(db,row,origin);
}

export function startMerchantSync(file:string, db:Store, origin:string) {
  let next: string | undefined, active:Promise<void> | undefined, stopped=false;
  const run = async () => {
    const page = await merchantPage(file, next);
    for (const row of page.data) {
      try { await reconcileEntry(db,row,origin); }
      catch { console.error("Merchant reconciliation deferred", Number.isSafeInteger(row?.serial_number) ? row.serial_number : "invalid serial"); }
    }
    next = page.next == null ? undefined : String(page.next);
  };
  const tick = () => {
    if (!stopped && !active) active = run().catch((e:Error) => {
      if (/HTTP 4(00|22)$/.test(e.message)) next = undefined;
      console.error("Merchant reconciliation:", e.message);
    }).finally(() => { active = undefined; });
  };
  const timer=setInterval(tick,120000); timer.unref(); tick();
  return async () => { stopped=true; clearInterval(timer); await active; };
}

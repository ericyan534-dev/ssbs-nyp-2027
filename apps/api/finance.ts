import { randomUUID } from "node:crypto";
import { staff, hash } from "./auth.ts";
import { one, fail, audit, mail, string, type Store } from "./db.ts";
import { queryPayment, providerRefund, closePayment } from "./providers.ts";
import { merchantPage, reconcileEntry } from "./jinshuju.ts";
import { limit } from "./auth.ts";
import { settle } from "./commerce.ts";
export function finance(app: any, db: Store, env: any, sandbox: boolean) {
  app.post("/api/v1/admin/orders/:id/:action", async (req: any) => {
    const u = await staff(db, req, ["admin", "finance"]),
      id = req.params.id,
      action = req.params.action;
    const order = await one(db, "SELECT * FROM orders WHERE id=$1", [id]);
    if (!order) fail(404, "找不到订单");
    if (action === "receipt") {
      const supplied = req.headers["idempotency-key"];
      const prefix = "resend:" + hash(id) + ":";
      const key = prefix + (supplied ? hash(string(supplied, 100)) : randomUUID());
      await db.transaction(async (tx) => {
        const locked = await one(tx, "SELECT status FROM orders WHERE id=$1 FOR UPDATE", [id]);
        if (locked?.status !== "ENTRIES_ISSUED") fail(409, "尚未出票");
        const originalKey = "receipt:" + id;
        const original = await one(tx,
          "SELECT body,html_body,subject,recipient FROM outbox WHERE job_key=$1",
          [originalKey]);
        if (!original) fail(409, "缺少原始收据");
        const queued = await mail(tx, key, original.recipient, original.subject, original.body,
          { owner: order.user_id, kind: "receipt", html: original.html_body });
        if (queued.rows.length) await audit(tx, u.id, "receipt.resent", { id });
      });
      return { ok: true };
    }
    if (order.provider === "complimentary" && ["reconcile", "expire", "refund"].includes(action))
      fail(409, "此订单未收款，无需对账或退款");
    if (order.provider === "jinshuju") {
      if (action === "refund") fail(409, "本场售票不支持退款");
      if (!["expire","reconcile"].includes(action)) fail(404,"操作无效");
      await limit(db, "merchant:staff-lookup", 20, 3600000);
      const known = await one(db,"SELECT serial FROM merchant_entries WHERE reference=$1 ORDER BY serial DESC LIMIT 1",[id]);
      const page = await merchantPage(env.JINSHUJU_TOKEN_FILE, undefined, known ? undefined : id, known ? Number(known.serial) : undefined);
      const tagged = known ? null : await merchantPage(env.JINSHUJU_TOKEN_FILE, undefined, id, undefined, true);
      const matching = [...page.data,...(tagged?.data || [])].filter((row:any) => known ? row.serial_number === Number(known.serial) :
        String(row.field_2 || row.x_field_1 || "").trim() === id);
      for (const row of matching) await reconcileEntry(db,row,env.PUBLIC_ORIGIN);
      if (action === "expire") {
        if (page.next || tagged?.next || matching.some((row:any) => row.trade_status !== "TRADE_CLOSED"))
          fail(409,"收银台仍有交易，请稍后核对");
        await db.transaction(async tx => {
          const event = await one(tx,"SELECT phase FROM event FOR SHARE");
          if (event.phase !== "CLOSED") fail(409,"请先关闭销售");
          await tx.query("UPDATE orders SET status='EXPIRED' WHERE id=$1 AND status='AWAITING_PAYMENT'",[id]);
          await audit(tx,u.id,"order.closed",{id});
        });
      }
      return {status:(await one(db,"SELECT status FROM orders WHERE id=$1",[id])).status};
    }
    if (action === "reconcile") {
      let result;
      if (sandbox && order.provider === "sandbox") {
        const settled = await one(
          db,
          "SELECT txn,fen FROM payments WHERE order_id=$1",
          [id],
        );
        result = settled
          ? { status: "PAID", ...settled }
          : { status: "CLOSED" };
      } else result = await queryPayment(order, env);
      if (result.status === "PAID")
        await settle(
          db,
          order.provider,
          id,
          result.txn,
          result.fen,
          env.PUBLIC_ORIGIN,
        );
      if (result.status === "CLOSED")
        await db.query(
          "UPDATE orders SET status='EXPIRED' WHERE id=$1 AND status='AWAITING_PAYMENT'",
          [id],
        );
      await audit(db, u.id, "order.reconciled", { id, status: result.status });
      return result;
    }
    if (action === "expire") {
      if (order.status !== "AWAITING_PAYMENT") fail(409, "订单不在待支付状态");
      const event = await one(db, "SELECT phase FROM event");
      if (event.phase !== "CLOSED") fail(409, "请先关闭销售");
      if (
        !(sandbox && order.provider === "sandbox") &&
        order.checkout_started
      ) {
        if (Date.now() - Number(order.checkout_started) < 60000)
          fail(409, "等待已发起的收银台请求结束");
        const result = await queryPayment(order, env);
        if (result.status === "PAID") {
          await settle(
            db,
            order.provider,
            id,
            result.txn,
            result.fen,
            env.PUBLIC_ORIGIN,
          );
          return { ok: true };
        }
        if (result.status === "PENDING") await closePayment(order, env);
      }
      await db.transaction(async (tx) => {
        await tx.query(
          "UPDATE orders SET status='EXPIRED' WHERE id=$1 AND status='AWAITING_PAYMENT'",
          [id],
        );
        await audit(tx, u.id, "order.closed", { id });
      });
      return { ok: true };
    }
    if (action !== "refund") fail(404, "操作无效");
    if (u.role !== "admin" || Date.now() - Number(u.authenticated) > 300000)
      fail(403, "退款审批需要管理员重新登录");
    const begin = await db.transaction(async (tx) => {
      const event = await one(tx, "SELECT phase FROM event FOR UPDATE");
      const o = await one(
        tx,
        "SELECT status FROM orders WHERE id=$1 FOR UPDATE",
        [id],
      );
      if (o.status === "REFUNDED") return "done";
      const hasEntries = !!(await one(
        tx,
        "SELECT id FROM entries WHERE order_id=$1 LIMIT 1",
        [id],
      ));
      const hasPayment = !!(await one(
        tx,
        "SELECT txn FROM payments WHERE order_id=$1",
        [id],
      ));
      if (!hasPayment) fail(409, "订单没有已核实的支付");
      if (hasEntries && !["OPEN", "CLOSED"].includes(event.phase))
        fail(409, "号码清单已冻结，已出票订单须独立处理");
      if (o.status === "CANCELLING") return "send";
      if (!["ENTRIES_ISSUED", "REVIEW_REQUIRED"].includes(o.status))
        fail(409, "订单无法退款");
      const name = "refund:" + id,
        first = await one(tx, "SELECT * FROM approvals WHERE action=$1", [
          name,
        ]);
      if (!first || Number(first.expires) < Date.now()) {
        await tx.query(
          "INSERT INTO approvals VALUES($1,$2,$3,$4) ON CONFLICT(action) DO UPDATE SET actor=$2,fingerprint=$3,expires=$4",
          [name, u.id, hash(id + order.fen), Date.now() + 300000],
        );
        await audit(tx, u.id, "refund.requested", { id });
        return "pending";
      }
      if (first.actor === u.id) fail(409, "需要另一位管理员审批");
      await tx.query("UPDATE orders SET status='CANCELLING' WHERE id=$1", [id]);
      await tx.query("DELETE FROM approvals WHERE action=$1", [name]);
      await audit(tx, u.id, "refund.authorised", { id });
      return "send";
    });
    if (begin !== "send")
      return { pending: begin === "pending", ok: begin === "done" };
    const complete =
      sandbox && order.provider === "sandbox"
        ? true
        : await providerRefund(order, env);
    if (!complete) return { processing: true };
    return db.transaction(async (tx) => {
      await one(tx, "SELECT phase FROM event FOR UPDATE");
      const changed = await one(
        tx,
        "UPDATE orders SET status='REFUNDED' WHERE id=$1 AND status='CANCELLING' RETURNING id",
        [id],
      );
      if (changed) {
        await tx.query("UPDATE entries SET eligible=false WHERE order_id=$1", [
          id,
        ]);
        await audit(tx, u.id, "refund.completed", { id });
      }
      return { ok: true };
    });
  });
}

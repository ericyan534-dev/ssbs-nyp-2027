import { disabledRanges } from "./ticket-eligibility.ts";
import { reportMetrics } from "../../packages/i18n/report-metrics.ts";
import { orderLedger, auditLedger } from "./ledger-queries.ts";
import { statfs } from "node:fs/promises";
import { eventMetrics, issuedValueFen } from "./metrics.ts";
import { randomUUID, sign } from "node:crypto";
import { staff, username, passwordHash } from "./auth.ts";
import { rows, one, fail, audit, type Store } from "./db.ts";
const isFresh = (u: any) => {
  if (Date.now() - Number(u.authenticated) > 300000)
    fail(403, "请重新登录以确认此操作");
};
const reportColumns: Record<string, string[]> = {
  orders: ["id", "buyer_name", "buyer_class", "buyer_username", "package_name", "quantity", "fen", "entries", "status", "created", "paid", "provider", "wallet", "txn", "disabled_count"],
  metrics: ["domain", "key", "label", "value", "unit", "source"],
  claims: ["id", "title", "tier", "revealed", "redeemed"],
};
function csv(data: any[], keys: string[], headers = keys) {
  const cell = (v: any) => {
    let s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    if (/^(?:[\t\r\n]|\s*[=+@-])/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  return [headers, ...data.map((r) => keys.map((k) => r[k]))]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
}
export function operations(
  app: any,
  db: Store,
  key: string,
  reports?: { health: () => Promise<any> },
) {
  app.get("/api/v1/admin/people", async (req: any) => {
    await staff(db, req);
    return rows(
      db,
      "SELECT id,username,role,(SELECT count(*) FROM sessions s WHERE s.user_id=u.id AND expires>$1) AS sessions FROM people u WHERE realm='staff' ORDER BY username",
      [Date.now()],
    );
  });
  app.post("/api/v1/admin/people", async (req: any) => {
    const u = await staff(db, req);
    isFresh(u);
    const b = req.body;
    if (
      !["operator", "finance", "moderator", "claims"].includes(b.role) ||
      typeof b.password !== "string" ||
      b.password.length < 12 ||
      b.password.length > 128 ||
      !/^[A-Z2-7]{32,64}$/.test(b.secret)
    )
      fail(400, "请检查角色、密码和验证器密钥");
    const id = randomUUID();
    const pw = await passwordHash(b.password);
    return db.transaction(async (tx) => {
      const made = await one(
        tx,
        "INSERT INTO people(id,username,realm,role,password_hash,totp) VALUES($1,$2,'staff',$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id",
        [id, username(b.username), b.role, pw, b.secret],
      );
      if (!made) fail(409, "工作人员账号已存在");
      await audit(tx, u.id, "staff.created", { id, role: b.role });
      return { ok: true };
    });
  });
  app.post("/api/v1/admin/people/:id/revoke", async (req: any) => {
    const u = await staff(db, req);
    isFresh(u);
    return db.transaction(async (tx) => {
      const id = req.params.id;
      const v = await one(
        tx,
        "UPDATE people SET role='revoked',totp=NULL WHERE id=$1 AND realm='staff' AND role NOT IN ('admin','revoked') RETURNING id",
        [id],
      );
      if (!v) fail(409, "只能撤销当前有效的临时工作人员");
      await tx.query("DELETE FROM sessions WHERE user_id=$1", [id]);
      await audit(tx, u.id, "staff.revoked", { id });
      return { ok: true };
    });
  });
  app.get("/api/v1/admin/analytics", async (req: any) => {
    await staff(db, req, ["admin", "finance"]);
    return {
      metrics: await eventMetrics(db),
      sales: await one(
        db,
        `SELECT ${issuedValueFen} AS income_fen,count(*) AS orders,count(DISTINCT user_id) FILTER(WHERE paid IS NOT NULL OR status='ENTRIES_ISSUED') AS buyers,count(*) FILTER(WHERE status='AWAITING_PAYMENT') AS pending,coalesce(sum(fen) FILTER(WHERE paid IS NOT NULL),0) AS gross_fen,coalesce(sum(fen) FILTER(WHERE status='REFUNDED'),0) AS refunds_fen,coalesce(sum(sales_fen) FILTER(WHERE status='ENTRIES_ISSUED' AND paid IS NOT NULL),0) AS net_fen FROM ticket_sales_report`,
      ),
      packages: await rows(
        db,
        "SELECT package_name,count(*) AS orders,sum(entries) AS entries,coalesce(sum(sales_fen) FILTER(WHERE paid IS NOT NULL),0) AS net_fen FROM ticket_sales_report WHERE status='ENTRIES_ISSUED' GROUP BY package_name ORDER BY entries DESC,package_name",
      ),
      sales_by_hour: await rows(
        db,
        `SELECT floor(coalesce(paid,created)/3600000) AS utc_hour,count(*) FILTER(WHERE status='ENTRIES_ISSUED') AS orders,${issuedValueFen} AS income_fen,coalesce(sum(fen) FILTER(WHERE paid IS NOT NULL),0) AS gross_fen FROM ticket_sales_report WHERE paid IS NOT NULL OR status='ENTRIES_ISSUED' GROUP BY 1 ORDER BY 1`,
      ),
      tickets: await one(
        db,
        "SELECT count(*) AS issued,count(*) FILTER(WHERE eligible) AS eligible,count(*) FILTER(WHERE NOT eligible) AS voided FROM entries",
      ),
      prizes: await rows(
        db,
        "SELECT tier,count(*) AS slots,count(revealed) AS revealed,count(redeemed) AS claimed FROM slots GROUP BY tier",
      ),
      live: await rows(
        db,
        "SELECT type,count(*) AS events,count(DISTINCT actor) AS actors FROM venue_journal GROUP BY type ORDER BY type",
      ),
      mail: await one(
        db,
        "SELECT count(*) AS total,count(delivered) AS accepted,count(*) FILTER(WHERE delivered IS NULL AND stopped_at IS NULL AND failure IS NOT NULL) AS failed,sum(attempts) AS attempts FROM outbox",
      ),
    };
  });
  app.get("/api/v1/admin/health", async (req: any) => {
    await staff(db, req);
    const disk = await statfs(process.cwd());
    return {
      latest_check: (await one(db, "SELECT at,detail FROM audit WHERE action='operations.check' ORDER BY id DESC LIMIT 1")) || null,
      restore_verified: (await one(db, "SELECT at,detail FROM audit WHERE action='backup.restore_verified' ORDER BY id DESC LIMIT 1")) || null,
      storage_available_bytes: disk.bavail * disk.bsize,
      storage_total_bytes: disk.blocks * disk.bsize,
      recent_incidents: await rows(
        db,
        "SELECT at,action FROM audit WHERE action IN ('staff.new_device','staff.mfa_failed','payment.review','claim.rejected','operations.incident','operations.recovered') ORDER BY id DESC LIMIT 12",
      ),
      latest_edge:
        (await one(
          db,
          "SELECT at,detail FROM venue_journal WHERE type='system.venue_metrics' ORDER BY seq DESC LIMIT 1",
        )) || null,
      ...(reports
        ? {
            ...(await reports.health()),
            ...(await one(
              db,
              "SELECT archived_count::text AS wal_archived, failed_count::text AS wal_failed, last_archived_time AS wal_last_archived, last_failed_time AS wal_last_failed FROM pg_stat_archiver",
            )),
          }
        : {}),
      ...(await one(
        db,
        "SELECT max(at) AS last_edge_event,max(seq) AS edge_sequence FROM venue_journal",
      )),
      ...(await one(
        db,
        "SELECT count(*) FILTER(WHERE delivered IS NULL AND stopped_at IS NULL) AS mail_backlog,min(due) FILTER(WHERE delivered IS NULL AND stopped_at IS NULL) AS oldest_due FROM outbox",
      )),
      database: "online",
      server_time: Date.now(),
      uptime_seconds: Math.floor(process.uptime()),
    };
  });
  app.get("/api/v1/admin/export/:name", async (req: any, reply: any) => {
    const name = req.params.name,
      u = await staff(
        db,
        req,
        ["orders", "metrics", "sales"].includes(name) ? ["admin", "finance"] : ["admin"],
      );
    isFresh(u);
    let data;
    let columns = reportColumns[name], headers = columns;
    if (name === "audit") {
      data = await auditLedger(db, req.query, true);
      const payload = JSON.stringify(data);
      await audit(db, u.id, "audit.export", { rows: data.length });
      return {
        payload,
        signature: sign(null, Buffer.from(payload), key).toString("base64"),
      };
    }
    if (name === "sales") {
      data = await rows(db, `SELECT s.id,
          to_char(to_timestamp(coalesce(s.paid,s.created)/1000.0) AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI:SS') AS sale_time,
          s.profile->>'realName' AS buyer, s.profile->>'className' AS room,
          s.package_name,s.quantity,coalesce(nullif(p.wallet,''),s.provider) AS channel,
          s.issued_entries,s.active_entries,s.disabled_entries,(s.sales_fen/100.0)::numeric(16,2) AS sales_cny
        FROM ticket_sales_report s LEFT JOIN payments p ON p.order_id=s.id
        WHERE s.status='ENTRIES_ISSUED' ORDER BY coalesce(s.paid,s.created),s.id`);
      columns = ["id","sale_time","buyer","room","package_name","quantity","channel","issued_entries","active_entries","disabled_entries","sales_cny"];
      headers = req.query.lang === "en"
        ? ["Order ID","Sale time (Shanghai)","Buyer","Class / office","Package","Packages","Channel","Issued tickets","Active tickets","Disabled tickets","Sales (CNY)"]
        : ["订单号","售票时间（上海）","购票人","班级／办公室","套餐","套餐数量","渠道","已出票数","有效票数","已停用票数","销售金额（元）"];
    }
    else if (name === "orders")
      data = await orderLedger(db, req.query, null);
    else if (name === "metrics") {
      data = reportMetrics(await eventMetrics(db), String(req.query.q || ""), req.query.lang === "en" ? "en" : "zh-CN");
    }
    else if (name === "claims")
      data = await rows(
        db,
        "SELECT id,title,tier,revealed,redeemed FROM slots ORDER BY seq",
      );
    else fail(404, "未知导出");
    await audit(db, u.id, "report.export", { name, rows: data.length });
    return reply
      .type("text/csv; charset=utf-8")
      .header("Content-Disposition", 'attachment; filename="' + name + '.csv"')
      .send("\uFEFF" + csv(data, columns, headers));
  });
  app.get("/api/v1/admin/order/:id", async (req: any) => {
    const u = await staff(db, req, ["admin", "finance"]);
    const row = await one(
      db,
      `SELECT o.id,o.package_name,o.quantity,o.fen,o.entries,o.profile,o.status,o.created,o.paid,o.provider, pay.wallet,pay.txn, ${disabledRanges} AS disabled_ranges,
        CASE WHEN o.paid IS NULL THEN 0 ELSE o.fen END AS collected_fen,p.username AS buyer_username
       FROM orders o JOIN people p ON p.id=o.user_id LEFT JOIN payments pay ON pay.order_id=o.id WHERE o.id=$1`,
      [req.params.id],
    );
    if (!row) fail(404, "未找到");
    await audit(db, u.id, "buyer.viewed", { order: row.id });
    return row;
  });
}

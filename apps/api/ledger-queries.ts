import { integer, rows, type Store } from "./db.ts";

export function orderLedger(db: Store, query: Record<string, unknown>, limit: number | null = 200) {
  const term = String(query.q || "").trim().slice(0, 100);
  const status = String(query.status || "").slice(0, 40);
  return rows(db, `SELECT o.id,o.package_name,o.quantity,o.fen,o.entries,o.status,o.created,o.paid,o.provider,pay.wallet,pay.txn,
      (SELECT count(*)::int FROM entries WHERE order_id=o.id AND NOT eligible) AS disabled_count,
      CASE WHEN o.paid IS NULL THEN 0 ELSE o.fen END AS collected_fen,
      o.profile->>'realName' AS buyer_name,o.profile->>'className' AS buyer_class,p.username AS buyer_username
    FROM orders o JOIN people p ON p.id=o.user_id LEFT JOIN payments pay ON pay.order_id=o.id
    WHERE ($3='' OR o.status=$3) AND ($1='' OR
      strpos(o.id,$1)>0 OR strpos(lower(o.profile->>'realName'),lower($1))>0 OR
      strpos(lower(o.profile->>'className'),lower($1))>0 OR strpos(lower(p.username),lower($1))>0 OR
      lower(o.profile->>'email')=lower($1) OR o.id IN (SELECT order_id FROM entries WHERE id::text=$2)
    ) ORDER BY o.created DESC,o.id LIMIT $4`,
    [term, term.replace(/^0+/, ""), status, limit]);
}

export function auditLedger(db: Store, query: Record<string, unknown>, exporting = false) {
  const from = query.from ? integer(Number(query.from), 0, Number.MAX_SAFE_INTEGER) : 0;
  const to = query.to ? integer(Number(query.to), from, Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
  return rows(db, `SELECT * FROM audit WHERE ($1='' OR actor=$1) AND
    ($2='' OR action=$2) AND at BETWEEN $3 AND $4
    ORDER BY id ${exporting ? "ASC" : "DESC LIMIT 200"}`,
    [String(query.actor || ""), String(query.action || ""), from, to]);
}

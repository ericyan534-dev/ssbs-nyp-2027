-- Monetary reporting uses the order's original package price and the current
-- eligibility of its issued numbers. Round once per order, in integer fen.
CREATE VIEW ticket_sales_report AS
SELECT o.id, o.user_id, o.package_name, o.quantity, o.fen, o.entries, o.profile,
       o.provider, o.status, o.created, o.paid,
       coalesce(t.issued,0) AS issued_entries,
       coalesce(t.active,0) AS active_entries,
       coalesce(t.issued-t.active,0) AS disabled_entries,
       CASE WHEN o.status='ENTRIES_ISSUED' AND t.issued>0
            THEN round(o.fen::numeric*t.active/t.issued)::integer ELSE 0 END AS sales_fen
FROM orders o LEFT JOIN (
  SELECT order_id, count(*) AS issued, count(*) FILTER(WHERE eligible) AS active
  FROM entries GROUP BY order_id
) t ON t.order_id=o.id;

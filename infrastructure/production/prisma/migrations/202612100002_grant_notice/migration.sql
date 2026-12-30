ALTER TABLE orders ADD COLUMN grant_seen_at bigint;
CREATE INDEX orders_admin_grants ON orders(user_id,created)
  WHERE package_id='admin-grant' AND provider='complimentary' AND status='ENTRIES_ISSUED';

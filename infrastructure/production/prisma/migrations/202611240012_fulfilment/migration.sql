ALTER TABLE slots ADD COLUMN IF NOT EXISTS stock integer NOT NULL DEFAULT 1 CHECK(stock>=0);
CREATE TABLE IF NOT EXISTS claim_adjustments (
 id uuid PRIMARY KEY,
 slot text NOT NULL REFERENCES slots,
 kind text NOT NULL CHECK(kind IN ('exception','inventory')),
 reason text NOT NULL,
 delta integer NOT NULL,
 status text NOT NULL CHECK(status IN ('PENDING','APPROVED')),
 requested_by uuid NOT NULL REFERENCES people,
 approved_by uuid REFERENCES people,
 created bigint NOT NULL,
 approved bigint
);
CREATE INDEX IF NOT EXISTS claim_adjustments_slot ON claim_adjustments(slot,created);
CREATE INDEX IF NOT EXISTS journal_type_time ON venue_journal(type,at);
CREATE INDEX IF NOT EXISTS orders_status_created ON orders(status,created);
CREATE INDEX IF NOT EXISTS audit_action_time ON audit(action,at);

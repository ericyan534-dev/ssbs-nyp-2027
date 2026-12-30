ALTER TABLE packages ADD COLUMN IF NOT EXISTS starts_at bigint;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS ends_at bigint;
CREATE TABLE IF NOT EXISTS event_counters(key text PRIMARY KEY,value bigint NOT NULL DEFAULT 0);

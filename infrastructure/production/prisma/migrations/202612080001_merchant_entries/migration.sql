ALTER TABLE payments ADD COLUMN IF NOT EXISTS wallet text;
CREATE TABLE IF NOT EXISTS merchant_entries (
  serial bigint PRIMARY KEY, reference text, trade_state text NOT NULL, outcome text NOT NULL,
  txn text NOT NULL, wallet text NOT NULL, fen bigint
);

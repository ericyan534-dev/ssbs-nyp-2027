-- Supplemental ticket awards must never be added to the committed ten slots.
CREATE TABLE IF NOT EXISTS small_awards (
  id text PRIMARY KEY, seq integer NOT NULL UNIQUE CHECK(seq BETWEEN 11 AND 360),
  title text NOT NULL, tier text NOT NULL DEFAULT 'SPECIAL', mode text NOT NULL DEFAULT 'LIVE',
  instructions text NOT NULL DEFAULT '', winner integer NOT NULL UNIQUE REFERENCES entries(id),
  revealed bigint NOT NULL, call_until bigint, claim_key text NOT NULL UNIQUE, redeemed bigint,
  stock integer NOT NULL DEFAULT 1, draw_digest text NOT NULL
);
CREATE OR REPLACE VIEW award_register AS
  SELECT id,seq,title,tier,mode,instructions,winner,revealed,call_until,claim_key,redeemed,stock FROM slots
  UNION ALL
  SELECT id,seq,title,tier,mode,instructions,winner,revealed,call_until,claim_key,redeemed,stock FROM small_awards;

CREATE TABLE IF NOT EXISTS people (
 id uuid PRIMARY KEY, username text NOT NULL, realm text NOT NULL CHECK(realm IN ('student','staff')),
 password_hash text NOT NULL, recovery_hash text, role text NOT NULL, totp text, last_step bigint DEFAULT -1,
 profile jsonb NOT NULL DEFAULT '{}', UNIQUE(realm,username)
);
CREATE TABLE IF NOT EXISTS sessions (digest text PRIMARY KEY, user_id uuid REFERENCES people, expires bigint NOT NULL, authenticated bigint NOT NULL);
CREATE TABLE IF NOT EXISTS challenges (user_id uuid PRIMARY KEY REFERENCES people, email text NOT NULL, digest text NOT NULL, expires bigint NOT NULL, attempts integer NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS resets (digest text PRIMARY KEY, user_id uuid REFERENCES people, expires bigint NOT NULL);
CREATE TABLE IF NOT EXISTS event (id integer PRIMARY KEY CHECK(id=1), phase text NOT NULL DEFAULT 'DRAFT', cutoff bigint, starts bigint, draw jsonb, policy jsonb);
INSERT INTO event(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS packages (id text PRIMARY KEY,name text NOT NULL,fen integer NOT NULL CHECK(fen>0),entries integer NOT NULL CHECK(entries>0),active boolean NOT NULL DEFAULT true);
INSERT INTO packages(id,name,fen,entries) VALUES ('one','单张入场券',990,1),('five','五连抽',3990,5),('mid','新年组合',9900,14),('520','新年 520',52000,80),('888','星河 888',88800,145),('1314','典藏 1314',131400,220) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS orders (id text PRIMARY KEY, user_id uuid NOT NULL REFERENCES people, request_key text NOT NULL, package_id text NOT NULL, package_name text NOT NULL, quantity int NOT NULL, fen integer NOT NULL, entries integer NOT NULL, profile jsonb NOT NULL, provider text NOT NULL, status text NOT NULL, created bigint NOT NULL, paid bigint, UNIQUE(user_id, request_key));
CREATE TABLE IF NOT EXISTS payments (provider text NOT NULL, txn text NOT NULL, order_id text UNIQUE REFERENCES orders, fen integer NOT NULL, PRIMARY KEY(provider,txn));
CREATE TABLE IF NOT EXISTS entries (id serial PRIMARY KEY, order_id text NOT NULL REFERENCES orders, user_id uuid NOT NULL REFERENCES people, eligible boolean NOT NULL DEFAULT true);
CREATE INDEX IF NOT EXISTS entries_by_owner ON entries(user_id,id);
CREATE INDEX IF NOT EXISTS entries_by_order ON entries(order_id,id);
CREATE TABLE IF NOT EXISTS slots (id text PRIMARY KEY, seq integer NOT NULL UNIQUE, title text NOT NULL, tier text NOT NULL, mode text NOT NULL, instructions text NOT NULL DEFAULT '', winner integer UNIQUE REFERENCES entries, revealed bigint, call_until bigint, claim_key text UNIQUE, redeemed bigint);
CREATE TABLE IF NOT EXISTS approvals (action text PRIMARY KEY, actor uuid NOT NULL REFERENCES people, fingerprint text NOT NULL, expires bigint NOT NULL);
CREATE TABLE IF NOT EXISTS audit (id bigserial PRIMARY KEY, at bigint NOT NULL, actor text NOT NULL, action text NOT NULL, detail jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS outbox (id bigserial PRIMARY KEY, job_key text UNIQUE NOT NULL, recipient text NOT NULL, subject text NOT NULL, body text NOT NULL, attempts integer NOT NULL DEFAULT 0,due bigint NOT NULL, delivered bigint, failure text);
CREATE TABLE IF NOT EXISTS rate_limits (key text PRIMARY KEY, count int NOT NULL, expires bigint NOT NULL);
CREATE TABLE IF NOT EXISTS venue_journal(seq bigint PRIMARY KEY,id text UNIQUE NOT NULL,at bigint NOT NULL,actor text NOT NULL,type text NOT NULL,detail jsonb NOT NULL);
ALTER TABLE event ADD COLUMN IF NOT EXISTS reveal_authority text NOT NULL DEFAULT 'central';
CREATE TABLE IF NOT EXISTS assets (digest text PRIMARY KEY,metadata jsonb NOT NULL);
ALTER TABLE slots ADD COLUMN IF NOT EXISTS photo text;
ALTER TABLE slots ADD COLUMN IF NOT EXISTS value_fen integer;
ALTER TABLE slots ADD COLUMN IF NOT EXISTS sponsor text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS checkout_started bigint;
ALTER TABLE outbox ADD COLUMN IF NOT EXISTS provider_request_id text;
CREATE INDEX IF NOT EXISTS mail_waiting ON outbox(due,id) WHERE delivered IS NULL;
CREATE INDEX IF NOT EXISTS sessions_by_owner ON sessions(user_id);
CREATE INDEX IF NOT EXISTS orders_by_owner ON orders(user_id,created DESC);

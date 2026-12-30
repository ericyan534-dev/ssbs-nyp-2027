CREATE TABLE IF NOT EXISTS wechat_checkout_states (
 digest text PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES people(id),
 order_id text NOT NULL REFERENCES orders(id),
 expires bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS wechat_checkout_states_expiry ON wechat_checkout_states(expires);

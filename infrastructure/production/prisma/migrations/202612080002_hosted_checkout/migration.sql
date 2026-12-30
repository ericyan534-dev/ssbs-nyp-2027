CREATE TABLE hosted_checkouts (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  request_key text NOT NULL,
  profile jsonb NOT NULL,
  created bigint NOT NULL,
  UNIQUE(user_id,request_key)
);

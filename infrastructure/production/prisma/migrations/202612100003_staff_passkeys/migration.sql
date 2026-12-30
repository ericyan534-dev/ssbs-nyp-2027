CREATE TABLE staff_passkeys (
  id text PRIMARY KEY,
  owner uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  public_key bytea NOT NULL,
  counter bigint NOT NULL,
  created bigint NOT NULL,
  last_used bigint
);
CREATE INDEX staff_passkeys_owner ON staff_passkeys(owner);
CREATE TABLE staff_passkey_challenges (
  digest text PRIMARY KEY,
  owner uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('register','login')),
  challenge text NOT NULL,
  binding text NOT NULL,
  expires bigint NOT NULL
);
CREATE INDEX staff_passkey_expiry ON staff_passkey_challenges(expires);

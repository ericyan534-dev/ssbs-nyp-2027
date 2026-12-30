CREATE TABLE staff_first_key_setups (
  owner uuid PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
  proof text NOT NULL UNIQUE,
  phase text NOT NULL CHECK (phase IN ('invited','claimed')),
  password_binding text NOT NULL,
  expires bigint NOT NULL
);

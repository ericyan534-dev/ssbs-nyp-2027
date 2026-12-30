CREATE TABLE participant_signins (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  user_id uuid REFERENCES people(id),
  digest text NOT NULL,
  expires bigint NOT NULL,
  attempts integer NOT NULL DEFAULT 0
);
CREATE INDEX participant_signins_expires ON participant_signins(expires);
CREATE INDEX participant_email_lookup ON people(lower(btrim(profile->>'email'))) WHERE realm='student';
CREATE INDEX participant_name_lookup ON people(lower(btrim(profile->>'realName'))) WHERE realm='student';

-- Pending password reset links point to a retired participant flow.
UPDATE outbox SET stopped_at=(extract(epoch FROM clock_timestamp())*1000)::bigint,
    stop_reason='expired',body='',credential_digest=NULL
WHERE delivered IS NULL AND stopped_at IS NULL
  AND (template_kind='reset' OR job_key LIKE 'reset:%' OR
    (job_key ~ '^[a-fA-F0-9-]{36}$' AND subject='重置 NYP 密码'));

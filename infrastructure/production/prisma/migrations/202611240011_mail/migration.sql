CREATE TABLE mail_templates (
  kind text PRIMARY KEY,
  subject text NOT NULL,
  body text NOT NULL,
  revision integer NOT NULL DEFAULT 1
);
INSERT INTO mail_templates (kind,subject,body) VALUES
  ('verify','NYP 2027 邮箱验证码','{{code}}'),
  ('reset','重置 NYP 密码','{{link}}'),
  ('receipt','NYP 2027 抽奖凭证',E'{{package}} · {{count}} 张\n订单 {{order}}\n抽奖号码 {{numbers}}\n我的抽奖券：{{link}}\n登录后下载 PDF：{{pdf}}'),
  ('winner','NYP 2027 中奖通知',E'{{prize}} · {{number}}\n登录「我的奖品」查看领取安排：{{link}}');
CREATE TABLE mail_suppressions (
  address text PRIMARY KEY,
  reason text NOT NULL,
  created bigint NOT NULL
);
ALTER TABLE outbox
  ADD COLUMN owner_id uuid REFERENCES people,
  ADD COLUMN template_kind text,
  ADD COLUMN credential_digest text,
  ADD COLUMN stopped_at bigint,
  ADD COLUMN stop_reason text;
UPDATE outbox m SET owner_id=o.user_id,template_kind='receipt'
FROM orders o WHERE m.job_key='receipt:'||o.id;
UPDATE outbox m SET owner_id=e.user_id,template_kind='winner'
FROM slots s JOIN entries e ON e.id=s.winner WHERE m.job_key='win:'||s.id;
UPDATE outbox m SET owner_id=p.id,template_kind=split_part(m.job_key,':',1)
FROM people p WHERE split_part(m.job_key,':',1) IN ('verify','reset') AND split_part(m.job_key,':',2)=p.id::text;
UPDATE outbox m SET owner_id=o.owner_id,template_kind='receipt'
FROM outbox o WHERE m.job_key LIKE 'resend:%' AND o.job_key LIKE 'receipt:%'
  AND m.recipient=o.recipient AND m.body=o.body AND m.subject=o.subject;
CREATE INDEX mail_by_owner ON outbox(owner_id,id);
DROP INDEX IF EXISTS mail_waiting;
CREATE INDEX mail_waiting ON outbox(due,id) WHERE delivered IS NULL AND stopped_at IS NULL;

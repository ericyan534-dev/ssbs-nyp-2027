-- Preserve operator edits, including templates deliberately restored to the original text.
UPDATE mail_templates AS template
SET subject = defaults.subject, body = defaults.body, revision = template.revision + 1
FROM (VALUES
  ('verify', 'NYP 2027 邮箱验证码', '{{code}}',
   'NYP 2027 邮箱验证码 / Email verification code',
   E'验证码 / Verification code\n{{code}}\n\n请在 10 分钟内输入此验证码。\nEnter this code within 10 minutes.'),
  ('reset', '重置 NYP 密码', '{{link}}',
   'NYP 2027 重置密码 / Reset your password',
   E'请在 15 分钟内打开链接，设置新的学生账号密码。\nOpen the link within 15 minutes to set a new student account password.\n\n{{link}}'),
  ('receipt', 'NYP 2027 抽奖凭证',
   E'{{package}} · {{count}} 张\n订单 {{order}}\n抽奖号码 {{numbers}}\n我的抽奖券：{{link}}\n登录后下载 PDF：{{pdf}}',
   'NYP 2027 抽奖凭证 / Raffle receipt',
   E'票种 / Package · {{package}}\n号码数量 / Entries · {{count}}\n订单 / Order · {{order}}\n抽奖号码 / Your numbers · {{numbers}}\n\n我的抽奖券 / My tickets\n{{link}}\n\n登录后下载 PDF / Sign in to download your PDF\n{{pdf}}'),
  ('winner', 'NYP 2027 中奖通知',
   E'{{prize}} · {{number}}\n登录「我的奖品」查看领取安排：{{link}}',
   'NYP 2027 中奖通知 / Your prize',
   E'奖项 / Prize · {{prize}}\n中奖号码 / Winning number · {{number}}\n\n登录「我的奖品」查看领取安排。\nSign in to view your collection instructions.\n{{link}}')
) AS defaults(kind, old_subject, old_body, subject, body)
WHERE template.kind = defaults.kind AND template.revision = 1
  AND template.subject = defaults.old_subject AND template.body = defaults.old_body;

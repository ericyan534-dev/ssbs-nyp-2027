import { isSingleMailbox } from "./email-address.ts";
import { createHash } from "node:crypto";
import { staff, username } from "./auth.ts";
import { audit, fail, integer, one, rows, string, type Store } from "./db.ts";
import { validateTemplate, variables, type MailKind } from "./mail-templates.ts";

function emailAddress(value: unknown) {
  const address = string(value, 254).toLowerCase();
  if (!isSingleMailbox(address)) fail(400, "请输入完整邮箱");
  return address;
}

export function messaging(app: any, db: Store, env: Record<string, string | undefined>) {
  app.get("/api/v1/admin/mail/operations", async (req: any) => {
    await staff(db, req);
    const templates = await rows(db, "SELECT kind,subject,body,revision FROM mail_templates WHERE kind IN ('receipt','winner') ORDER BY kind");
    const counts = await one(db, `SELECT count(*) FILTER(WHERE delivered IS NULL AND stopped_at IS NULL) AS queued,
      count(*) FILTER(WHERE delivered IS NULL AND stopped_at IS NULL AND failure IS NOT NULL) AS failed,
      max(delivered) FILTER(WHERE provider_request_id IS NOT NULL) AS last_accepted,
      (SELECT count(*) FROM mail_suppressions) AS blocked FROM outbox`);
    return { ...counts, sender: env.MAIL_FROM || null,
      transport: env.NODE_ENV === "production" || env.MAIL_ECS_ROLE_NAME || env.MAIL_ACCESS_KEY_ID ? "aliyun" : "capture",
      templates: templates.map(t => ({ ...t, fields: variables[t.kind as MailKind] })),
    };
  });
  app.post("/api/v1/admin/mail/templates/:kind", async (req: any) => {
    const u = await staff(db, req);
    const kind = req.params.kind as MailKind;
    if (!Object.hasOwn(variables, kind)) fail(404, "找不到模板");
    const subject = string(req.body?.subject, 120), body = string(req.body?.body, 2200);
    const version = integer(req.body?.revision, 1, 2147483646);
    validateTemplate(kind, subject, body);
    return db.transaction(async tx => {
      const result = await one(tx, "UPDATE mail_templates SET subject=$2,body=$3,revision=revision+1 WHERE kind=$1 AND revision=$4 RETURNING revision", [kind, subject, body, version]);
      if (!result) fail(409, "其他管理员已修改模板，请刷新后重试");
      await audit(tx, u.id, "mail.template_updated", { kind, revision: result.revision });
      return { ok: true };
    });
  });
  app.post("/api/v1/admin/mail/history", async (req: any) => {
    const u = await staff(db, req);
    const name = username(req.body?.username);
    const before = req.body?.before == null ? null : string(req.body.before, 20);
    if (before && !/^[0-9]{1,18}$/.test(before)) fail(400, "记录页码无效");
    return db.transaction(async tx => {
      const owner = await one(tx, "SELECT id FROM people WHERE realm='student' AND username=$1", [name]);
      if (!owner) fail(404, "找不到学生账号");
      const jobs = await rows(tx, `SELECT id,template_kind,subject,recipient,attempts,due,delivered,stop_reason,failure,provider_request_id
        FROM outbox WHERE owner_id=$1 AND ($2::bigint IS NULL OR id<$2) ORDER BY id DESC LIMIT 51`, [owner.id, before]);
      await audit(tx, u.id, "mail.history_viewed", { user: owner.id });
      return { jobs: jobs.slice(0, 50), next: jobs.length > 50 ? String(jobs[49].id) : null };
    });
  });
  app.post("/api/v1/admin/mail/suppressions", async (req: any) => {
    await staff(db, req);
    const address = req.body?.address ? emailAddress(req.body.address) : null;
    const after = req.body?.after ? emailAddress(req.body.after) : null;
    const entries = await rows(db, `SELECT address,reason,created FROM mail_suppressions
      WHERE ($1::text IS NULL OR address=$1) AND ($2::text IS NULL OR address>$2) ORDER BY address LIMIT 51`, [address, after]);
    return { entries: entries.slice(0, 50), next: entries.length > 50 ? entries[49].address : null };
  });
  app.post("/api/v1/admin/mail/suppression", async (req: any) => {
    const u = await staff(db, req);
    const address = emailAddress(req.body?.address), action = req.body?.action;
    if (action !== "block" && action !== "release") fail(400, "请选择操作");
    const reason = action === "block" ? string(req.body?.reason, 160) : "";
    return db.transaction(async tx => {
      if (action === "block") {
        await tx.query(`INSERT INTO mail_suppressions VALUES($1,$2,$3)
          ON CONFLICT(address) DO UPDATE SET reason=excluded.reason`, [address, reason, Date.now()]);
        await tx.query(`UPDATE outbox SET stopped_at=$2,stop_reason='suppressed',credential_digest=NULL,
          body=CASE WHEN template_kind IN ('verify','reset') OR job_key LIKE 'verify:%' OR job_key LIKE 'reset:%'
          OR subject IN ('NYP 2027 邮箱验证码','重置 NYP 密码') THEN '' ELSE body END
          WHERE lower(recipient)=$1 AND delivered IS NULL AND stopped_at IS NULL`, [address, Date.now()]);
      } else {
        await tx.query("DELETE FROM mail_suppressions WHERE address=$1", [address]);
      }
      await audit(tx, u.id, "mail.suppression_" + action, {
        addressHash: createHash("sha256").update(address).digest("hex"),
      });
      return { ok: true };
    });
  });
}

import { isSingleMailbox } from "../api/email-address.ts";
import { createHmac, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { audit, one, type Store } from "../api/db.ts";

type MailConfig = Record<string, string | undefined>;
type MailJob = {
  id: number | string;
  recipient: string;
  subject: string;
  body: string;
  html_body?: string | null;
};
type SigningCredentials = { id: string; secret: string; token?: string };
const ecsMetadata = "http://100.100.100.200/latest";
let roleCache:
  | { role: string; expires: number; credentials: SigningCredentials }
  | undefined;

const escape = (v: string) =>
  encodeURIComponent(v).replace(
    /[!'()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
  );

async function credentials(
  env: MailConfig,
  fetcher: typeof fetch,
): Promise<SigningCredentials> {
  if (
    env.MAIL_ACCESS_KEY_ID ||
    env.MAIL_ACCESS_KEY_SECRET ||
    env.MAIL_SECURITY_TOKEN
  ) {
    if (
      !env.MAIL_ACCESS_KEY_ID ||
      !env.MAIL_ACCESS_KEY_SECRET ||
      env.MAIL_ECS_ROLE_NAME
    ) {
      throw Error("Choose one complete Direct Mail credential configuration");
    }
    return {
      id: env.MAIL_ACCESS_KEY_ID,
      secret: env.MAIL_ACCESS_KEY_SECRET,
      token: env.MAIL_SECURITY_TOKEN,
    };
  }
  const role = env.MAIL_ECS_ROLE_NAME;
  if (!role || !/^[a-zA-Z0-9.-]{1,64}$/.test(role))
    throw Error("Mail credentials missing");
  if (roleCache?.role === role && Date.now() + 120000 < roleCache.expires)
    return roleCache.credentials;

  const tokenResponse = await fetcher(ecsMetadata + "/api/token", {
    method: "PUT",
    headers: { "X-aliyun-ecs-metadata-token-ttl-seconds": "60" },
    redirect: "error",
    signal: AbortSignal.timeout(2000),
  });
  if (!tokenResponse.ok) throw Error("ECS identity unavailable");
  const response = await fetcher(
    ecsMetadata + "/meta-data/ram/security-credentials/" + role,
    {
      headers: { "X-aliyun-ecs-metadata-token": await tokenResponse.text() },
      redirect: "error",
      signal: AbortSignal.timeout(2000),
    },
  );
  if (!response.ok) throw Error("ECS role unavailable");
  const identity = await response.json(),
    expires = Date.parse(identity.Expiration);
  if (
    identity.Code !== "Success" ||
    !identity.AccessKeyId ||
    !identity.AccessKeySecret ||
    !identity.SecurityToken ||
    !Number.isFinite(expires) ||
    expires <= Date.now()
  ) {
    throw Error("Invalid ECS role credentials");
  }
  const result = {
    id: identity.AccessKeyId,
    secret: identity.AccessKeySecret,
    token: identity.SecurityToken,
  };
  roleCache = { role, expires, credentials: result };
  return result;
}
export async function send(
  job: MailJob,
  env: MailConfig,
  fetcher: typeof fetch = fetch,
) {
  if (!isSingleMailbox(job.recipient))
    throw Error("Expected one email recipient");
  if (
    env.NODE_ENV !== "production" &&
    !env.MAIL_ACCESS_KEY_ID &&
    !env.MAIL_ACCESS_KEY_SECRET &&
    !env.MAIL_SECURITY_TOKEN &&
    !env.MAIL_ECS_ROLE_NAME
  ) {
    const dir = env.MAIL_CAPTURE_DIR || ".data/mail";
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(
      dir + "/" + job.id + ".json",
      JSON.stringify({
        to: job.recipient,
        subject: job.subject,
        text: job.body,
        ...(job.html_body ? { html: job.html_body } : {}),
      }),
      { mode: 0o600 },
    );
    return;
  }
  if (!env.MAIL_FROM || !env.MAIL_ENDPOINT)
    throw Error("Mail configuration incomplete");
  const url = new URL(env.MAIL_ENDPOINT);
  if (
    url.protocol !== "https:" ||
    !/^dm(?:\.[a-z0-9-]+)?\.aliyuncs\.com$/.test(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw Error("Invalid Direct Mail endpoint");

  const identity = await credentials(env, fetcher);
  const p: Record<string, string> = {
    Action: "SingleSendMail",
    Version:
      !env.MAIL_REGION || env.MAIL_REGION === "cn-hangzhou"
        ? "2015-11-23"
        : "2017-06-22",
    Format: "JSON",
    AccessKeyId: identity.id,
    ...(identity.token ? { SecurityToken: identity.token } : {}),
    SignatureMethod: "HMAC-SHA1",
    SignatureVersion: "1.0",
    SignatureNonce: randomUUID(),
    Timestamp: new Date().toISOString().replace(/\.\d{3}/, ""),
    AccountName: env.MAIL_FROM,
    AddressType: "1",
    ReplyToAddress: "false",
    ToAddress: job.recipient,
    Subject: job.subject,
    ...(job.html_body ? { HtmlBody: job.html_body } : { TextBody: job.body }),
    RegionId: env.MAIL_REGION || "cn-hangzhou",
  };
  const canon = Object.keys(p)
    .sort()
    .map((k) => escape(k) + "=" + escape(p[k]))
    .join("&");
  p.Signature = createHmac("sha1", identity.secret + "&")
    .update("POST&%2F&" + escape(canon))
    .digest("base64");
  const r = await fetcher(url, {
    method: "POST",
    body: new URLSearchParams(p),
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  const body = await r.json();
  if (!r.ok || body.Code || !body.RequestId) {
    const code = String(body.Code || r.status);
    throw new Error("Direct Mail rejected send", {
      cause: /^[\w.-]{1,100}$/.test(code) ? code : undefined,
    });
  }
  return String(body.RequestId);
}

// Earlier releases queued attendee verification, sign-in, and email reset messages.
function retiredCredential(job: { job_key: string; template_kind: string | null; subject: string }) {
  if (job.template_kind === "verify" || job.template_kind === "reset" ||
      /^(verify|signin|reset):/.test(job.job_key)) return true;
  return /^[a-f0-9-]{36}$/i.test(job.job_key) &&
    (job.subject === "NYP 2027 邮箱验证码" || job.subject === "重置 NYP 密码");
}

export async function processMail(
  db: Store,
  env: MailConfig,
  fetcher: typeof fetch = fetch,
) {
  return db.transaction(async (tx) => {
    const job = await one(
      tx,
      "SELECT * FROM outbox WHERE due<=$1 AND delivered IS NULL AND stopped_at IS NULL ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED",
      [Date.now()],
    );
    if (!job) return false;
    const credential = retiredCredential(job);
    const blocked = await one(tx, "SELECT 1 FROM mail_suppressions WHERE address=lower($1)", [job.recipient]);
    if (blocked || credential) {
      const reason = blocked ? "suppressed" : "expired";
      await tx.query(
        "UPDATE outbox SET stopped_at=$2,stop_reason=$3,credential_digest=NULL,body=CASE WHEN $4 THEN '' ELSE body END WHERE id=$1",
        [job.id, Date.now(), reason, credential],
      );
      await audit(tx, "mail-worker", blocked ? "mail.suppressed" : "mail.credential_expired", {
        job: String(job.id),
      });
      return true;
    }
    try {
      const receipt = await send(job, env, fetcher);
      await tx.query(
        "UPDATE outbox SET delivered=$2,attempts=attempts+1,failure=NULL,provider_request_id=$3,credential_digest=NULL WHERE id=$1",
        [job.id, Date.now(), receipt || null],
      );
    } catch (err) {
      const code =
        err instanceof Error &&
        err.message === "Direct Mail rejected send" &&
        typeof err.cause === "string"
          ? err.cause
          : "Delivery failed";
      await tx.query(
        "UPDATE outbox SET attempts=attempts+1,failure=$3,due=$2 WHERE id=$1",
        [
          job.id,
          Date.now() +
            Math.min(3600000, 10000 * 2 ** Math.min(job.attempts, 8)),
          code,
        ],
      );
    }
    return true;
  });
}

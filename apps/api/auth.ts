import { staffPasskeys } from "./staff-passkeys.ts";
import { isSingleMailbox } from "./email-address.ts";
import {
  randomBytes,
  randomUUID,
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { argon2idAsync } from "@noble/hashes/argon2";
import { one, fail, string, mail, audit, type Query, type Store } from "./db.ts";
export const token = () => randomBytes(32).toString("hex");
export const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const opts = { t: 3, m: 19456, p: 1, dkLen: 32 };
export async function passwordHash(
  password: string,
  salt = randomBytes(16).toString("hex"),
) {
  const derived = await argon2idAsync(password, Buffer.from(salt, "hex"), opts);
  return salt + "." + Buffer.from(derived).toString("hex");
}
const equal = (a: string, b: string) =>
  timingSafeEqual(Buffer.from(hash(a), "hex"), Buffer.from(hash(b), "hex"));
export function username(input: unknown) {
  const s = string(input, 32).toLowerCase();
  if (!/^[a-z0-9_]{3,32}$/.test(s))
    fail(400, "用户名须为 3 至 32 位字母、数字或下划线");
  return s;
}
// Attendees identify themselves by saved real name or email (owner decision,
// 9 December 2026). There is no attendee username or password. A name or email
// shared by several accounts identifies nobody.
async function attendeeMatches(db: Query, identifier: string) {
  const field = identifier.includes("@") ? "lower(btrim(profile->>'email'))" : "lower(btrim(profile->>'realName'))";
  return (await db.query(
    "SELECT * FROM people WHERE realm='student' AND " + field + "=$1 ORDER BY id LIMIT 2",
    [identifier],
  )).rows;
}
function buyerDetails(body: any) {
  const email = string(body?.email, 254).toLowerCase(),
    realName = string(body?.realName, 80),
    className = string(body?.className, 60);
  if (!isSingleMailbox(email)) fail(400, "请输入有效邮箱");
  return { email, realName, className };
}

export function totp(secret: string, step: number) {
  const bits = [...secret.toUpperCase()]
    .map((c) => {
      const i = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c);
      if (i < 0) throw Error("Invalid base32");
      return i.toString(2).padStart(5, "0");
    })
    .join("");
  const key = Buffer.from(
    (bits.match(/.{8}/g) || []).map((s) => parseInt(s, 2)),
  );
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", key).update(time).digest(),
    offset = mac[19] & 15;
  return ((mac.readUInt32BE(offset) & 0x7fffffff) % 1000000)
    .toString()
    .padStart(6, "0");
}
export function cookie(req: any, name: string) {
  return (
    (req.headers.cookie || "")
      .split(";")
      .map((s: string) => s.trim())
      .find((s: string) => s.startsWith(name + "="))
      ?.slice(name.length + 1) || ""
  );
}
export async function session(db: Store, req: any, realm = "student") {
  const who = await one(
    db,
    "SELECT u.id,u.username,u.profile,u.realm,u.role,s.authenticated FROM sessions s JOIN people u ON u.id=s.user_id WHERE s.digest=$1 AND s.expires>$2 AND u.realm=$3",
    [hash(cookie(req, "nyp_" + realm)), Date.now(), realm],
  );
  if (!who) fail(401, "请先登录");
  return who;
}
export async function staff(db: Store, req: any, roles = ["admin"]) {
  const who = await session(db, req, "staff");
  if (!roles.includes(who.role)) fail(403, "当前账号无此权限");
  return who;
}
export async function limit(db: Query, key: string, max: number, ms: number) {
  const now = Date.now();
  const r = await one(
    db,
    "INSERT INTO rate_limits(key,count,expires) VALUES($1,1,$2) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN rate_limits.expires<=$3 THEN 1 ELSE rate_limits.count+1 END, expires=CASE WHEN rate_limits.expires<=$3 THEN $2 ELSE rate_limits.expires END RETURNING count",
    [hash(key), now + ms, now],
  );
  if (r.count > max) fail(429, "请求过于频繁，请稍后重试");
}
export function identity(
  app: any,
  db: Store,
  prod: boolean,
  adminOrigin: string,
  publicOrigin: string,
  alertRecipients: string[] = [],
) {
  function host(req: any, realm: string) {
    if (
      prod &&
      req.hostname !==
        new URL(realm === "staff" ? adminOrigin : publicOrigin).hostname
    )
      fail(403, "请从对应入口登录");
  }
  function setCookie(reply: any, realm: string, v: string, age: number) {
    reply.header(
      "Set-Cookie",
      "nyp_" +
        realm +
        "=" +
        v +
        "; HttpOnly; SameSite=Lax; Path=/; Max-Age=" +
        age +
        (prod ? "; Secure" : ""),
    );
  }
  async function issue(tx: any, id: string, realm: string, reply: any) {
    const raw = token(),
      age = realm === "staff" ? 1800 : 14 * 86400;
    await tx.query("INSERT INTO sessions VALUES($1,$2,$3,$4)", [
      hash(raw),
      id,
      Date.now() + age * 1000,
      Date.now(),
    ]);
    setCookie(reply, realm, raw, age);
  }
  async function staffPassword(req:any) {
    host(req,"staff");
    const realm="staff";
    const name = username(req.body?.username);
    await limit(db, realm + ":ip:" + req.ip, 80, 300000);
    await limit(db, realm + ":name:" + name, 15, 300000);
    const who = await one(
      db, "SELECT * FROM people WHERE username=$1 AND realm=$2", [name, realm],
    );
    const digest =
      who?.password_hash?.includes(".") ? who.password_hash : "00000000000000000000000000000000.invalid";
    // Provisioning validates new passwords. A staff login must also accept an
    // existing credential rotated by the administrator outside that flow.
    const supplied = req.body?.password;
    if (typeof supplied !== "string" || !supplied.length || supplied.length > 128)
      fail(401, "登录信息无效");
    const match = await passwordHash(supplied, digest.split(".")[0]);
    if (!who || who.role === "revoked" || !equal(match, digest)) {
      await audit(db, who?.id || "unknown", "staff.login_failed");
      fail(401, "登录信息无效");
    }
    return who;
  }
  async function finishStaffLogin(tx:Query,who:any,req:any,reply:any,method:string){
    const device = createHmac("sha256", who.password_hash)
      .update(
        [req.ip, String(req.headers["user-agent"] || "")].join("\n"),
      )
      .digest("hex");
    const known = await one(
      tx,
      "SELECT id FROM audit WHERE actor=$1 AND action='staff.login' AND detail->>'device'=$2 LIMIT 1",
      [who.id, device],
    );
    if (!known) {
      await audit(tx, who.id, "staff.new_device");
      for (const address of alertRecipients)
        await mail(
          tx,
          "staff-device:" + randomUUID(),
          address,
          "NYP 管理登录提醒 / Staff sign-in alert",
          `工作人员 ${who.username} 已在新设备或网络完成二步验证，请在管理后台核对审计记录。\n\n` +
            `${who.username} completed two-factor sign-in on a new device or network. Review the audit record in the staff console.`,
        );
    }
    await audit(tx, who.id, "staff.login", { device, method });
    await issue(tx,who.id,"staff",reply);
  }
  staffPasskeys(app, db, adminOrigin, prod, staffPassword, finishStaffLogin);
  // First visit: the buyer's details create the account and sign it in.
  app.post("/api/v1/auth/register", async (req: any, reply: any) => {
    host(req, "student");
    await limit(db, "register:" + req.ip, 30, 600000);
    const details = buyerDetails(req.body);
    return db.transaction(async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["attendee:" + details.email]);
      const existing = await attendeeMatches(tx, details.email);
      if (existing.length > 1) fail(409, "该邮箱对应多个账号，请联系工作人员");
      if (existing[0]?.role === "revoked") fail(403, "此账号已停用，请联系工作人员");
      // Anyone may already sign in by email, so a known email simply signs in.
      if (existing[0]) {
        await issue(tx, existing[0].id, "student", reply);
        return { existing: true };
      }
      const id = randomUUID();
      await tx.query(
        "INSERT INTO people(id,username,password_hash,realm,role,profile) VALUES($1,$2,'!','student','student',$3)",
        [id, "p_" + id.replaceAll("-", ""), JSON.stringify(details)],
      );
      await audit(tx, id, "participant.created");
      await issue(tx, id, "student", reply);
      return { existing: false };
    });
  });
  for (const realm of ["student", "staff"]) {
    const path = realm === "staff" ? "/api/v1/admin/auth" : "/api/v1/auth";
    app.post(path + "/login", async (req: any, reply: any) => {
      host(req, realm);
      if (realm === "student") {
        // An attendee types a real name or email. "username" is the field older cached pages send.
        const identifier = string(req.body?.identifier ?? req.body?.username, 254).toLowerCase();
        await limit(db, "student:ip:" + req.ip, 80, 300000);
        await limit(db, "student:name:" + identifier, 15, 300000);
        const matches = await attendeeMatches(db, identifier);
        if (!matches.length) return { found: false };
        if (matches.length > 1)
          fail(409, identifier.includes("@") ? "该邮箱对应多个账号，请联系工作人员" : "有多位同名同学，请输入你的邮箱");
        if (matches[0].role === "revoked") fail(403, "此账号已停用，请联系工作人员");
        await issue(db, matches[0].id, realm, reply);
        return { found: true };
      }
      const who = await staffPassword(req);
      const issued = await db.transaction(async (tx) => {
        if (realm === "staff") {
          const step = Math.floor(Date.now() / 30000);
          const accepted = [step - 1, step, step + 1].find((n) =>
            equal(totp(who.totp, n), String(req.body.code)),
          );
          if (
            accepted === undefined ||
            !(await one(
              tx,
              "UPDATE people SET last_step=$1 WHERE id=$2 AND last_step<$1 RETURNING id",
              [accepted, who.id],
            ))
          ) {
            await audit(tx, who.id, "staff.mfa_failed");
            return false;
          }
          await finishStaffLogin(tx,who,req,reply,"totp");
        }
        return true;
      });
      if (!issued) fail(401, "验证器代码无效");
      return { username: who.username, role: who.role };
    });
    app.post(path + "/logout", async (req: any, reply: any) => {
      await db.query("DELETE FROM sessions WHERE digest=$1", [
        hash(cookie(req, "nyp_" + realm)),
      ]);
      setCookie(reply, realm, "", 0);
      return { ok: true };
    });
  }
  app.get("/api/v1/me/profile", async (req: any) => {
    const u = await session(db, req);
    return { ...u.profile };
  });
  app.patch("/api/v1/me/profile", async (req: any) => {
    const who = await session(db, req),
      { email, realName, className } = buyerDetails(req.body);
    await db.transaction(async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["attendee:" + email]);
      if (await one(tx, "SELECT id FROM people WHERE realm='student' AND id<>$1 AND lower(btrim(profile->>'email'))=$2 LIMIT 1", [who.id, email]))
        fail(409, "该邮箱已被其他账号使用");
      await tx.query("UPDATE people SET profile=$1 WHERE id=$2", [
        JSON.stringify({ email, realName, className }),
        who.id,
      ]);
      await audit(tx, who.id, "profile.updated");
    });
    return { email, realName, className };
  });
}

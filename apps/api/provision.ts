import { randomUUID } from "node:crypto";
import { database } from "./db.ts";
import { passwordHash, username } from "./auth.ts";
const [name, role = "admin"] = process.argv.slice(2);
const pass = process.env.STAFF_PASSWORD,
  secret = process.env.STAFF_TOTP_SECRET;
if (
  !pass ||
  pass.length < 12 ||
  pass.length > 128 ||
  !secret ||
  !/^[A-Z2-7]{32,64}$/.test(secret) ||
  !["admin", "claims", "finance", "operator", "moderator"].includes(role)
)
  throw Error(
    "Set STAFF_PASSWORD and STAFF_TOTP_SECRET (32–64 base32 characters). Supply username and role.",
  );
const db = await database(
  process.env.DATABASE_URL,
  process.env.DATA_DIR || ".data/postgres",
);
try {
  await db.query(
    "INSERT INTO people(id,username,password_hash,role,totp,realm) VALUES($1,$2,$3,$4,$5,'staff')",
    [randomUUID(), username(name), await passwordHash(pass), role, secret],
  );
  console.log("Staff account created.");
} finally {
  await db.close();
}

import { sign, verify, randomUUID } from "node:crypto";
export function issuePass(
  sub: string,
  role: string,
  key: string,
  ttlMs: number,
) {
  const data = Buffer.from(
    JSON.stringify({
      sub,
      role,
      aud: "nyp-2027-venue",
      exp: Date.now() + ttlMs,
      jti: randomUUID(),
    }),
  ).toString("base64url");
  return data + "." + sign(null, Buffer.from(data), key).toString("base64url");
}
export function checkPass(raw: string, key: string) {
  const [data, sig, extra] = raw.split(".");
  if (
    extra ||
    !data ||
    !sig ||
    !verify(null, Buffer.from(data), key, Buffer.from(sig, "base64url"))
  )
    return null;
  const p = JSON.parse(Buffer.from(data, "base64url").toString());
  return p.aud === "nyp-2027-venue" &&
    Number(p.exp) > Date.now() &&
    typeof p.sub === "string"
    ? p
    : null;
}

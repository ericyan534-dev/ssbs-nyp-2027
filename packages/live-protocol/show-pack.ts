import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  sign,
  verify,
  createHash,
  createHmac,
} from "node:crypto";
export type SignedPack = {
  version: number;
  digest: string;
  iv: string;
  tag: string;
  ciphertext: string;
  signature: string;
};
export function sealPack(
  payload: object,
  secret: string,
  privateKey: string,
): SignedPack {
  const key = Buffer.from(secret, "hex");
  if (key.length !== 32) throw Error("SHOW_PACK_KEY must be 32 bytes");
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key, iv),
    plain = Buffer.from(JSON.stringify(payload));
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const signed = {
    version: 1,
    digest: createHash("sha256").update(plain).digest("hex"),
    iv: iv.toString("hex"),
    tag: cipher.getAuthTag().toString("hex"),
    ciphertext: encrypted.toString("base64"),
  };
  return {
    ...signed,
    signature: sign(
      null,
      Buffer.from(JSON.stringify(signed)),
      privateKey,
    ).toString("base64"),
  };
}
export function openPack(pack: SignedPack, secret: string, key: string) {
  const { version, digest, iv, tag, ciphertext, signature } = pack;
  const signed = { version, digest, iv, tag, ciphertext };
  if (
    version !== 1 ||
    !verify(
      null,
      Buffer.from(JSON.stringify(signed)),
      key,
      Buffer.from(signature, "base64"),
    )
  )
    throw Error("Show pack signature invalid");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(secret, "hex"),
    Buffer.from(iv, "hex"),
  );
  cipher.setAuthTag(Buffer.from(tag, "hex"));
  const plain = Buffer.concat([
    cipher.update(Buffer.from(ciphertext, "base64")),
    cipher.final(),
  ]);
  if (createHash("sha256").update(plain).digest("hex") !== digest)
    throw Error("Show pack digest invalid");
  return JSON.parse(plain.toString());
}

// Bind each ticket separately so even entries of the same person cannot be linked in a frozen pack.
export function ownerTag(
  secret: string,
  commitment: string,
  entry: string,
  subject: string,
) {
  if (
    !/^[a-f0-9]{64}$/i.test(secret) ||
    !/^[a-f0-9]{64}$/.test(commitment) ||
    !/^[0-9]{8,}$/.test(entry) ||
    typeof subject !== "string" ||
    !subject
  )
    throw Error("Invalid ticket ownership input");
  return createHmac("sha256", Buffer.from(secret, "hex"))
    .update(
      JSON.stringify([
        "ssbs-nyp-2027-entry-owner-v1",
        commitment,
        entry,
        subject,
      ]),
    )
    .digest("hex");
}

export const retiredPackSchema = `
  CREATE TABLE IF NOT EXISTS retired_showpack(id INTEGER PRIMARY KEY CHECK(id=1),commitment TEXT NOT NULL,approval TEXT NOT NULL,at INTEGER NOT NULL);
  CREATE TRIGGER IF NOT EXISTS prevent_retired_showpack BEFORE INSERT ON showpack
  WHEN EXISTS(SELECT 1 FROM retired_showpack) BEGIN SELECT RAISE(ABORT,'show pack retired'); END;
`;

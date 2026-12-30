import { sha256 } from "@noble/hashes/sha256";
import { hmac } from "@noble/hashes/hmac";
import {
  bytesToHex,
  hexToBytes,
  concatBytes,
  utf8ToBytes,
} from "@noble/hashes/utils";
import { bls12_381 } from "@noble/curves/bls12-381";
export const chain =
  "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971";
const publicKey =
  "83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a";
const genesis = 1692803367000;
const period = 3000;
export const currentRound = (time: number) => 1 + Math.floor((time - genesis) / period);
export const roundTime = (round: number) => genesis + (round - 1) * period;
function uint64(n: number) {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n));
  return b;
}
export function verifyBeacon(b: any, round: number) {
  try {
    return (
      b?.round === round &&
      typeof b.signature === "string" &&
      /^[a-f0-9]{96}$/.test(b.signature) &&
      Number.isSafeInteger(round) &&
      round > 0 &&
      bytesToHex(sha256(hexToBytes(b.signature))) === b.randomness &&
      bls12_381.verifyShortSignature(
        b.signature,
        sha256(uint64(round)),
        publicKey,
        { DST: "BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_" },
      )
    );
  } catch {
    return false;
  }
}
export function manifestHash(entries: string[], nonce: string, buyerHashes?: string[]) {
  if (
    !/^[a-f0-9]{64}$/.test(nonce) ||
    new Set(entries).size !== entries.length ||
    entries.some((e) => typeof e !== "string" || e === "00000000" || !/^(?:[0-9]{8}|[1-9][0-9]{8,})$/.test(e))
  )
    throw Error("Invalid manifest");
  // Version 2 binds each sorted ticket to an independently salted buyer
  // commitment before the public beacon exists. Version 1 remains replayable.
  if (buyerHashes !== undefined) {
    if (!Array.isArray(buyerHashes) || buyerHashes.length !== entries.length ||
        buyerHashes.some(h => typeof h !== "string" || !/^[a-f0-9]{64}$/.test(h)) ||
        entries.some((n, i) => i > 0 && entries[i - 1] >= n))
      throw Error("Invalid buyer commitments");
    const records = entries.map((n,i) => n + ":" + buyerHashes[i] + "\n");
    return bytesToHex(sha256(utf8ToBytes("SSBS-NYP-2027-V2\n" + nonce + "\n" + records.join(""))));
  }
  return bytesToHex(
    sha256(
      concatBytes(
        hexToBytes(nonce),
        utf8ToBytes([...entries].sort().join("\n") + "\n"),
      ),
    ),
  );
}
export function permutation(
  entries: string[],
  nonce: string,
  round: number,
  randomness: string,
  buyerHashes?: string[],
) {
  const ordered = [...entries].sort(),
    digest = manifestHash(entries, nonce, buyerHashes);
  const seed = sha256(
    concatBytes(
      utf8ToBytes(buyerHashes ? "SSBS-NYP-2027-V2\0" : "SSBS-NYP-2027-V1\0"),
      hexToBytes(nonce),
      hexToBytes(digest),
      uint64(round),
      hexToBytes(randomness),
    ),
  );
  let counter = 0,
    offset = 32,
    block: Uint8Array = new Uint8Array();
  function word() {
    if (offset === 32) {
      block = hmac(sha256, seed, uint64(counter++));
      offset = 0;
    }
    const v = new DataView(
      block.buffer,
      block.byteOffset + offset,
      4,
    ).getUint32(0);
    offset += 4;
    return v;
  }
  for (let i = ordered.length - 1; i > 0; i--) {
    const upper = i + 1,
      limit = 2 ** 32 - (2 ** 32 % upper);
    let n = word();
    while (n >= limit) n = word();
    const j = n % upper;
    [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
  }
  return ordered;
}
export function validSlots(slots: any) {
  if (!Array.isArray(slots) || !slots.length) return false;
    const ids = new Set<string>();
    let lastSequence = 0;
    for (const s of slots) {
      if (
        !s ||
        typeof s.id !== "string" ||
        !s.id ||
        ids.has(s.id) ||
        !Number.isSafeInteger(s.seq) ||
        s.seq <= lastSequence ||
        typeof s.title !== "string" ||
        !s.title ||
        !["TOP", "FIRST", "SECOND", "THIRD", "SPECIAL"].includes(s.tier) ||
        !["LIVE", "POST_EVENT"].includes(s.mode) ||
        (s.mode === "POST_EVENT" && s.tier !== "SPECIAL")
      )
        return false;
      ids.add(s.id);
      lastSequence = s.seq;
    }
  return true;
}
// An opening is a random per-draw buyer tag followed by a fresh salt for this
// ticket. Only openings for the scanned prefix of the shuffle are published.
function buyerHash(opening: string) {
  if (typeof opening !== "string" || !/^[0-9a-f]{128}$/.test(opening))
    throw Error("Invalid buyer opening");
  return bytesToHex(sha256(hexToBytes(opening)));
}

export function frozenBuyerHashes(frozen: any, count: number) {
  if (frozen.version === 1 && frozen.buyerRows === undefined) return undefined;
  const rows: string[] = frozen.buyerRows;
  if (frozen.version !== 2 || !Array.isArray(rows) || rows.length !== frozen.entries.length)
    throw Error("Invalid frozen buyers");
  const hashes = rows.map(buyerHash);
  if (new Set(rows.map(row => row.slice(0,64))).size < count)
    throw Error("Not enough distinct buyers");
  return hashes;
}

// Scan one permutation, in prize order, with one set across all prize tiers.
// Never resample a round, renumber tickets, or reset the set at the interlude.
function select(entries: string[], order: string[], count: number, hashes: string[],
                opening: (position: number, scanned: number) => string) {
  const positions = new Map(entries.map((number,i) => [number,i]));
  const seen = new Set<string>(), numbers: string[] = [], buyerChecks: string[] = [];
  for (const number of order) {
    const pos = positions.get(number)!;
    const check = opening(pos, buyerChecks.length);
    if (buyerHash(check) !== hashes[pos]) throw Error("Wrong ticket owner commitment");
    buyerChecks.push(check);
    const tag = check.slice(0,64);
    if (seen.has(tag)) continue;
    seen.add(tag);
    numbers.push(number);
    if (numbers.length === count) return {numbers, buyerChecks};
  }
  throw Error("Not enough distinct buyers");
}

export function assignNumbers(frozen: any, randomness: string, count: number) {
  const hashes = frozenBuyerHashes(frozen, count);
  if (manifestHash(frozen.entries, frozen.nonce, hashes) !== frozen.digest)
    throw Error("Invalid frozen manifest");
  const order = permutation(frozen.entries, frozen.nonce, frozen.round, randomness, hashes);
  if (!hashes) return {numbers: order.slice(0, count), evidence: {}};
  const {numbers, buyerChecks} = select(frozen.entries, order, count, hashes, i => frozen.buyerRows[i]);
  return {numbers, evidence: {buyerHashes: hashes, buyerChecks}};
}

export function verifyProof(proof: any, frozen?: any) {
  try {
    if (
      proof?.chain !== chain ||
      ![1, 2].includes(proof.version) ||
      "buyerRows" in proof ||
      (proof.version === 2
        ? !Array.isArray(proof.buyerHashes) || !Array.isArray(proof.buyerChecks)
        : "buyerHashes" in proof || "buyerChecks" in proof) ||
      !Array.isArray(proof.entries) ||
      !validSlots(proof.slots) ||
      !Array.isArray(proof.winners) ||
      !proof.slots.length ||
      proof.total !== proof.entries.length ||
      proof.slots.length > proof.total ||
      proof.slots.length !== proof.winners.length ||
      proof.digest !== manifestHash(proof.entries, proof.nonce, proof.buyerHashes) ||
      !verifyBeacon(proof.beacon, proof.round)
    )
      return false;
    if (frozen !== undefined) {
      if (
        !frozen ||
        (frozen.phase !== undefined && frozen.phase !== "FROZEN") ||
        ["nonce", "entries", "winners", "beacon", "buyerRows", "buyerHashes", "buyerChecks"].some((field) => field in frozen) ||
        ["digest", "total", "round", "version", "chain"].some(
          (k) => frozen[k] !== proof[k],
        ) ||
        !Array.isArray(frozen.slots) ||
        frozen.slots.length !== proof.slots.length ||
        frozen.slots.some((s: any, i: number) =>
          ["id", "seq", "title", "tier", "mode"].some(
            (k) => s[k] !== proof.slots[i][k],
          ),
        )
      )
        return false;
    }
    let sequence = permutation(
      proof.entries,
      proof.nonce,
      proof.round,
      proof.beacon.randomness,
      proof.buyerHashes,
    );
    if (proof.version === 2) {
      const selected = select(proof.entries, sequence, proof.slots.length,
        proof.buyerHashes, (_, i) => proof.buyerChecks[i]);
      if (selected.buyerChecks.length !== proof.buyerChecks.length) return false;
      sequence = selected.numbers;
    }
    return proof.winners.every(
      (w: any, i: number) =>
        w?.id === proof.slots[i].id && w.number === sequence[i],
    );
  } catch {
    return false;
  }
}

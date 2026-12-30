import {
  assignNumbers, frozenBuyerHashes, manifestHash, validSlots, verifyBeacon,
} from "../../packages/lottery-verifier/index.ts";
import { fail, type Query } from "./db.ts";
import { token } from "./auth.ts";

export type DrawTicket = {number:string; buyer:string};

// Account IDs are used only to group entries inside the transaction. They
// never go in a frozen record, a stage pack, or the published proof.
export function freezeTickets(tickets: DrawTicket[], round: number, count: number) {
  const tags = new Map<string,string>();
  const entries = tickets.map(t => t.number);
  const buyerRows = tickets.map(({buyer}) => {
    if (!buyer) fail(409, "抽奖券缺少购票账户");
    if (!tags.has(buyer)) tags.set(buyer,token());
    return tags.get(buyer)! + token();
  });
  if (tags.size < count) fail(409, "有效购票账户数少于奖项数，无法冻结");
  const nonce = token();
  const frozen = {version:2, entries, nonce, round, total:entries.length, buyerRows};
  const digest = manifestHash(entries,nonce,frozenBuyerHashes(frozen,count));
  return {...frozen,digest};
}

// Called under the event row lock, both centrally and on journal replay.
export async function assignFrozen(tx: Query, event: any, beacon: any) {
  const frozen = event.draw;
  if (event.phase !== "FROZEN" || !frozen || !verifyBeacon(beacon, frozen.round))
    fail(409, "信标验证失败或奖项已分配");
  if (!validSlots(event.policy) || event.policy.length > frozen.total ||
      frozen.total !== frozen.entries.length)
    fail(409, "冻结记录核验失败，请检查已存档的摘要");
  const plan = (() => {
    try { return assignNumbers(frozen, beacon.randomness, event.policy.length); }
    catch { return fail(409, "冻结记录核验失败，请检查已存档的摘要"); }
  })();
  for (const [i, slot] of event.policy.entries()) {
    const assigned = await tx.query(
      "UPDATE slots SET winner=$1,claim_key=$2 WHERE id=$3 AND seq=$4 AND winner IS NULL RETURNING id",
      [Number(plan.numbers[i]), token(), slot.id, slot.seq],
    );
    if (assigned.rows.length !== 1) fail(409, "奖项与冻结记录不符");
  }
  const signed = {round: beacon.round, signature: beacon.signature, randomness: beacon.randomness};
  // Never publish the remaining private openings, even after the show.
  const {buyerRows, ...record} = frozen;
  const result = {...record, ...plan.evidence, beacon: signed};
  await tx.query("UPDATE event SET phase='DRAWN',draw=$1", [JSON.stringify(result)]);
  return result;
}

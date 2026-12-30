import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {awardSlots} from "../packages/awards/lineup.ts";
import {chain,permutation,assignNumbers,verifyProof} from "../packages/lottery-verifier/index.ts";
import {freezeTickets} from "../apps/api/draw.ts";
import {numberOf} from "../apps/api/commerce.ts";
const {beacon}=JSON.parse(readFileSync("test-fixtures/quicknet-42-draw.json","utf8"));
test("Exactly one award per account even if most tickets are held by one buyer",()=>{
  // Ten accounts, 91 tickets for the first, one each for the other nine.
  const tickets=Array.from({length:100},(_,i)=>({number:numberOf(i+1),buyer:"account-"+Math.max(0,i-90)}));
  const f=freezeTickets(tickets,beacon.round,10);
  assert.throws(()=>freezeTickets(tickets.slice(0,-1),42,10),/购票账户数/);
  assert.equal(JSON.stringify(f).includes("account-"),false);
  const {numbers,evidence}=assignNumbers(f,beacon.randomness,10);
  const {buyerRows,...header}=f;
  const proof={...header,...evidence,chain,beacon,slots:awardSlots,winners:awardSlots.map((s,i)=>({id:s.id,number:numbers[i]}))};
  const record={chain,version:2,phase:"FROZEN",slots:awardSlots,round:42,total:f.total,digest:f.digest};
  assert(verifyProof(proof,record));
  const owners=new Map(tickets.map(t=>[t.number,t.buyer]));
  const order=permutation(f.entries,f.nonce,42,beacon.randomness,proof.buyerHashes);
  const expected=new Map<string,string>();
  for(const n of order)if(!expected.has(owners.get(n)!))expected.set(owners.get(n)!,n);
  assert.equal(expected.size,10);
  assert.deepEqual(numbers,[...expected.values()]);
  assert.equal(new Set(numbers.map(n=>owners.get(n))).size,10);
  assert.equal(verifyProof({...proof,buyerRows},record),false);
  assert.equal(verifyProof({...proof,buyerChecks:proof.buyerChecks!.slice(1)},record),false);
  assert.equal(verifyProof({...proof,buyerChecks:[...proof.buyerChecks!,buyerRows[0]]},record),false);
  assert.equal(verifyProof({...proof,version:1},record),false);
  assert.equal(verifyProof({...proof,buyerHashes:[...proof.buyerHashes!].reverse()},record),false);
  const altered=structuredClone(proof);
  altered.winners[6].number=altered.winners[0].number;
  assert.equal(verifyProof(altered,record),false);
});

import {DatabaseSync} from "node:sqlite";
import {generateKeyPairSync,createHash,randomBytes} from "node:crypto";
import {ownerTag,sealPack} from "../packages/live-protocol/show-pack.ts";
import {showOperations} from "../apps/venue-node/bridge.ts";

test("Offline stage and server agree across orders and the interlude, including after restart",()=>{
  const keys=generateKeyPairSync("ed25519",{
    privateKeyEncoding:{type:"pkcs8",format:"pem"},publicKeyEncoding:{type:"spki",format:"pem"},
  });
  const tickets=Array.from({length:120},(_,i)=>({number:numberOf(i+1),buyer:"owner-"+(i%10)}));
  const frozen=freezeTickets(tickets,beacon.round,10);
  const db=new DatabaseSync(":memory:");
  try{
    const packKey=randomBytes(32).toString("hex");
    const config={secure:true,packKey,publicKey:keys.publicKey};
    const stage=()=>showOperations(db,config,()=>{});
    const desk=stage();
    const verifierSha256=createHash("sha256").update(readFileSync("dist/verify-offline.html")).digest("hex");
    const ownerTags=tickets.map(t=>ownerTag(packKey,frozen.digest,t.number,t.buyer));
    const stageLabels=tickets.map(t=>({name:t.buyer,room:"11-4"}));
    const base={stageLabels,event:"nyp-2027",commitment:frozen.digest,verifierSha256,slots:awardSlots,ownerTags,media:[]};
    desk.install(sealPack({...base,frozen:{...frozen,chain,slots:awardSlots}},packKey,keys.privateKey));
    assert.equal(desk.canReveal(),false);
    assert.equal(desk.projector().prepared,false);
    assert.throws(()=>desk.prepareBeacon({...beacon,round:43}));
    assert.throws(()=>desk.drawPrepared(frozen.digest,"host"));
    desk.prepareBeacon(beacon);
    assert.equal(desk.projector().phase,"FROZEN");
    assert.equal(desk.canReveal(),false);
    const restarted=stage();
    assert(restarted.projector().prepared);
    assert.throws(()=>restarted.drawPrepared("another-pool","host"));
    restarted.drawPrepared(frozen.digest,"host");
    assert.equal(restarted.projector().prepared,false);
    assert.throws(()=>restarted.drawPrepared(frozen.digest,"host"));
    const {numbers}=assignNumbers(frozen,beacon.randomness,10);
    for(const current of [restarted,stage()]){
      assert(current.canReveal());
      const winners=current.awards();
      assert.deepEqual(winners.map((s:any)=>s.number),numbers);
      assert.equal(new Set(winners.map((s:any)=>tickets[Number(s.number)-1].buyer)).size,10);
      for(const w of winners){
        assert.equal(w.recipientTag,ownerTags[Number(w.number)-1]);
        assert.deepEqual(w.stageLabel,stageLabels[Number(w.number)-1]);
      }
    }
  }finally{db.close()}
});

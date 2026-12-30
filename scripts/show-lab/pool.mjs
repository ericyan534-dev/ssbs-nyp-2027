// Local only. The production assignment transaction runs against two empty,
// in-memory tables. There is no production connection or notification queue.
import {PGlite} from "@electric-sql/pglite";
import {assignFrozen,freezeTickets} from "../../apps/api/draw.ts";
import {numberOf} from "../../apps/api/commerce.ts";
import {chain, currentRound, roundTime, verifyBeacon, verifyProof} from "../../packages/lottery-verifier/index.ts";

import {awardSlots as slots} from "../../packages/awards/lineup.ts";

async function liveBeacon(round) {
  // Only the public chain and round travel outside the Mac.
  return Promise.any(['api.drand.sh','api2.drand.sh','api3.drand.sh'].map(async host=>{
    const res=await fetch('https://'+host+'/'+chain+'/public/'+round,
      {signal:AbortSignal.timeout(4200),redirect:'error',cache:'no-store'});
    if (!res.ok) throw Error('Relay unavailable');
    const beacon=await res.json();
    if (!verifyBeacon(beacon,round)) throw Error('Wrong round or signature');
    return beacon;
  }));
}

export async function createDraw({rows,at,total,excluded,phase,assigned}) {
  const profiles=new Map(rows.map(({id,name,room})=>[numberOf(id),{name,room}]));
  const entries=Array.from(profiles.keys()).sort();
  if (total!==entries.length || rows.length!==total || total<slots.length ||
      rows.some(x=>!x.name?.trim() || !x.room?.trim())) throw Error('Incomplete ticket pool');
  const accounts=new Map(rows.map(({id,buyer})=>[numberOf(id),buyer]));
  const tickets=entries.map(number=>({number,buyer:accounts.get(number)}));
  if(tickets.some(t=>!t.buyer) || new Set(accounts.values()).size<slots.length)
    throw Error("Not enough distinct buyer accounts");
  const db=new PGlite();
  await db.exec(`
    CREATE TABLE slots(id text PRIMARY KEY, seq int UNIQUE, winner bigint, claim_key text);
    CREATE TABLE event(phase text, draw jsonb);
    INSERT INTO event(phase) VALUES ('OPEN');
  `);
  for (const slot of slots) await db.query("INSERT INTO slots(id,seq) VALUES($1,$2)",[slot.id,slot.seq]);
  console.log('Read-only pool', {at,total,excluded,phase,assigned});
  const base={at,total};
  let state={...base,status:'ready',round:0,winners:[]};
  let frozen, timer;
  async function resolveDraw() {
    const commitment=state;
    let beacon;
    try {beacon=await liveBeacon(commitment.round)}
    catch {
      state={...commitment,status:'unavailable'};
      return;
    }
    try {
      const winners=await db.transaction(async tx=>{
        // Each rehearsal starts with a fresh copy of the ten in-memory slots.
        // The production draw deliberately rejects an existing assignment.
        await tx.query("UPDATE slots SET winner=NULL, claim_key=NULL");
        const result=await assignFrozen(tx,{phase:'FROZEN',policy:slots,draw:frozen},beacon);
        const {rows}=await tx.query('SELECT id,winner FROM slots ORDER BY seq');
        const numbers=rows.map(({id,winner})=>({id,number:numberOf(winner)}));
        const proof={...result,slots,chain,beacon,winners:numbers};
        const archived={slots,chain,phase:'FROZEN',version:2,total,round:commitment.round,digest:commitment.digest};
        if (!verifyProof(proof,archived) ||
            new Set(numbers.map(w=>accounts.get(w.number))).size!==slots.length) throw Error('Result mismatch');
        return numbers.map(({number})=>({number,...profiles.get(number)}));
      });
      state={...commitment,status:'drawn',winners};
    }catch {
      state={...commitment,status:'invalid'};
    }
  }
  function schedule() {
    state={...state,status:'waiting'};
    timer=setTimeout(resolveDraw,Math.max(0,state.roundAt+250-Date.now()));
  }
  function start(previous) {
    // Double clicks, browser retries and stale tabs cannot draw twice.
    if (previous!==state.round) return state;
    if (state.status==='unavailable' || state.status==='invalid') schedule();
    if (state.status==='ready' || state.status==='drawn') {
      const round=Math.max(currentRound(Date.now())+2,state.round+1);
      frozen=freezeTickets(tickets,round,slots.length);
      state={...base,round,digest:frozen.digest,roundAt:roundTime(round),status:'waiting',winners:[]};
      schedule();
    }
    return state;
  }
  return {read:()=>state,start,close:async()=>{clearTimeout(timer);profiles.clear();accounts.clear();tickets.length=0;await db.close()}};
}

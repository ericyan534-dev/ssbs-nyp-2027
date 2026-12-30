import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash, createHmac } from 'node:crypto'
import { chain, verifyBeacon, verifyProof, roundTime } from '../packages/lottery-verifier/index.ts'

const file = name => JSON.parse(readFileSync(new URL(name + '.json', import.meta.url)))
const frozen = file('frozen')
const live = process.argv.includes('--live')
async function load(path) {
  if (!live) return file(path.split('/').pop())
  const response = await fetch('https://ssbs.app/api/v1/' + path, {signal: AbortSignal.timeout(20000)})
  if (!response.ok) throw Error(path + ' HTTP ' + response.status)
  return response.json()
}
const [site, s, results] = await Promise.all(['draw/proof','draw/small-awards','results'].map(path=>!live && path==='draw/proof'?file('site'):load(path)))
const proof = file('proof')
for (const [k,v] of Object.entries(site)) if (k!=='phase') assert.deepEqual(proof[k],v,k)
assert.equal(frozen.phase, 'FROZEN')
assert.equal(frozen.chain, chain)
assert.equal(frozen.version, 2)
assert.equal(frozen.roundAt, roundTime(frozen.round))
for (const key of Object.keys(frozen)) if (key !== 'phase') assert.deepEqual(proof[key], frozen[key], key)
assert(verifyBeacon(proof.beacon, frozen.round), 'Invalid Quicknet signature')
for (const key of ['signature','randomness','round']) assert.equal(s[key],proof.beacon[key])
assert.equal(s.digest,frozen.digest)
assert.equal(s.entries.length,frozen.total)
assert.equal(new Set(s.entries).size,2132)
assert(s.entries.every(n => /^\d{8}$/.test(n)))
assert.match(s.nonce,/^[0-9a-f]{64}$/)
console.log('Verified Quicknet round',s.round,'and loaded',s.entries.length,'unique tickets')

// Independent implementation using Node built-ins. The digest is an input
// checked by the production verifier below.
function u64(n) {
  const bytes = Buffer.alloc(8)
  bytes.writeBigUInt64BE(BigInt(n))
  return bytes
}
const sha = bytes => createHash('sha256').update(bytes).digest()
const hex = text => Buffer.from(text,'hex')
const seed = sha(Buffer.concat([Buffer.from('SSBS-NYP-2027-V2\0'),hex(s.nonce),
  hex(s.digest),u64(s.round),hex(s.randomness)]))
function* words() {
  for (let i = 0; ; i++) {
    const block = createHmac('sha256',seed).update(u64(i)).digest()
    for (let j=0;j<32;j+=4) yield block.readUInt32BE(j)
  }
}
const stream = words()
const order = [...s.entries].sort()
for (let size=order.length;size>1;size--) {
  const limit = Math.floor(4294967296/size)*size
  let word
  do { word = stream.next().value } while (word >= limit)
  const j = word % size
  ;[order[size-1],order[j]] = [order[j],order[size-1]]
}
const byId = new Map(results.map(r=>[r.id,r]))
assert.equal(results.length,360)
assert.equal(byId.size,360)
assert.equal(new Set(results.map(r=>r.number)).size,360)
const big = frozen.slots.map(slot=>{
  const row = byId.get(slot.id)
  assert.equal(row.title,slot.title)
  assert.equal(row.tier,slot.tier)
  return row.number
})
assert.deepEqual(big,s.originalWinners)
assert.equal(big.length,10)
const ranks = big.map(n=>order.indexOf(n)+1)
assert(ranks.every((rank,i)=>rank>(ranks[i-1]||0)))
for (const [i,n] of order.slice(0,ranks.at(-1)).entries())
  console.log(i+1,n,big.includes(n)?frozen.slots[big.indexOf(n)].title:'SKIP')
assert.deepEqual(proof.entries,s.entries)
assert.equal(proof.nonce,s.nonce)
assert(verifyProof(proof,frozen),'Invalid manifest, buyer evidence or winner order')
assert.deepEqual(proof.winners.map(w=>w.number),big)
console.log('Verified manifest, all buyer checks and ten awards')
assert.deepEqual(s.groups,[200,100,50])
const rest = order.filter(n=>!big.includes(n))
const picks = s.groups.flatMap(group=>rest.splice(0,group).map(number=>({number,group})))
assert.deepEqual(picks,s.picks)
assert.equal(sha(JSON.stringify(picks)).toString('hex'),s.resultHash)
for (const {number,group} of picks) {
  const row = byId.get('small-'+number)
  assert.equal(row.number,number)
  assert(row.title.endsWith('('+group+')'))
}
console.log('350/350 smaller awards matched, 360 distinct winning tickets.',s.resultHash)

import {isProgramme,breakAfter} from "../../packages/awards/lineup.ts";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { mkdir, writeFile, readFile, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  openPack,
  ownerTag,
  retiredPackSchema,
  type SignedPack,
} from "../../packages/live-protocol/show-pack.ts";
import {
  chain,
  manifestHash,
  assignNumbers,
  frozenBuyerHashes,
  roundTime,
  validSlots,
  verifyBeacon,
  verifyProof,
} from "../../packages/lottery-verifier/index.ts";
export function showOperations(
  db: any,
  options: any,
  record: (
    actor: string,
    kind: string,
    detail: Record<string, unknown>,
  ) => unknown,
) {
  db.exec(`CREATE TABLE IF NOT EXISTS showpack(id INTEGER PRIMARY KEY CHECK(id=1),payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS draw_ready(commitment TEXT PRIMARY KEY,signed TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS showbeacon(id INTEGER PRIMARY KEY CHECK(id=1),signed TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS awards(slot TEXT PRIMARY KEY,shown INTEGER,call_until INTEGER);
 CREATE TABLE IF NOT EXISTS bridge_cursor(id INTEGER PRIMARY KEY CHECK(id=1),seq INTEGER NOT NULL);
 INSERT OR IGNORE INTO bridge_cursor VALUES(1,0);`);
  db.exec(retiredPackSchema);
  db.exec(
    "CREATE TABLE IF NOT EXISTS winner_receipt_audit(commitment TEXT NOT NULL,slot TEXT NOT NULL,PRIMARY KEY(commitment,slot))",
  );
  const retired = () =>
    !!db.prepare("SELECT id FROM retired_showpack LIMIT 1").get();
  let buildStamp = "",
    buildDigest: string | null = null;
  function localBuild() {
    try {
      const file = options.verifierFile || "dist/verify-offline.html";
      const stat = statSync(file);
      const current = [stat.ino, stat.size, stat.ctimeMs].join("/");
      if (current !== buildStamp) {
        buildDigest = createHash("sha256")
          .update(readFileSync(file))
          .digest("hex");
        buildStamp = current;
      }
      return buildDigest;
    } catch {
      buildStamp = "";
      return null;
    }
  }
  function validated(envelope: SignedPack) {
    const next = openPack(envelope, options.packKey, options.publicKey);
    if (next.event !== "nyp-2027" || !Array.isArray(next.slots))
      throw Error("Unexpected show pack");
    const images = new Map(
      (next.media || []).map((asset: any) => [asset.url, asset]),
    );
    if (
      (next.media || []).some(
        (asset: any) =>
          !/^[a-f0-9]{64}$/.test(asset.digest) ||
          asset.url !== "/media/" + asset.digest + ".webp" ||
          !Number.isSafeInteger(asset.bytes) ||
          asset.bytes < 1,
      ) ||
      next.slots.some((slot: any) => slot.photo && !images.has(slot.photo))
    )
      throw Error("Signed package is missing a prize image manifest");
    if (next.verifierSha256 && localBuild() !== next.verifierSha256)
      throw Error("Wrong offline verifier build");
    if (next.frozen) {
      const f = next.frozen;
      if (
        !/^[a-f0-9]{64}$/.test(next.verifierSha256) ||
        next.proof ||
        f.beacon ||
        f.winners ||
        f.chain !== chain ||
        ![1,2].includes(f.version) ||
        !Number.isSafeInteger(f.round) ||
        f.round < 1 ||
        !Array.isArray(f.entries) ||
        f.total !== f.entries.length ||
        !validSlots(f.slots) ||
        f.slots.length > f.total ||
        f.digest !== next.commitment ||
        manifestHash(f.entries, f.nonce, frozenBuyerHashes(f, f.slots.length)) !== f.digest ||
        (next.ownerTags !== undefined
          ? next.recipients !== undefined ||
            !Array.isArray(next.ownerTags) ||
            next.ownerTags.length !== f.total ||
            next.ownerTags.some(
              (tag: any) =>
                typeof tag !== "string" || !/^[a-f0-9]{64}$/.test(tag),
            ) ||
            new Set(next.ownerTags).size !== f.total
          : !Array.isArray(next.recipients) ||
            next.recipients.length !== f.total ||
            next.recipients.some(
              (owner: any) => typeof owner !== "string" || !owner,
            ))
      )
        throw Error("Invalid frozen show material");
      if (next.stageLabels && (!Array.isArray(next.stageLabels) || next.stageLabels.length!==f.total ||
          next.stageLabels.some((p:any)=>!p?.name || !p?.room))) throw Error("Missing stage labels");
      const live = f.slots.filter((slot: any) => slot.mode === "LIVE");
      if (
        live.length !== next.slots.length ||
        next.slots.some(
          (slot: any, i: number) =>
            !slot ||
            ["id", "seq", "title", "tier"].some(
              (k) => slot[k] !== live[i][k],
            ) ||
            slot.number ||
            slot.recipient ||
            slot.recipientTag,
        )
      )
        throw Error("Frozen award order does not match");
      return next;
    }
    if (next.proof || options.secure) {
      if (
        next.ownerTags !== undefined ||
        next.recipients !== undefined ||
        !verifyProof(next.proof) ||
        next.commitment !== next.proof.digest
      )
        throw Error("Show pack proof does not match");
      const live = next.proof.slots.filter((slot: any) => slot.mode === "LIVE");
      const numbers = new Map(
        next.proof.winners.map((winner: any) => [winner.id, winner.number]),
      );
      if (
        live.length !== next.slots.length ||
        next.slots.some(
          (slot: any, i: number) =>
            !slot.recipient ||
            slot.id !== live[i].id ||
            slot.title !== live[i].title ||
            slot.tier !== live[i].tier ||
            slot.number !== numbers.get(slot.id),
        )
      )
        throw Error("Show pack awards do not match the draw");
    }
    return next;
  }
  function finishFrozen(prepared: any, beacon: any) {
    const f = prepared.frozen;
    if (!verifyBeacon(beacon, f.round)) throw Error("Invalid committed beacon");
    const {numbers} = assignNumbers(f, beacon.randomness, f.slots.length);
    const owners = new Map(
      f.entries.map((entry: string, i: number) => [
        entry,
        (prepared.ownerTags || prepared.recipients)[i],
      ]),
    );
    const assignments = new Map(
      f.slots.map((s: any, i: number) => [s.id, numbers[i]]),
    );
    const slots = prepared.slots.map((s: any) => ({
      ...s,
      number: assignments.get(s.id),
      stageLabel: prepared.stageLabels?.[f.entries.indexOf(assignments.get(s.id))],
      ...(prepared.ownerTags
        ? { recipientTag: owners.get(assignments.get(s.id)) }
        : { recipient: owners.get(assignments.get(s.id)) }),
    }));
    const { ownerTags, recipients, stageLabels, ...material } = prepared;
    return { ...material, slots, verifiedBeacon: beacon };
  }
  const missing = new Set<string>();
  const imageChecks = new Map<string, string>();
  let pack: any = null;
  function checkLocalImages() {
    for (const asset of pack?.media || []) {
      const file = join(
        options.mediaDirectory || ".data/media",
        asset.digest + ".webp",
      );
      try {
        const stat = statSync(file);
        const stamp = [stat.ino, stat.size, stat.ctimeMs].join("/");
        if (imageChecks.get(asset.digest) === stamp) continue;
        imageChecks.set(asset.digest, stamp);
        if (
          stat.size !== asset.bytes ||
          createHash("sha256").update(readFileSync(file)).digest("hex") !==
            asset.digest
        ) {
          missing.add(asset.digest);
          continue;
        }
        missing.delete(asset.digest);
        db.prepare(
          "INSERT INTO assets VALUES(?,?) ON CONFLICT(digest) DO UPDATE SET metadata=excluded.metadata",
        ).run(asset.digest, JSON.stringify(asset));
      } catch {
        imageChecks.delete(asset.digest);
        missing.add(asset.digest);
      }
    }
  }
  const stored = db.prepare("SELECT payload FROM showpack WHERE id=1").get();
  const priorBeacon = db
    .prepare("SELECT signed FROM showbeacon WHERE id=1")
    .get();
  if (stored && !retired()) {
    try {
      pack = validated(JSON.parse(stored.payload));
      if (pack.frozen && priorBeacon)
        pack = finishFrozen(pack, JSON.parse(priorBeacon.signed));
      checkLocalImages();
      record("venue", "lottery.pack_restored", { commitment: pack.commitment });
    } catch {
      // The venue can still run its live rounds. Only authentic, locally usable draw material may reveal a prize.
      pack = null;
    }
  }
  function phase() {
    if (pack && retired()) {
      pack = null;
      missing.clear();
      imageChecks.clear();
    }
    return !pack
      ? "EMPTY"
      : pack.frozen && !pack.verifiedBeacon
        ? "FROZEN"
        : "DRAWN";
  }
  // Store a verified public beacon separately from the irreversible draw.
  // Restarting or reconnecting must never consume it on the host's behalf.
  let ready: {digest:string; beacon:any} | undefined;
  function cachedBeacon(){
    if (phase()!=="FROZEN") return null;
    if (ready?.digest===pack.commitment && ready) return ready.beacon;
    const row=db.prepare("SELECT signed FROM draw_ready WHERE commitment=?").get(pack.commitment);
    if (!row) return null;
    try{
      const beacon=JSON.parse(row.signed);
      if (!verifyBeacon(beacon,pack.frozen.round)) return null;
      ready={digest:pack.commitment,beacon};
      return beacon;
    }catch{return null}
  }
  function prepareBeacon(candidate:any){
    if (phase()!=="FROZEN" || !verifyBeacon(candidate,pack.frozen.round)) throw Error("Wrong beacon");
    const {round,signature,randomness}=candidate;
    const beacon={round,signature,randomness};
    db.prepare("INSERT OR REPLACE INTO draw_ready VALUES(?,?)").run(pack.commitment,JSON.stringify(beacon));
    ready={digest:pack.commitment,beacon};
  }
  async function preloadBeacon(){
    if (phase()!=="FROZEN" || !pack.stageLabels || cachedBeacon() || Date.now()<roundTime(pack.frozen.round)) return;
    const round=pack.frozen.round;
    for(const relay of ["https://api.drand.sh","https://api2.drand.sh"]){
      try{
        const res=await fetch(relay+"/"+chain+"/public/"+round,{redirect:"error",signal:AbortSignal.timeout(3500)});
        if(res.ok){prepareBeacon(await res.json());return}
      }catch{ /* Retry the same signed round on the next sync. */ }
    }
  }
  function drawPrepared(digest:string,actor:string){
    const candidate=cachedBeacon();
    if(!candidate || digest!==pack.commitment || !pack.stageLabels) throw Error("Draw not ready");
    return importBeacon(candidate,actor);
  }
  function projector(){
    const view=readiness();
    return {...view,total:pack?.frozen?.total || pack?.proof?.total || 0,
      slots:pack?.frozen?.slots || pack?.proof?.slots || [],
      prepared:!!cachedBeacon() && view.verifierMatches && !!pack?.stageLabels};
  }
  function readiness() {
    const currentPhase = phase();
    checkLocalImages();
    const verifierSha256 = pack?.verifierSha256 || null;
    const signedAssignment = !!pack?.proof;
    const verifierMatches = !!verifierSha256 && localBuild() === verifierSha256;
    return {
      phase: currentPhase,
      round: pack?.frozen?.round || pack?.proof?.round || null,
      digest: pack?.commitment || null,
      verifierSha256,
      verifierMatches,
      signedAssignment,
      missingImages: missing.size,
      doorsReady: signedAssignment && verifierMatches && missing.size === 0,
    };
  }
  function install(envelope: SignedPack, actor = "venue-bridge") {
    if (retired()) throw Error("Show pack retired");
    const next = validated(envelope);
    record(actor, "lottery.pack_opened", { commitment: next.commitment });
    if (pack) {
      const current = pack.frozen || pack.proof,
        replacement = next.frozen || next.proof;
      const policy = (p: any) =>
        p?.slots.map((s: any) => [s.id, s.seq, s.title, s.tier, s.mode]);
      if (
        pack.commitment !== next.commitment ||
        current?.round !== replacement?.round ||
        JSON.stringify(policy(current)) !== JSON.stringify(policy(replacement))
      )
        throw Error("Unexpected commitment");
      // An older backup of the frozen package cannot remove a verified local result.
      if (phase() === "DRAWN" && next.frozen) return;
    }
    const accepted =
      next.frozen && priorBeacon
        ? finishFrozen(next, JSON.parse(priorBeacon.signed))
        : next;
    db.prepare(
      "INSERT INTO showpack VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
    ).run(JSON.stringify(envelope));
    pack = accepted;
    imageChecks.clear();
    missing.clear();
    checkLocalImages();
  }
  function importBeacon(candidate: any, actor: string) {
    const known = pack?.verifiedBeacon || pack?.proof?.beacon;
    if (
      known &&
      ["round", "signature", "randomness"].every(
        (k) => candidate?.[k] === known[k],
      )
    )
      return readiness();
    if (phase() !== "FROZEN")
      throw Error("No frozen show pack awaiting a beacon");
    const signed = {
      round: candidate?.round,
      signature: candidate?.signature,
      randomness: candidate?.randomness,
    };
    if (!pack.verifierSha256 || localBuild() !== pack.verifierSha256)
      throw Error("Missing matching verifier");
    const next = finishFrozen(pack, signed);
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("INSERT INTO showbeacon VALUES(1,?)").run(
        JSON.stringify(signed),
      );
      record(actor, "lottery.beacon_verified", {
        commitment: pack.commitment,
        beacon: signed,
      });
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    pack = next;
    return readiness();
  }
  function awards() {
    const shown = new Map(
      db
        .prepare("SELECT * FROM awards")
        .all()
        .map((row: any) => [row.slot, row]),
    );
    return (phase() === "DRAWN" ? pack.slots : []).map((slot: any) => ({
      ...slot,
      state: shown.get(slot.id),
    }));
  }
  function privateAwards(subject: string) {
    const all=awards();
    const staged=isProgramme(pack?.frozen?.slots || pack?.proof?.slots);
    const grandStarted=!!all[breakAfter]?.state;
    const wins = all.filter(
      (s: any) =>
        (s.state || (s.stageLabel && (!staged || s.seq<=breakAfter || grandStarted))) &&
        (s.recipientTag
          ? s.recipientTag ===
            ownerTag(options.packKey, pack.commitment, s.number, subject)
          : s.recipient === subject),
    );
    for (const win of wins) {
      if (
        db
          .prepare(
            "SELECT 1 FROM winner_receipt_audit WHERE commitment=? AND slot=?",
          )
          .get(pack.commitment, win.id)
      )
        continue;
      db.exec("BEGIN IMMEDIATE");
      try {
        if (
          db
            .prepare("INSERT OR IGNORE INTO winner_receipt_audit VALUES(?,?)")
            .run(pack.commitment, win.id).changes
        )
          record("venue", "lottery.private_winner_delivered", {
            commitment: pack.commitment,
            slot: win.id,
          });
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
    return wins;
  }
  async function cacheImages() {
    checkLocalImages();
    for (const item of pack?.media || []) {
      if (!missing.has(item.digest)) continue;
      if (
        !/^[a-f0-9]{64}$/.test(item.digest) ||
        item.url !== "/media/" + item.digest + ".webp"
      )
        throw Error("Invalid prize image");
      const directory = options.mediaDirectory || ".data/media",
        dest = join(directory, item.digest + ".webp");
      const existing = await readFile(dest).catch(() => null);
      if (
        !existing ||
        createHash("sha256").update(existing).digest("hex") !== item.digest
      ) {
        const response = await fetch(new URL(item.url, options.central), {
          signal: AbortSignal.timeout(6000),
          redirect: "error",
        });
        if (!response.ok) throw Error("Missing prize photograph");
        const bytes = Buffer.from(await response.arrayBuffer());
        if (
          bytes.length !== item.bytes ||
          createHash("sha256").update(bytes).digest("hex") !== item.digest
        )
          throw Error("Prize image digest mismatch");
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const tmp = dest + "." + randomUUID();
        try {
          await writeFile(tmp, bytes, { flag: "wx" });
          await rename(tmp, dest);
        } finally {
          await unlink(tmp).catch(() => {});
        }
      }
      db.prepare(
        "INSERT INTO assets VALUES(?,?) ON CONFLICT(digest) DO UPDATE SET metadata=excluded.metadata",
      ).run(item.digest, JSON.stringify(item));
      missing.delete(item.digest);
    }
  }
  let lastAck: number | null = null,
    lastAttempt: number | null = null,
    failures = 0;
  let syncing = false, urgent = false;
  async function sync() {
    if (!options.central || !options.bridgeToken) return;
    if (syncing){urgent=true;return}
    syncing = true;
    lastAttempt = Date.now();
    const headers = {
      authorization: "Bearer " + options.bridgeToken,
      "content-type": "application/json",
    };
    try {
      if (!pack && options.packKey && !retired()) {
        const r = await fetch(options.central + "/api/v1/internal/show-pack", {
          headers,
          signal: AbortSignal.timeout(4000),
        });
        if (r.ok) install(await r.json());
      }
      if (phase() === "FROZEN" && pack.stageLabels) {
        await preloadBeacon();
      } else if (phase() === "FROZEN") {
        const state = await fetch(options.central + "/api/v1/draw/proof", {
          signal: AbortSignal.timeout(4000),
        });
        if (state.ok) {
          const proof = await state.json();
          if (proof.digest === pack.commitment && proof.beacon)
            importBeacon(proof.beacon, "venue");
        }
      }
      const cursor = db.prepare("SELECT seq FROM bridge_cursor").get().seq;
      const events = db
        .prepare("SELECT * FROM journal WHERE seq>? ORDER BY seq LIMIT 100")
        .all(cursor);
      if (events.length) {
        const r = await fetch(options.central + "/api/v1/internal/journal", {
          method: "POST",
          headers,
          body: JSON.stringify({ events }),
          signal: AbortSignal.timeout(5000),
        });
        if (!r.ok) throw Error("journal rejected");
        const result = await r.json();
        if (result.cursor !== events.at(-1).seq) throw Error("ack mismatch");
        db.prepare("UPDATE bridge_cursor SET seq=?").run(result.cursor);
        lastAck = Date.now();
        if(events.length===100)urgent=true;
      }
      if (pack?.verifiedBeacon && !urgent) {
        const completed = await fetch(
          options.central + "/api/v1/internal/show-pack",
          { headers, signal: AbortSignal.timeout(4000) },
        );
        if (completed.ok) install(await completed.json());
      }
      await cacheImages();
      failures = 0;
    } catch {
      failures++;
    } finally {
      syncing = false;
      if(urgent){urgent=false;void sync()}
    }
  }
  return {
    install, projector, prepareBeacon, drawPrepared,
    canReveal: () =>
      phase() === "DRAWN" &&
      (pack.verifierSha256
        ? localBuild() === pack.verifierSha256
        : !options.secure),
    importBeacon,
    readiness,
    sync,
    awards,
    privateAwards,
    commitment: () => pack?.commitment,
    starts: () => pack?.starts || null,
    health: () => ({
      configured: !!options.central,
      lastAttempt,
      lastAck,
      failures,
      missingImages: missing.size,
      cursor: db.prepare("SELECT seq FROM bridge_cursor").get().seq,
      pendingEvents: db
        .prepare(
          "SELECT count(*) AS n FROM journal WHERE seq>(SELECT seq FROM bridge_cursor)",
        )
        .get().n,
    }),
    nextPrize() {
      const item = awards().find((s: any) => !s.state);
      if (!item) return null;
      const digest =
        typeof item.photo === "string"
          ? /^\/media\/([a-f0-9]{64})\.webp$/.exec(item.photo)?.[1]
          : null;
      const local =
        digest &&
        db.prepare("SELECT digest FROM assets WHERE digest=?").get(digest);
      return {
        id: item.id,
        title: item.title,
        tier: item.tier,
        sponsor: item.sponsor || null,
        photo: local ? item.photo : null,
      };
    },
    publicAward() {
      const shown = awards()
        .filter((s: any) => s.state)
        .at(-1);
      return shown
        ? {
            id: shown.id,
            tier: shown.tier,
            title: shown.title,
            number: shown.number,
            callUntil: shown.state.call_until,
          }
        : null;
    },
  };
}

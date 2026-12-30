import { sign, verify } from "node:crypto";
import { existsSync } from "node:fs";
import { lstat, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { audit, database, one, type Store } from "../apps/api/db.ts";
import {
  openPack,
  retiredPackSchema,
} from "../packages/live-protocol/show-pack.ts";

type Approval = {
  event: string;
  action: string;
  commitment: string;
  cutoff: string;
  reference: string;
};
export type Receipt = { approval: Approval; signature: string };

function bytes(a: Approval) {
  if (
    a.event !== "nyp-2027" ||
    a.action !== "retire-private-draw-pack-v1" ||
    !/^[a-f0-9]{64}$/.test(a.commitment) ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(a.cutoff) ||
    !Number.isFinite(Date.parse(a.cutoff)) ||
    new Date(a.cutoff).toISOString() !== a.cutoff ||
    Date.parse(a.cutoff) > Date.now() ||
    typeof a.reference !== "string" ||
    !/^[\p{L}\p{N}][\p{L}\p{N} ._/-]{0,119}$/u.test(a.reference)
  )
    throw Error(
      "Supply the exact commitment, an elapsed approved UTC retention cutoff, and a school decision reference.",
    );
  return Buffer.from(
    JSON.stringify([a.event, a.action, a.commitment, a.cutoff, a.reference]),
  );
}

export async function retireCentral(
  db: Store,
  key: string,
  commitment: string,
  cutoff: string,
  reference: string,
): Promise<Receipt> {
  const approval = {
    event: "nyp-2027",
    action: "retire-private-draw-pack-v1",
    commitment,
    cutoff,
    reference,
  };
  const signature = sign(null, bytes(approval), key).toString("base64");
  await db.transaction(async (tx) => {
    const event = await one(tx, "SELECT phase,draw FROM event FOR UPDATE");
    if (event.phase !== "PUBLISHED" || event.draw?.digest !== commitment)
      throw Error(
        "Only the published event with this commitment can retire its venue material.",
      );
    const prior = await one(
      tx,
      "SELECT detail FROM audit WHERE action='pack.retired' AND detail->>'commitment'=$1 LIMIT 1",
      [commitment],
    );
    if (prior) {
      if (
        prior.detail.cutoff !== cutoff ||
        prior.detail.reference !== reference
      )
        throw Error(
          "This event already has a different approved retirement record.",
        );
    } else await audit(tx, "retention-administrator", "pack.retired", approval);
  });
  return { approval, signature };
}

function verifyReceipt(receipt: Receipt, publicKey: string) {
  if (
    !receipt ||
    typeof receipt.signature !== "string" ||
    !verify(
      null,
      bytes(receipt.approval),
      publicKey,
      Buffer.from(receipt.signature, "base64"),
    )
  )
    throw Error("Invalid retirement authorisation.");
}

export async function retireExport(
  file: string,
  receipt: Receipt,
  publicKey: string,
  packKey: string,
) {
  verifyReceipt(receipt, publicKey);
  const info = await lstat(file).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (!info) return;
  if (!info.isFile())
    throw Error("Choose a regular encrypted show-pack JSON file.");
  const payload = openPack(
    JSON.parse(await readFile(file, "utf8")),
    packKey,
    publicKey,
  );
  if (
    payload.event !== receipt.approval.event ||
    payload.commitment !== receipt.approval.commitment
  )
    throw Error("That export belongs to another show pack.");
  const current = await lstat(file);
  if (
    current.ino !== info.ino ||
    current.dev !== info.dev ||
    current.ctimeMs !== info.ctimeMs
  )
    throw Error(
      "The export changed during retirement. Retry with a stable file.",
    );
  await unlink(file);
}

// Run on an individual field database or checkpoint after the central approval has been signed.
export function retireVenue(
  file: string,
  receipt: Receipt,
  publicKey: string,
  packKey: string,
) {
  verifyReceipt(receipt, publicKey);
  if (!existsSync(file))
    throw Error("Select an existing venue SQLite database.");
  if (existsSync(join(dirname(file), "manifest.sig")))
    throw Error(
      "This SQLite database belongs to a signed standby bundle. Retire the entire bundle under the approved policy.",
    );
  const db = new DatabaseSync(file),
    a = receipt.approval;
  try {
    db.exec(
      "PRAGMA busy_timeout=2000; PRAGMA secure_delete=ON; BEGIN IMMEDIATE",
    );
    try {
      db.exec(retiredPackSchema);
      const previous = db
        .prepare("SELECT commitment,approval FROM retired_showpack WHERE id=1")
        .get();
      if (
        previous &&
        (previous.commitment !== a.commitment ||
          previous.approval !== receipt.signature)
      )
        throw Error(
          "This database already contains a different retirement record.",
        );
      const stored = db
        .prepare("SELECT payload FROM showpack WHERE id=1")
        .get();
      if (stored) {
        const material = openPack(
          JSON.parse(String(stored.payload)),
          packKey,
          publicKey,
        );
        if (material.event !== a.event || material.commitment !== a.commitment)
          throw Error("The approved commitment belongs to another show pack.");
      }
      db.prepare("INSERT OR IGNORE INTO retired_showpack VALUES(1,?,?,?)").run(
        a.commitment,
        receipt.signature,
        Date.now(),
      );
      db.exec("DELETE FROM showpack");
      // Older venue databases may predate locally imported beacons or private delivery receipts.
      for (const name of ["showbeacon", "winner_receipt_audit"])
        if (
          db
            .prepare(
              "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
            )
            .get(name)
        )
          db.exec("DELETE FROM " + name);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    // Rebuild the database and truncate historical WAL frames which may contain the old ciphertext.
    db.exec("VACUUM");
    const checkpoint = db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
    if (checkpoint && Number(checkpoint.busy) !== 0)
      throw Error(
        "Retirement recorded. Stop other readers and repeat to truncate the WAL.",
      );
  } finally {
    db.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const [action, ...args] = process.argv.slice(2);
  if (action === "central" && args.length === 4) {
    const [digest, cutoff, reference, file] = args;
    if (!process.env.DATABASE_URL || !process.env.EVENT_SIGNING_KEY_FILE)
      throw Error("Central database and signing key are required.");
    const privateKey = await readFile(
      process.env.EVENT_SIGNING_KEY_FILE,
      "utf8",
    );
    const store = await database(process.env.DATABASE_URL);
    try {
      const receipt = await retireCentral(
        store,
        privateKey,
        digest,
        cutoff,
        reference,
      );
      const data = JSON.stringify(receipt, null, 2) + "\n";
      try {
        await writeFile(file, data, { flag: "wx", mode: 0o600 });
      } catch (error: any) {
        if (error.code !== "EEXIST" || (await readFile(file, "utf8")) !== data)
          throw error;
      }
      console.log("Exports retired. Signed venue retirement receipt saved.");
    } finally {
      await store.close();
    }
  } else if ((action === "venue" || action === "export") && args.length === 2) {
    if (!process.env.EVENT_PUBLIC_KEY_FILE || !process.env.SHOW_PACK_KEY)
      throw Error("Venue verification and package keys are required.");
    const [file, receiptPath] = args;
    const receipt = JSON.parse(await readFile(receiptPath, "utf8"));
    const pub = await readFile(process.env.EVENT_PUBLIC_KEY_FILE, "utf8");
    if (action === "venue") {
      retireVenue(file, receipt, pub, process.env.SHOW_PACK_KEY);
      console.log(
        "Venue mapping retired. A retained marker prevents reinstallation.",
      );
    } else {
      await retireExport(file, receipt, pub, process.env.SHOW_PACK_KEY);
      console.log("Approved private export retired.");
    }
  } else
    throw Error(
      "Use central COMMITMENT APPROVED_CUTOFF_UTC SCHOOL_REFERENCE NEW_RECEIPT_JSON or venue EXISTING_SQLITE RECEIPT_JSON or export PRIVATE_PACK_JSON RECEIPT_JSON.",
    );
}

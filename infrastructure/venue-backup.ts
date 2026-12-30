import { DatabaseSync, backup } from "node:sqlite";
import { chmod, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
const [source, target] = process.argv.slice(2);
if (!source || !target)
  throw Error("Supply the active SQLite file and a new standby directory.");
const dest = resolve(target);
await mkdir(dest, { mode: 0o700 });
const db = new DatabaseSync(source, { readOnly: true });
try {
  await backup(db, join(dest, "venue.sqlite"));
  await chmod(join(dest, "venue.sqlite"), 0o600);
  const check = new DatabaseSync(join(dest, "venue.sqlite"), {
    readOnly: true,
  });
  try {
    const integrity = check.prepare("PRAGMA integrity_check").get();
    if (integrity?.integrity_check !== "ok")
      throw Error("Standby copy failed integrity check");
    console.log(
      "Checkpoint:",
      check.prepare("SELECT max(seq) AS sequence FROM journal").get(),
    );
  } finally {
    check.close();
  }
} finally {
  db.close();
}

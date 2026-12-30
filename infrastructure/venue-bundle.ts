import { createHash, sign, verify } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  readFile,
  writeFile,
  mkdir,
  readdir,
  copyFile,
  chmod,
  cp,
} from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { DatabaseSync, backup } from "node:sqlite";

type Item = { path: string; sha256: string };
const [command, ...args] = process.argv.slice(2);
async function digest(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
async function files(root: string, dir = root): Promise<Item[]> {
  const list: Item[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name),
      name = relative(root, path).split("\\").join("/");
    if (name === "manifest.json" || name === "manifest.sig") continue;
    if (entry.isDirectory()) list.push(...(await files(root, path)));
    else if (entry.isFile())
      list.push({ path: name, sha256: await digest(path) });
    else throw Error("Unsupported bundle entry: " + name);
  }
  return list.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
async function check(root: string) {
  const raw = await readFile(join(root, "manifest.json")),
    parsed = JSON.parse(raw.toString("utf8"));
  if (
    parsed.version !== 1 ||
    parsed.event !== "nyp-2027" ||
    !Array.isArray(parsed.files)
  )
    throw Error("Invalid standby manifest");
  const actual = await files(root);
  if (JSON.stringify(actual) !== JSON.stringify(parsed.files))
    throw Error("Standby files differ from the manifest");
  return raw;
}
if (command === "pack" && args.length === 4) {
  const [source, media, dist, root] = args.map((s) => resolve(s));
  await mkdir(root, { mode: 0o700 }); // Refuse to overwrite a previous checkpoint.
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    await backup(db, join(root, "venue.sqlite"));
  } finally {
    db.close();
  }
  await chmod(join(root, "venue.sqlite"), 0o600);
  const snap = new DatabaseSync(join(root, "venue.sqlite"), { readOnly: true });
  let checkpoint = 0;
  try {
    if (snap.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok")
      throw Error("SQLite integrity check failed");
    const rows = snap.prepare("SELECT * FROM journal ORDER BY seq").all();
    const lines = rows.map((r, i) => {
      if (r.seq !== i + 1)
        throw Error("Missing venue journal entry at " + (i + 1));
      return JSON.stringify({ ...r, detail: JSON.parse(String(r.detail)) });
    });
    checkpoint = rows.length;
    await writeFile(
      join(root, "journal.jsonl"),
      lines.length ? lines.join("\n") + "\n" : "",
      { flag: "wx", mode: 0o600 },
    );
    await mkdir(join(root, "media"), { mode: 0o700 });
    for (const row of snap
      .prepare("SELECT digest FROM assets ORDER BY digest")
      .all()) {
      const expected = String(row.digest);
      if (!/^[a-f0-9]{64}$/.test(expected))
        throw Error("Invalid registered media digest");
      const name = expected + ".webp",
        target = join(root, "media", name);
      await copyFile(join(media, name), target);
      if ((await digest(target)) !== expected)
        throw Error("Media differs from registered hash: " + name);
    }
  } finally {
    snap.close();
  }
  for (const name of ["index.html", "verify-offline.html", "sw.js"])
    await readFile(join(dist, name));
  await cp(dist, join(root, "dist"), {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
  execFileSync(
    process.execPath,
    [
      "--experimental-strip-types",
      fileURLToPath(new URL("./stage-fallback.ts", import.meta.url)),
      "export",
      join(root, "venue.sqlite"),
      join(root, "media"),
      join(root, "fallback.html"),
    ],
    { stdio: "inherit" },
  );
  const manifest = {
    version: 1,
    event: "nyp-2027",
    created: new Date().toISOString(),
    checkpoint,
    files: await files(root),
  };
  await writeFile(
    join(root, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
    { flag: "wx", mode: 0o600 },
  );
  console.log(
    "Prepared " +
      manifest.files.length +
      " verified files at journal sequence " +
      checkpoint,
  );
} else if ((command === "sign" || command === "verify") && args.length === 2) {
  const [root, keyFile] = args,
    raw = await check(root),
    key = await readFile(keyFile);
  if (command === "sign")
    await writeFile(join(root, "manifest.sig"), sign(null, raw, key), {
      flag: "wx",
      mode: 0o600,
    });
  else if (!verify(null, raw, key, await readFile(join(root, "manifest.sig"))))
    throw Error("Invalid standby signature");
  console.log(
    "Manifest SHA-256 " + createHash("sha256").update(raw).digest("hex"),
  );
} else
  throw Error(
    "pack VENUE_SQLITE MEDIA_DIRECTORY BUILT_DIST NEW_DIRECTORY | sign BUNDLE PRIVATE_KEY | verify BUNDLE TRUSTED_PUBLIC_KEY",
  );

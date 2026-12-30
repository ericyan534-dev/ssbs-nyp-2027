// The online witness runs outside the disconnected draw process and carries only public JSON.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { resolve, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
if (process.platform !== "darwin")
  throw Error("This rehearsal uses the macOS Seatbelt network policy.");
if (!process.argv[2])
  throw Error(
    "Supply a new directory for the public freeze, beacon and final proof.",
  );
const dir = resolve(process.argv[2]);
await mkdir(dir, { recursive: false, mode: 0o700 });
const child = spawn(
  "/usr/bin/sandbox-exec",
  [
    "-p",
    "(version 1)(allow default)(deny network*)",
    process.execPath,
    "--experimental-strip-types",
    "--test",
    "tests/offline-lottery.test.ts",
  ],
  { stdio: "inherit", env: { ...process.env, NYP_OFFLINE_DRAW_HANDOFF: dir } },
);
const exit = once(child, "exit");
try {
  let freeze;
  for (let i = 0; i < 300 && child.exitCode === null; i++) {
    const value = await readFile(join(dir, "frozen.json"), "utf8").catch(
      () => null,
    );
    if (value) {
      freeze = JSON.parse(value);
      break;
    }
    await wait(100);
  }
  assert.ok(freeze, "No public commitment arrived");
  const received = Date.now();
  assert.ok(
    received < freeze.roundAt,
    "The external witness missed the future round",
  );
  await writeFile(
    join(dir, "witness.json"),
    JSON.stringify(
      {
        round: freeze.round,
        receivedAt: new Date(received).toISOString(),
        scheduledAt: new Date(freeze.roundAt).toISOString(),
        digest: freeze.digest,
        blockedNetwork: "macOS Seatbelt denied all network sockets",
      },
      null,
      2,
    ) + "\n",
  );
  await wait(Math.max(1, freeze.roundAt + 800 - Date.now()));
  let beacon;
  for (let i = 0; i < 12 && !beacon; i++) {
    const relay = ["https://api.drand.sh", "https://api2.drand.sh"][i % 2];
    try {
      const response = await fetch(
        relay + "/" + freeze.chain + "/public/" + freeze.round,
        { signal: AbortSignal.timeout(4000) },
      );
      if (response.ok) {
        const value = await response.json();
        if (value.round === freeze.round) beacon = value;
      }
    } catch {}
    if (!beacon) await wait(300);
  }
  assert.ok(beacon, "Neither relay supplied the committed beacon");
  await writeFile(
    join(dir, "beacon.tmp"),
    JSON.stringify(beacon, null, 2) + "\n",
  );
  await rename(join(dir, "beacon.tmp"), join(dir, "beacon.json"));
  const [code] = await exit;
  assert.equal(code, 0, "The disconnected draw rehearsal failed");
  console.log(
    "Offline draw accepted real signed round",
    freeze.round,
    "after a",
    freeze.roundAt - received,
    "ms witness lead.",
  );
} finally {
  if (child.exitCode === null) child.kill();
}

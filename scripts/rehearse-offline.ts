import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { chromium, webkit } from "playwright";
import { server } from "../apps/api/runtime.ts";
import { venue } from "../apps/venue-node/live.ts";
import { issuePass } from "../packages/live-protocol/pass.ts";
import { sealPack } from "../packages/live-protocol/show-pack.ts";
import { chain, permutation } from "../packages/lottery-verifier/index.ts";

const dir = await mkdtemp(join(tmpdir(), "nyp-offline-")),
  evidence = resolve("test-results/offline");
const fixture = JSON.parse(
  await readFile("test-fixtures/quicknet-42-draw.json", "utf8"),
);
const calibration = JSON.parse(
  await readFile("test-fixtures/campus-demo-calibration.json", "utf8"),
);
const entries = Array.from({ length: 10000 }, (_, i) =>
  String(i + 1).padStart(8, "0"),
);
const numbers = permutation(
  entries,
  fixture.nonce,
  42,
  fixture.beacon.randomness,
).slice(0, 300);
assert.equal(
  createHash("sha256")
    .update(numbers.join("\n") + "\n")
    .digest("hex"),
  fixture.winnerHash,
);
const slots = numbers.map((_, i) => ({
  id: "award-" + i,
  seq: i + 1,
  title: "演练奖项 " + (i + 1),
  tier: "SPECIAL",
  mode: i < 2 ? "LIVE" : "POST_EVENT",
}));
const frozen = {
  version: 1,
  total: entries.length,
  round: 42,
  digest: fixture.digest,
  chain,
  slots,
};
const proof = {
  ...frozen,
  entries,
  nonce: fixture.nonce,
  beacon: fixture.beacon,
  winners: numbers.map((number, i) => ({ id: slots[i].id, number })),
};
const app = server(
  "http://localhost",
  "http://localhost",
  "http://localhost",
  false,
);
const database = join(dir, "venue.sqlite"),
  media = join(dir, "media"),
  packKey = randomBytes(32).toString("hex");
const keys = generateKeyPairSync("ed25519", {
  publicKeyEncoding: { format: "pem", type: "spki" },
  privateKeyEncoding: { format: "pem", type: "pkcs8" },
});
venue(app, {
  file: database,
  mediaDirectory: media,
  packKey,
  publicKey: keys.publicKey,
  secure: true,
  joinCode: randomUUID(),
});
async function post(path: string, body: object, cookie = "") {
  const res = await app.inject({
    method: "POST",
    url: path,
    payload: body,
    headers: { cookie, "idempotency-key": randomUUID() },
  });
  assert.equal(res.statusCode, 200, res.body);
  return res;
}
async function session(sub: string, role: string) {
  return String(
    (
      await post("/live/v1/join", {
        pass: issuePass(sub, role, keys.privateKey, 3600000),
      })
    ).headers["set-cookie"],
  ).split(";")[0];
}
const pub = join(dir, "event-public.pem"),
  priv = join(dir, "event-private.pem"),
  deck = join(dir, "deck.html"),
  sig = join(dir, "deck.sig");
const cli = (...args: string[]) =>
  execFileSync(
    process.execPath,
    ["--experimental-strip-types", "infrastructure/stage-fallback.ts", ...args],
    {
      env: {
        ...process.env,
        SHOW_PACK_KEY: packKey,
        EVENT_PUBLIC_KEY_FILE: pub,
      },
      stdio: "pipe",
    },
  );
try {
  await mkdir(evidence, { recursive: true });
  await writeFile(priv, keys.privateKey, { mode: 0o600 });
  await writeFile(pub, keys.publicKey);
  const caller = await session("caller", "operator"),
    recipient = randomUUID(),
    winner = await session(recipient, "student"),
    spectator = await session("other", "student");
  async function asset(name: string, bytes: Buffer) {
    return (
      await post(
        "/live/v1/admin/assets",
        {
          name,
          source: "Original synthetic rehearsal artwork",
          data: bytes.toString("base64"),
        },
        caller,
      )
    ).json();
  }
  const map = await asset(
    "演示地图",
    await sharp(join("test-fixtures", calibration.map)).png().toBuffer(),
  );
  const image = await asset(
    "演示剧场",
    await readFile("public/programme/stage.webp"),
  );
  const id = (
    await post(
      "/live/v1/admin/rounds",
      {
        mode: "geo",
        title: "剧场位于何处？",
        image: image.url,
        map: map.url,
        ...calibration.round,
      },
      caller,
    )
  ).json().id;
  await post("/live/v1/admin/cue", { action: "open", id }, caller);
  const subjects: string[] = [];
  for (const [i, check] of calibration.checks.entries()) {
    const cookie = await session("pin-" + i, "student");
    subjects.push(cookie);
    await post(
      "/live/v1/round/" + id + "/submit",
      {
        value: {
          x: check.pixel[0] / calibration.imagePixels.width,
          y: check.pixel[1] / calibration.imagePixels.height,
        },
      },
      cookie,
    );
  }
  const me = async (cookie: string) =>
    (await app.inject({ url: "/live/v1/me", headers: { cookie } })).json();
  assert.equal((await me(subjects[0])).vote.score, undefined);
  await post("/live/v1/admin/cue", { action: "lock" }, caller);
  await post("/live/v1/admin/cue", { action: "reveal" }, caller);
  for (const [i, check] of calibration.checks.entries()) {
    const vote = (await me(subjects[i])).vote;
    assert.ok(Math.abs(vote.distance - check.distanceMetres) < 0.000001);
    assert.equal(vote.score, check.score);
  }
  const live = slots
    .slice(0, 2)
    .map((s, i) => ({
      ...s,
      recipient: i ? "private-later-recipient" : recipient,
      photo: image.url,
      number: numbers[i],
    }));
  await post(
    "/live/v1/admin/show-pack",
    sealPack(
      {
        event: "nyp-2027",
        commitment: frozen.digest,
        verifierSha256: createHash("sha256").update(await readFile("dist/verify-offline.html")).digest("hex"),
        media: [image],
        slots: live,
        proof,
      },
      packKey,
      keys.privateKey,
    ),
    caller,
  );
  assert.deepEqual((await me(winner)).wins, []);
  await post(
    "/live/v1/admin/cue",
    { action: "award", id: slots[0].id },
    caller,
  );
  assert.equal((await me(winner)).wins[0].number, numbers[0]);
  assert.deepEqual((await me(spectator)).wins, []);
  cli("export", database, media, deck);
  cli("sign", deck, priv, sig);
  cli("verify", deck, pub, sig);
  const html = await readFile(deck, "utf8");
  for (const value of [
    recipient,
    fixture.nonce,
    numbers[1],
    "private-later-recipient",
  ])
    assert.ok(!html.includes(value), "Private draw data in public deck");
  assert.ok(html.includes(numbers[0]));
  const edited = join(dir, "edited.html");
  await writeFile(edited, html + "\n");
  assert.throws(() => cli("verify", edited, pub, sig));
  const fileInput = (data: object) => ({
    name: "record.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
  for (const [name, engine] of Object.entries({ chromium, webkit })) {
    const browser = await engine.launch();
    try {
      const ctx = await browser.newContext({
        offline: true,
        viewport: { width: 1920, height: 1080 },
      });
      const page = await ctx.newPage(),
        errors: string[] = [],
        external: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("request", (r) => {
        if (/^https?:/.test(r.url())) external.push(r.url());
      });
      await page.goto(pathToFileURL(deck).href);
      const slide = page.locator("section.active");
      assert.match(await slide.innerText(), /节目稍后继续/);
      await page.keyboard.press("l");
      assert.match(await slide.innerText(), /programme will resume shortly/);
      assert.equal(await page.locator("html").getAttribute("lang"), "en");
      await page.keyboard.press("l");
      await page.keyboard.press("ArrowRight");
      assert.match(await slide.innerText(), /剧场/);
      await page.keyboard.press("ArrowRight");
      assert.match(await slide.innerText(), /定位地图/);
      await page.keyboard.press("ArrowRight");
      assert.match(await slide.innerText(), new RegExp(numbers[0]));
      assert.ok(
        await page
          .locator("img")
          .evaluateAll((all) =>
            all.every((i) => (i as HTMLImageElement).naturalWidth > 0),
          ),
      );
      await page.screenshot({ path: join(evidence, name + "-award.png") });
      await page.keyboard.press("B");
      assert.equal(
        await slide.evaluate((e) => getComputedStyle(e).backgroundColor),
        "rgb(0, 0, 0)",
      );
      await page.keyboard.press("Escape");
      assert.match(await slide.innerText(), /节目稍后继续/);
      await page.goto(pathToFileURL(resolve("dist/verify-offline.html")).href);
      await page.locator("#proof").setInputFiles(fileInput(proof));
      await page.locator("#commitment").setInputFiles(fileInput(frozen));
      await page
        .getByRole("button", { name: "验证全部奖项", exact: true })
        .press("Enter");
      await page
        .getByText("全部 300 个奖项验证通过。", { exact: true })
        .waitFor();
      await page.screenshot({ path: join(evidence, name + "-verified.png") });
      await page
        .locator("#commitment")
        .setInputFiles(fileInput({ ...frozen, round: 43 }));
      await page
        .getByRole("button", { name: "验证全部奖项", exact: true })
        .press("Enter");
      await page.getByText(/验证失败。请核对/).waitFor();
      await page.getByRole("button", { name: "Switch to English" }).click();
      await page.getByText(/Verification failed/).waitFor();
      await page.locator("#commitment").setInputFiles(fileInput(frozen));
      await page.getByRole("button", { name: "Verify all awards" }).click();
      await page.getByText("300 awards verified.", { exact: true }).waitFor();
      const downloaded = page.waitForEvent("download");
      await page.getByRole("link", { name: "Download verification record" }).click();
      const result = await downloaded;
      const report = JSON.parse(await readFile((await result.path())!, "utf8"));
      assert.equal(report.awards, 300);
      assert.equal(report.digest, frozen.digest);
      await page.locator("#commitment").setInputFiles(fileInput(proof));
      await page.getByRole("button", { name: "Verify all awards" }).click();
      await page.getByText("Choose the commitment you saved before the draw.").waitFor();
      assert.ok(await page.getByRole("link", { name: "Download verification record" }).isHidden());
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      console.log(
        name +
          " offline pass: 300 awards, modified freeze rejected, signed fallback and blackout, zero network requests",
      );
    } finally {
      await browser.close();
    }
  }
  console.log(
    calibration.checks.length +
      " calibrated pins matched venue distances and scores; only the authenticated winning student received the revealed award",
  );
} finally {
  await app.close();
  await rm(dir, { recursive: true, force: true });
}

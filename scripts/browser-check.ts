import assert from "node:assert/strict";
import { createServer } from "node:net";
import { randomUUID, randomBytes } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import {
  chromium,
  webkit,
  devices,
  type Locator,
  type Browser,
  type BrowserContext,
} from "playwright";
import { createApp } from "../apps/api/app.ts";
import { manifestHash } from "../packages/lottery-verifier/index.ts";
import { database, one, rows } from "../apps/api/db.ts";
import { passwordHash, totp } from "../apps/api/auth.ts";

const dir = process.argv[2] || "test-results/browser";
await mkdir(dir, { recursive: true });
const portProbe = createServer();
await new Promise<void>((done) => portProbe.listen(0, "127.0.0.1", done));
const address = portProbe.address();
assert.ok(address && typeof address === "object");
const origin = "http://127.0.0.1:" + address.port;
await new Promise((done) => portProbe.close(done));
const db = await database(),
  { app } = await createApp({
    db,
    env: { PUBLIC_ORIGIN: origin },
    venueFile: ":memory:",
  });
const password = randomBytes(20).toString("hex"),
  secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
let browser: Browser | undefined;
let staffSession:
  Awaited<ReturnType<BrowserContext["storageState"]>> | undefined;
try {
  await db.query(
    "INSERT INTO people(id,username,realm,role,password_hash,totp) VALUES($1,'admin_qa','staff','admin',$2,$3)",
    [randomUUID(), await passwordHash(password), secret],
  );
  await db.query(
    "INSERT INTO slots(id,seq,title,tier,mode,instructions) VALUES('rehearsal',1,'演练奖品','TOP','LIVE','在演练台领取')",
  );
  await db.query("UPDATE event SET phase='OPEN',cutoff=$1", [
    Date.now() + 3600000,
  ]);
  await app.listen({ host: "127.0.0.1", port: address.port });
  for (const [name, engine] of Object.entries({ chromium, webkit })) {
    browser = await engine.launch();
    const ctx = await browser.newContext({
        ...(name === "webkit" ? devices["iPhone 13"] : {}),
        viewport: { width: 390, height: 844 },
        reducedMotion: "reduce",
      }),
      page = await ctx.newPage();
    const activate = (target: Locator) =>
      name === "webkit" ? target.tap() : target.click();
    page.setDefaultTimeout(10000);
    const issues: string[] = [];
    page.on("pageerror", (err) => issues.push(err.message));
    await page.goto(origin);
    await page
      .getByRole("heading", { name: "新年晚会", exact: true })
      .waitFor();
    await page.screenshot({ path: dir + "/" + name + "-home.png" });
    await activate(page.getByRole("link", { name: "购买抽奖券", exact: true }));
    await activate(page.getByRole("link", { name: /前往结账/ }));
    await activate(page.locator('a[href^="/login?next="]').first());
    await activate(page.locator('a[href^="/signup"]'));
    await page.locator("[name=username]").fill("qa_" + name);
    await page.locator("[name=password]").fill(password);
    await activate(
      page.locator("form button[type=submit],form button.button").first(),
    );
    await activate(page.getByRole("link", { name: /继续/ }));
    await page.getByLabel("真实姓名").fill("演练学生 " + name);
    await page.getByLabel("班级／办公室", { exact: true }).fill("Arts Office");
    await page.locator("[name=email]").fill(name + "@example.test");
    assert.equal(await page.locator('input[autocomplete="one-time-code"]').count(), 0);
    await activate(page.getByRole("button", { name: "保存资料" }));
    await activate(page.getByRole("radio", { name: /本地模拟/ }));
    assert.ok(await page.getByRole("radio", { name: /本地模拟/ }).isChecked());
    await activate(page.getByRole("button", { name: /确认支付/ }));
    await page.locator('a[href$="/pdf"]').waitFor();
    const pdf = await ctx.request.get(
      origin +
        (await page.locator('a[href$="/pdf"]').first().getAttribute("href")),
    );
    assert.equal(pdf.headers()["content-type"], "application/pdf");
    await page.screenshot({ path: dir + "/" + name + "-tickets.png" });
    const jobs = (await db.query("SELECT template_kind FROM outbox WHERE recipient=$1", [name + "@example.test"])).rows;
    assert.deepEqual(jobs, [{ template_kind: "receipt" }]);
    const logout = await ctx.request.post(origin + "/api/v1/auth/logout", {data:{}});
    assert.ok(logout.ok());
    await page.goto(origin + "/login?next=%2Ftickets");
    await page.getByLabel("用户名或真实姓名", { exact: true }).fill("演练学生 " + name);
    await page.locator("[name=password]").fill(password);
    await activate(page.locator("form button[type=submit]").first());
    await page.waitForURL("**/tickets");
    await page.locator('a[href$="/pdf"]').first().waitFor();
    await page.goto(origin);
    await page
      .getByRole("heading", { name: "新年晚会", exact: true })
      .waitFor();
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        name + " home width " + width,
      );
      if (width === 1440)
        await page.screenshot({ path: dir + "/" + name + "-desktop.png" });
    }
    await page.goto(origin + "/live");
    await page.waitForFunction(async () => (await fetch("/live/v1/me")).ok);
    assert.equal(await page.getByLabel("现场口令").count(), 0);
    await page.goto(origin + "/stage");
    await page
      .getByRole("heading", { name: "新年晚会", exact: true })
      .waitFor();
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.screenshot({ path: dir + "/" + name + "-stage.png" });
    if (name === "chromium") {
      await page.goto(origin + "/admin");
      await page.locator("[name=username]").fill("admin_qa");
      await page.locator("[name=password]").fill(password);
      await page
        .locator("[name=code]")
        .fill(totp(secret, Math.floor(Date.now() / 30000)));
      await activate(page.locator("form button.button"));
      await page.getByText("销售状态", { exact: true }).waitFor();
      await page.screenshot({ path: dir + "/staff.png" });
      staffSession = await ctx.storageState();
    }
    if (name === "webkit") {
      const staff = await browser.newContext({ storageState: staffSession }),
        api = staff.request;
      async function post(path: string, data: object) {
        const res = await api.post(origin + path, {
          data,
          headers: { "idempotency-key": randomUUID() },
        });
        assert.equal(res.status(), 200, await res.text());
        return res.json();
      }
      const { pass } = await post("/api/v1/admin/event-pass", {});
      await post("/live/v1/join", { pass });
      const { id } = await post("/live/v1/admin/rounds", {
        title: "排序测试",
        mode: "poll",
        format: "ranking",
        choices: ["乐队", "戏剧", "独舞"],
        duration: 300,
      });
      await post("/live/v1/admin/cue", { action: "open", id });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(origin + "/live");
      await activate(page.getByRole("button", { name: "戏剧上移" }));
      assert.match(
        await page.locator(".rank-ballot li").first().innerText(),
        /戏剧/,
      );
      await ctx.setOffline(true);
      await activate(page.getByRole("button", { name: "提交", exact: true }));
      await page.getByText("待确认", { exact: true }).waitFor();
      const attempt = await page.evaluate(
        (id) => JSON.parse(sessionStorage.getItem("attempt:" + id)!),
        id,
      );
      assert.deepEqual(attempt.value, [1, 0, 2]);
      await ctx.setOffline(false);
      await page.getByText("已接收", { exact: true }).waitFor();
      assert.equal(
        await page.evaluate(
          (id) => sessionStorage.getItem("attempt:" + id),
          id,
        ),
        null,
      );
      await post("/live/v1/admin/cue", { action: "lock" });
      await post("/live/v1/admin/cue", { action: "reveal" });
      const result = await (await api.get(origin + "/live/v1/state")).json();
      await post("/live/v1/admin/cue", { action: "finish" });
      assert.deepEqual(result.round.result.counts, [2, 3, 1]);
      // Use the historical signed beacon with the two real purchases made above.
      const { beacon, nonce } = JSON.parse(
        await readFile(
          new URL("../test-fixtures/quicknet-42-draw.json", import.meta.url),
          "utf8",
        ),
      );
      const entries = (
        await rows(db, "SELECT id FROM entries WHERE eligible ORDER BY id")
      ).map((e) => String(e.id).padStart(8, "0"));
      const policy = await rows(
        db,
        "SELECT id,seq,title,tier,mode FROM slots ORDER BY seq",
      );
      await db.query("UPDATE event SET phase='FROZEN',policy=$1,draw=$2", [
        JSON.stringify(policy),
        JSON.stringify({
          version: 1,
          nonce,
          entries,
          total: entries.length,
          round: beacon.round,
          digest: manifestHash(entries, nonce),
        }),
      ]);
      await post("/api/v1/admin/event/draw", { beacon });
      const other = await staff.newPage();
      await other.setViewportSize({ width: 390, height: 844 });
      await other.goto(origin + "/account");
      await other
        .getByRole("heading", { name: "qa_chromium", exact: true })
        .waitFor();
      const owner = await one(
        db,
        "SELECT p.username FROM slots s JOIN entries e ON e.id=s.winner JOIN people p ON p.id=e.user_id WHERE s.id='rehearsal'",
      );
      const winning = owner.username === "qa_webkit" ? page : other,
        observer = winning === page ? other : page;
      assert.equal(await winning.getByRole("dialog").count(), 0);
      await post("/api/v1/admin/event/reveal", {
        slot: "rehearsal",
        callSeconds: 8,
      });
      const dialog = winning.getByRole("dialog");
      await dialog.getByText("请现在前往舞台").waitFor();
      await winning.screenshot({ path: dir + "/private-live-winner.png" });
      await dialog.getByText("请查看奖品领取安排").waitFor({ timeout: 12000 });
      assert.equal(await observer.getByRole("dialog").count(), 0);
      await winning.reload();
      await winning
        .getByRole("dialog")
        .getByText("请查看奖品领取安排")
        .waitFor();
      await winning
        .getByRole("dialog")
        .getByRole("link", { name: "查看我的奖品" })
        .press("Enter");
      await winning.getByText("向工作人员出示领取凭证").waitFor();
      assert.equal(await winning.getByRole("dialog").count(), 0);
      console.log(
        "Official private winner reveal, expired call, nonwinner isolation and claim handoff verified",
      );
      await staff.close();
      console.log(
        "Touch ranking, offline pending and automatic reconnect delivery verified",
      );
    }
    assert.deepEqual(issues, []);
    await ctx.close();
    await browser.close();
    browser = undefined;
    console.log(
      name +
        " passed registration, checkout without an email code, real-name password sign-in, download, widths, venue join and projection",
    );
  }
} finally {
  if (browser) await browser.close();
  await app.close();
}

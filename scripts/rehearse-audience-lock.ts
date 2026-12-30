import assert from "node:assert/strict";
import {
  createHash,
  generateKeyPairSync,
  randomUUID,
  X509Certificate,
} from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer as httpServer, request } from "node:http";
import { createServer as httpsServer } from "node:https";
import { connect, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, webkit } from "playwright";
import { createApp } from "../apps/api/app.ts";
import { database } from "../apps/api/db.ts";
import { server } from "../apps/api/runtime.ts";
import { venue } from "../apps/venue-node/live.ts";
import { issuePass } from "../packages/live-protocol/pass.ts";

async function listen(service: Server) {
  await new Promise<void>((ok, no) =>
    service.once("error", no).listen(0, "127.0.0.1", ok),
  );
  return (service.address() as { port: number }).port;
}
const dir = await mkdtemp(join(tmpdir(), "ssbs-audience-"));
const keys = generateKeyPairSync("ed25519", {
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
await writeFile(join(dir, "event.pem"), keys.privateKey, { mode: 0o600 });
await writeFile(join(dir, "event-pub.pem"), keys.publicKey);
execFileSync(
  "openssl",
  [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "1",
    "-subj",
    "/CN=ssbs.invalid",
    "-keyout",
    join(dir, "tls.key"),
    "-out",
    join(dir, "tls.pem"),
  ],
  { stdio: "ignore" },
);
const pin = createHash("sha256")
  .update(
    new X509Certificate(await readFile(join(dir, "tls.pem"))).publicKey.export({
      format: "der",
      type: "spki",
    }),
  )
  .digest("base64");
const student = "https://ssbs.invalid",
  audience = "https://venue.ssbs.invalid",
  admin = "https://admin.ssbs.invalid";
const db = await database();
const { app: core } = await createApp({
  db,
  env: {
    NODE_ENV: "production",
    PUBLIC_ORIGIN: student,
    VENUE_ORIGIN: audience,
    ADMIN_ORIGIN: admin,
    DATABASE_URL: "postgresql://unavailable.invalid/rehearsal",
    EVENT_SIGNING_KEY_FILE: join(dir, "event.pem"),
    EVENT_PUBLIC_KEY_FILE: join(dir, "event-pub.pem"),
    MEDIA_DIR: dir,
  },
});
const edge = server(student, admin, audience, true);
venue(edge, {
  file: ":memory:",
  publicKey: keys.publicKey,
  secure: true,
  mediaDirectory: dir,
});
const coreUrl = await core.listen({ host: "127.0.0.1", port: 0 }),
  edgeUrl = await edge.listen({ host: "127.0.0.1", port: 0 });
const gateway = httpsServer(
  {
    key: await readFile(join(dir, "tls.key")),
    cert: await readFile(join(dir, "tls.pem")),
  },
  (req, res) => {
    const live = req.url!.startsWith("/live/v1/");
    if (req.url!.startsWith("/live/v1/admin/")) {
      res.writeHead(403).end();
      return;
    }
    const upstream = request(
      (live ? edgeUrl : coreUrl) + req.url,
      { method: req.method, headers: req.headers },
      (data) => {
        res.writeHead(data.statusCode!, data.headers);
        data.pipe(res);
      },
    );
    upstream.on("error", () => res.destroy());
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  },
);
const port = await listen(gateway);
const proxy = httpServer((_, res) => res.writeHead(403).end());
proxy.on("connect", (req, client, head) => {
  if (
    ![
      "ssbs.invalid:443",
      "venue.ssbs.invalid:443",
      "admin.ssbs.invalid:443",
    ].includes(req.url!)
  ) {
    client.destroy();
    return;
  }
  const upstream = connect(port, "127.0.0.1", () => {
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (head.length) upstream.write(head);
    client.pipe(upstream);
    upstream.pipe(client);
  });
  upstream.on("error", () => client.destroy());
  client.on("error", () => upstream.destroy());
  client.on("close", () => upstream.destroy());
  upstream.on("close", () => client.destroy());
});
const proxyPort = await listen(proxy);
const operator = (
  await edge.inject({
    method: "POST",
    url: "/live/v1/join",
    payload: {
      pass: issuePass(randomUUID(), "operator", keys.privateKey, 900000),
    },
  })
).cookies[0];
const cue = async (action: string) => {
  const r = await edge.inject({
    method: "POST",
    url: "/live/v1/admin/cue",
    headers: {
      cookie: operator.name + "=" + operator.value,
      "idempotency-key": randomUUID(),
    },
    payload: { action },
  });
  assert.equal(r.statusCode, 200, r.body);
};
try {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch({
      args:
        engine === chromium
          ? ["--ignore-certificate-errors-spki-list=" + pin]
          : [],
      proxy: { server: "http://127.0.0.1:" + proxyPort },
    });
    try {
      const guest = await browser.newContext({
          ignoreHTTPSErrors: true,
          locale: "zh-CN",
          viewport: { width: 390, height: 844 },
        }),
        buyer = await browser.newContext({
          ignoreHTTPSErrors: true,
          locale: "en-US",
          viewport: { width: 820, height: 1100 },
        });
      const guestPage = await guest.newPage(),
        buyerPage = await buyer.newPage();
      const errors: string[] = [];
      for (const p of [guestPage, buyerPage])
        p.on("pageerror", (e) => errors.push(e.message));
      await buyerPage.goto(student + "/signup");
      assert.equal(
        await buyerPage.evaluate(
          async () =>
            (
              await fetch("/api/v1/auth/signup", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  username: "lock_" + crypto.randomUUID().slice(0, 8),
                  password: "Only this scratch account 2027",
                }),
              })
            ).status,
        ),
        200,
      );
      const first = student + "/lottery?bundle=520&qty=2",
        second = student + "/account";
      await Promise.all([guestPage.goto(first), buyerPage.goto(second)]);
      for (const p of [guestPage, buyerPage])
        await p.waitForFunction(() => !!navigator.serviceWorker.controller);
      await cue("start_event");
      for (const p of [guestPage, buyerPage]) {
        await p.waitForURL(audience + "/live?return=site", { timeout: 12000 });
        await p.locator(".audience-focus").waitFor();
        assert.equal(await p.locator(".masthead").count(), 0);
      }
      async function role(p: typeof guestPage, value: string) {
        await p.waitForFunction(async (expected) => {
          const r = await fetch("/live/v1/me");
          return r.ok && (await r.json()).role === expected;
        }, value);
      }
      await role(guestPage, "guest");
      await role(buyerPage, "student");
      await guestPage.goto(student + "/results");
      await guestPage.waitForURL(audience + "/live?return=site");
      await guestPage.locator(".audience-focus").waitFor();
      await buyerPage.reload();
      await buyerPage.locator(".audience-focus").waitFor();
      await role(buyerPage, "student");
      await guestPage.waitForFunction(
        () => !!navigator.serviceWorker.controller,
      );
      await guest.setOffline(true);
      await guestPage.reload({ waitUntil: "domcontentloaded" });
      await guestPage.locator(".audience-focus").waitFor();
      await cue("end_event");
      await buyerPage.waitForURL(second, { timeout: 15000 });
      await guest.setOffline(false);
      await guestPage.waitForURL(first, { timeout: 15000 });
      for (const p of [guestPage, buyerPage]) {
        await p.locator(".masthead").waitFor();
        assert.equal(await p.locator(".audience-focus").count(), 0);
        assert.equal(
          await p.evaluate(() => sessionStorage.getItem("nyp-before-event")),
          null,
        );
      }
      assert.deepEqual(errors, []);
      console.log(
        engine.name() +
          " passed anonymous + signed users across two TLS origins: active navigation, refresh, offline lock, release, both original return paths.",
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  proxy.closeAllConnections();
  gateway.closeAllConnections();
  proxy.close();
  gateway.close();
  await Promise.all([edge.close(), core.close()]);
  await rm(dir, { recursive: true, force: true });
}

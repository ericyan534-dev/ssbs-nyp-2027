import assert from "node:assert/strict";
import { createHash, X509Certificate } from "node:crypto";
import { readFile } from "node:fs/promises";
import { connect } from "node:tls";
import { chromium } from "playwright";

const [portArg, root] = process.argv.slice(2),
  port = Number(portArg);
if (!root || !Number.isInteger(port) || port < 1 || port > 65535)
  throw Error(
    "Supply the HTTPS port of the local Caddy rehearsal and its CA certificate path.",
  );
const ca = await readFile(root),
  hosts = ["ssbs.app", "stage.ssbs.app"];
// Verify each chain and hostname before allowing its leaf key in this disposable browser.
const pins = await Promise.all(
  hosts.map(
    (host) =>
      new Promise<string>((resolve, reject) => {
        const socket = connect(
          {
            host: "127.0.0.1",
            port,
            servername: host,
            ca,
            rejectUnauthorized: true,
          },
          () => {
            const key = new X509Certificate(socket.getPeerCertificate().raw)
              .publicKey;
            resolve(
              createHash("sha256")
                .update(key.export({ format: "der", type: "spki" }))
                .digest("base64"),
            );
            socket.end();
          },
        );
        socket.setTimeout(8000, () =>
          socket.destroy(Error("Local TLS handshake timed out")),
        );
        socket.on("error", reject);
      }),
  ),
);
const rules = hosts
  .map((host) => "MAP " + host + " 127.0.0.1:" + port)
  .concat("MAP * ~NOTFOUND");
const browser = await chromium.launch({
  args: [
    "--no-proxy-server",
    "--host-resolver-rules=" + rules.join(", "),
    "--ignore-certificate-errors-spki-list=" + pins.join(","),
  ],
});
try {
  const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    }),
    page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("https://ssbs.app/lottery");
  await page.getByRole("heading", { name: "购票", exact: true }).waitFor();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const files = await page.evaluate(async () => {
    const name = (await caches.keys()).find((k) => k.startsWith("nyp-shell-"));
    if (!name) throw Error("Missing offline shell");
    return (await (await caches.open(name)).keys()).map(
      (req) => new URL(req.url).pathname,
    );
  });
  assert.ok(files.includes("/programme/box.webp"));
  assert.ok(
    !files.some(
      (path) => (path.startsWith("/api/") && path !== "/api/v1/config") || path.startsWith("/live/v1/"),
    ),
  );
  await context.setOffline(true);
  await page.goto("https://ssbs.app/");
  await page.getByRole("heading", { name: "新年晚会", exact: true }).waitFor();
  await context.setOffline(false);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("https://stage.ssbs.app/");
  await page.getByRole("heading", { name: "新年晚会", exact: true }).waitFor();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const fps = await page.evaluate(
    () =>
      new Promise<number>((done) => {
        let frames = 0;
        const start = performance.now();
        const frame = (now: number) => {
          frames++;
          if (now - start >= 2000)
            done(Math.round((1000 * frames) / (now - start)));
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
  );
  await context.setOffline(true);
  await page.reload();
  await page.getByText("节目稍后继续", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      tls_hosts_verified: hosts,
      cached_student_shell_files: files.length,
      personal_endpoints_cached: 0,
      offline_student_home: true,
      offline_projector_slate: true,
      current_laptop_frame_sample: fps,
    }),
  );
  await context.close();
} finally {
  await browser.close();
}

import { startMerchantSync } from "./jinshuju.ts";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { database, type Store } from "./db.ts";
import { prismaReports } from "../../infrastructure/production/services.ts";
import { mediaFiles } from "./media.ts";
import { audit, rows } from "./db.ts";
import { operations } from "./operations.ts";
import { finance } from "./finance.ts";
import { bridge } from "./bridge.ts";
import { downloads } from "./downloads.ts";
import { identity, session, staff } from "./auth.ts";
import { commerce } from "./commerce.ts";
import { messaging } from "./messaging.ts";
import { administration } from "./admin.ts";
import { venue } from "../venue-node/live.ts";
import { issuePass } from "../../packages/live-protocol/pass.ts";
import { server, frontend } from "./runtime.ts";
export async function createApp(
  opts: {
    db?: Store;
    env?: Record<string, string | undefined>;
    venueFile?: string;
  } = {},
) {
  const env = opts.env || process.env,
    prod = env.NODE_ENV === "production",
    origin = env.PUBLIC_ORIGIN || "http://localhost:3000",
    admin = env.ADMIN_ORIGIN || (prod ? "https://admin.ssbs.app" : origin),
    venueOrigin =
      env.VENUE_ORIGIN || (prod ? "https://venue.ssbs.app" : origin);
  if (
    prod &&
    (!env.DATABASE_URL ||
      !env.EVENT_SIGNING_KEY_FILE ||
      !env.PUBLIC_ORIGIN?.startsWith("https://") ||
      new URL(admin).host === new URL(origin).host)
  )
    throw Error(
      "Production requires PostgreSQL, HTTPS origins, separate admin host and event signing key.",
    );
  const db =
      opts.db ||
      (await database(env.DATABASE_URL, env.DATA_DIR || ".data/postgres")),
    app = server(origin, admin, venueOrigin, prod, async () => {
      await db.query("SELECT 1");
    });
  const keys = env.EVENT_SIGNING_KEY_FILE
    ? {
        privateKey: readFileSync(env.EVENT_SIGNING_KEY_FILE, "utf8"),
        publicKey: env.EVENT_PUBLIC_KEY_FILE
          ? readFileSync(env.EVENT_PUBLIC_KEY_FILE, "utf8")
          : "",
      }
    : generateKeyPairSync("ed25519", {
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
        publicKeyEncoding: { type: "spki", format: "pem" },
      });
  mediaFiles(
    app,
    env.MEDIA_DIR || ".data/media",
    (req) => staff(db, req),
    async (item, who) =>
      db.transaction(async (tx) => {
        await tx.query(
          "INSERT INTO assets VALUES($1,$2) ON CONFLICT(digest) DO UPDATE SET metadata=$2",
          [item.digest, JSON.stringify(item)],
        );
        await audit(tx, who.id, "asset.saved", { digest: item.digest });
      }),
    async () =>
      (await rows(db, "SELECT metadata FROM assets")).map((r) => r.metadata),
    "/api/v1/admin/assets",
  );
  identity(
    app,
    db,
    prod,
    admin,
    origin,
    (env.OPERATIONS_ALERT_EMAILS || "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean),
  );
  const sandboxPayments = !prod && env.SANDBOX_PAYMENTS !== "off";
  commerce(app, db, env, origin, sandboxPayments);
  const reports = prod ? prismaReports(env.DATABASE_URL!) : undefined;
  if (reports) app.addHook("onClose", () => reports.close());
  operations(app, db, keys.privateKey, reports);
  finance(app, db, env, !prod);
  administration(app, db, origin, env, sandboxPayments);
  messaging(app, db, env);
  downloads(app, db, keys.privateKey);
  bridge(app, db, env, keys.privateKey);
  app.get("/api/v1/config", (req) => ({
    venue: venueOrigin,
    admin: admin,
    public: origin,
    local: !prod,
    edge: prod && req.hostname === new URL(venueOrigin).hostname,
  }));
  for (const realm of ["student", "staff"])
    app.post(
      "/api/v1/" + (realm === "staff" ? "admin/" : "") + "event-pass",
      async (req) => {
        const u =
          realm === "staff"
            ? await staff(db, req, ["admin", "moderator", "operator"])
            : await session(db, req);
        return {
          pass: issuePass(
            u.id,
            u.role,
            keys.privateKey,
            realm === "staff" ? 1800000 : 86400000,
          ),
          venue: venueOrigin,
        };
      },
    );
  if (!prod)
    venue(app, {
      file: opts.venueFile || env.VENUE_DB || ".data/venue.sqlite",
      publicKey: keys.publicKey,
      secure: false,
      serveMedia: false,
      mediaDirectory: env.MEDIA_DIR,
      packKey: env.SHOW_PACK_KEY,
    });
  frontend(app, undefined, { origin, venueOrigin, local: !prod });
  app.addHook("onClose", () => db.close());
  if (env.JINSHUJU_TOKEN_FILE) {
    const stop = startMerchantSync(env.JINSHUJU_TOKEN_FILE, db, origin);
    app.addHook("onClose", stop);
  }
  return { app, db };
}

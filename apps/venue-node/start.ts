import { existsSync, readFileSync } from "node:fs";
import { server, frontend } from "../api/runtime.ts";
import { venue } from "./live.ts";
const env = process.env;
if (!env.EVENT_PUBLIC_KEY_FILE)
  throw Error("Venue public key required");
const origin = env.VENUE_ORIGIN || "https://venue.ssbs.app";
const app = server(
  env.PUBLIC_ORIGIN || "https://ssbs.app",
  env.ADMIN_ORIGIN || "https://admin.ssbs.app",
  origin,
  env.NODE_ENV === "production",
);
// The campus pack is private to the venue release. The ordinary API and
// venue installations without the pack still support uploaded floor plans.
const campusRound = existsSync(new URL("../../scripts/campus/preset.mjs", import.meta.url))
  ? await (await import("../../scripts/campus/preset.mjs")).installCampus(env.MEDIA_DIR || ".data/media")
  : undefined;
venue(app, {
  campusRound,
  mediaDirectory: env.MEDIA_DIR,
  file: env.VENUE_DB || ".data/venue.sqlite",
  publicKey: readFileSync(env.EVENT_PUBLIC_KEY_FILE, "utf8"),
  central: env.PUBLIC_ORIGIN,
  bridgeToken: env.BRIDGE_TOKEN,
  packKey: env.SHOW_PACK_KEY,
  secure: env.NODE_ENV === "production",
});
app.get("/api/v1/config", () => ({
  venue: origin,
  public: env.PUBLIC_ORIGIN || "https://ssbs.app",
  admin: env.ADMIN_ORIGIN || "https://admin.ssbs.app",
  local: false,
  edge: true,
}));
frontend(app);
for (const sig of ["SIGTERM", "SIGINT"]) process.once(sig, () => app.close());
console.log(
  await app.listen({
    port: Number(env.PORT || 3001),
    host: env.HOST || "127.0.0.1",
  }),
);

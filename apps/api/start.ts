import { createApp } from "./app.ts";
import { mkdir } from "node:fs/promises";
import { processMail } from "../worker/mail.ts";
await mkdir(".data", { recursive: true, mode: 0o700 });
const { app, db } = await createApp();
if (process.env.NODE_ENV !== "production") {
  let busy = false;
  const clock = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await processMail(db, process.env);
    } finally {
      busy = false;
    }
  }, 900);
  app.addHook("onClose", async () => clearInterval(clock));
}
for (const sig of ["SIGTERM", "SIGINT"]) process.once(sig, () => app.close());
console.log(
  await app.listen({
    port: Number(process.env.PORT || 3000),
    host: process.env.HOST || "127.0.0.1",
  }),
);

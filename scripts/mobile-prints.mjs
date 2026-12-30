import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const roomPrints = (size) => ["street", "tickets", "live", "account"].map(room => {
  const source = readFileSync("public/programme/rooms/" + room + "-" + size + ".avif");
  const digest = createHash("sha256").update(source).digest("hex").slice(0, 12);
  return { room, source, fileName: "assets/" + digest + "-" + room + "-" + size + ".avif" };
});
export const prints = [...roomPrints("phone"), ...roomPrints("desk")];
export const deskUrls = Object.fromEntries(prints.slice(4).map(print => [print.room, "/" + print.fileName]));
export const phoneUrls = Object.fromEntries(prints.slice(0,4).map(print => [print.room, "/" + print.fileName]));

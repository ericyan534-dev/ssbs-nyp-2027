import { DatabaseSync } from "node:sqlite";
import { createHash, sign, verify } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chain, manifestHash, permutation, validSlots, verifyBeacon, verifyProof } from "../packages/lottery-verifier/index.ts";
import { openPack } from "../packages/live-protocol/show-pack.ts";

// Export on the venue machine, sign on the restricted signing host and verify on each projection laptop.
const [action, input, arg, output] = process.argv.slice(2);
const safe = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
if (action === "export" && input && arg && output) {
  const db = new DatabaseSync(input, { readOnly: true });
  try {
    db.exec("BEGIN");
    const rounds = db.prepare("SELECT config FROM rounds ORDER BY rowid").all(),
      sections = [
        "<section><h1 data-en=\"New Year Party\">新年晚会</h1><p>SSBS NEW YEAR PARTY · 2027</p></section>",
        "<section><h1 data-en=\"The programme will resume shortly\">节目稍后继续</h1></section>",
      ];
    const catalogue = new Map(
      db
        .prepare("SELECT digest,metadata FROM assets")
        .all()
        .map((row) => [row.digest, JSON.parse(String(row.metadata))]),
    );
    async function photograph(url: string | undefined, title: string) {
      if (!url) return "";
      const match = /^\/media\/([a-f0-9]{64})\.webp$/.exec(url);
      if (!match || !catalogue.has(match[1]))
        throw Error("Missing registered scene image for " + title);
      const bytes = await readFile(join(arg, match[1] + ".webp"));
      if (createHash("sha256").update(bytes).digest("hex") !== match[1])
        throw Error("Asset hash mismatch");
      return (
        '<img alt="" src="data:image/webp;base64,' +
        bytes.toString("base64") +
        '">'
      );
    }
    for (const row of rounds) {
      const r = JSON.parse(String(row.config));
      const image = await photograph(r.image, r.title);
      sections.push(
        "<section><h1>" +
          safe(r.title) +
          "</h1>" +
          image +
          (r.choices
            ? "<p>" + r.choices.map(safe).join("　/　") + "</p>"
            : "") +
          "</section>",
      );
      if (r.map)
        sections.push(
          "<section><h1 data-en=\"Location map\">定位地图</h1>" +
            (await photograph(r.map, r.title)) +
            "</section>",
        );
    }
    // Only copy already public numbers. Private credentials, answer keys and future winners stay off the projector.
    const released = db.prepare("SELECT slot FROM awards ORDER BY shown").all();
    if (released.length && process.env.SHOW_PACK_KEY && process.env.EVENT_PUBLIC_KEY_FILE) {
      const stored = db.prepare("SELECT payload FROM showpack WHERE id=1").get();
      if (!stored) throw Error("The signed show pack is missing");
      const pack = openPack(JSON.parse(String(stored.payload)), process.env.SHOW_PACK_KEY,
        await readFile(process.env.EVENT_PUBLIC_KEY_FILE, "utf8"));
      let assignments: Map<string, string>;
      const policy = pack.frozen || pack.proof;
      if (pack.event !== "nyp-2027" || !policy || (pack.frozen && pack.proof) || policy.digest !== pack.commitment)
        throw Error("Show pack commitment mismatch");
      if (pack.frozen) {
        const storedBeacon = db.prepare("SELECT signed FROM showbeacon WHERE id=1").get();
        const beacon = storedBeacon && JSON.parse(String(storedBeacon.signed));
        if (policy.chain !== chain || policy.version !== 1 || !validSlots(policy.slots) ||
            !Array.isArray(policy.entries) || policy.entries.length !== policy.total ||
            policy.slots.length > policy.total || manifestHash(policy.entries, policy.nonce) !== policy.digest ||
            !verifyBeacon(beacon, policy.round)) throw Error("Cannot verify the frozen draw and local beacon");
        const numbers = permutation(policy.entries, policy.nonce, policy.round, beacon.randomness);
        assignments = new Map(policy.slots.map((slot: any, index: number) => [slot.id, numbers[index]]));
      } else {
        if (!verifyProof(policy)) throw Error("Invalid signed assignment proof");
        assignments = new Map(policy.winners.map((winner: any) => [winner.id, winner.number]));
      }
      for (const row of released) {
        const prize = pack.slots.find((slot: any) => slot.id === row.slot);
        const slot = policy.slots.find((slot: any) => slot.id === row.slot);
        const number = assignments.get(String(row.slot));
        if (!prize || slot?.mode !== "LIVE" || prize.title !== slot.title || !number || (!pack.frozen && prize.number !== number))
          throw Error("Released award does not match the signed draw");
        sections.push(
            "<section><h1>" +
              safe(prize.title) +
              "</h1>" +
              (await photograph(prize.photo, prize.title)) +
              "<strong>" +
              safe(number) +
              "</strong></section>",
          );
      }
    }
    const html =
      '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';img-src data:;style-src \'unsafe-inline\';script-src \'unsafe-inline\'"><title>SSBS 现场备用投影</title><style>*{box-sizing:border-box}html,body{margin:0;background:#10100f;color:#f5eedd;font:3vw Georgia,serif}section{width:100vw;height:100vh;padding:5vh 5vw;display:none;text-align:center;align-content:center}section.active{display:grid}section.black{background:#000}h1,strong{color:#ddc080;margin:.3em;font-size:1.9em}strong{letter-spacing:.14em}img{max-height:55vh;max-width:84vw;margin:auto}</style>' +
      sections.join("") +
      `<section class="black" aria-label="黑场"></section><script>
const slides = [...document.querySelectorAll("section")];
const labels = [...document.querySelectorAll("[data-en]")].map(el => [el, el.textContent]);
let index = 1;
function show(next) {
  index = Math.min(slides.length - 1, Math.max(0, next));
  slides.forEach((el, i) => el.classList.toggle("active", index === i));
}
function language(english) {
  document.documentElement.lang = english ? "en" : "zh-CN";
  document.title = english ? "SSBS offline projector" : "SSBS 现场备用投影";
  labels.forEach(([el, chinese]) => { el.textContent = english ? el.dataset.en : chinese; });
  slides.at(-1).setAttribute("aria-label", english ? "Blackout" : "黑场");
}
language(new URLSearchParams(location.search).get("lang") === "en");
show(1);
addEventListener("keydown", event => {
  if (event.key === "ArrowRight") show(index + 1);
  else if (event.key === "ArrowLeft") show(index - 1);
  else if (event.key === "Escape") show(1);
  else if (event.key.toLowerCase() === "b") show(slides.length - 1);
  else if (event.key.toLowerCase() === "l") language(document.documentElement.lang !== "en");
});
</script>`;
    await writeFile(output, html, { flag: "wx" });
    console.log(sections.length + " public slides exported");
  } finally {
    db.close();
  }
} else if (
  (action === "sign" || action === "verify") &&
  input &&
  arg &&
  output
) {
  const html = await readFile(input),
    key = await readFile(arg);
  if (action === "sign")
    await writeFile(output, sign(null, html, key), { flag: "wx" });
  else if (!verify(null, html, key, await readFile(output)))
    throw Error("Fallback signature invalid");
  console.log(action, createHash("sha256").update(html).digest("hex"));
} else
  throw Error(
    "export VENUE_SQLITE MEDIA_DIR NEW_HTML | sign HTML PRIVATE_KEY NEW_SIGNATURE | verify HTML PUBLIC_KEY SIGNATURE",
  );

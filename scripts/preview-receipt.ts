import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { renderReceipt, standardReceiptTemplate } from "../apps/api/receipt-email.ts";

const dir = process.argv[2] || "test-results/receipts";
const order = "FICTIONAL-2027-220";
const preview = renderReceipt(standardReceiptTemplate, {
  package: "典藏 1314 · 虚构样张 / Fictional sample",
  count: "220",
  order,
  numbers: "90000001 – 90000220",
  link: "https://preview.invalid/tickets",
  pdf: "https://preview.invalid/api/v1/me/download/" + order + "/pdf",
}, 131400);

await mkdir(dir, { recursive: true });
await writeFile(join(dir, "ticket-email.html"), preview.html);
console.log(join(dir, "ticket-email.html"));

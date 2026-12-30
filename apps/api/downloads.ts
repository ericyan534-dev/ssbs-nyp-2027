import QRCode from "qrcode";
import { createHmac, timingSafeEqual } from "node:crypto";
import { session, staff } from "./auth.ts";
import { audit, fail, one, rows, type Store } from "./db.ts";
const entry = (n: number) => String(n).padStart(8, "0");
export function collector(order: string, numbers: number[], disabled = new Set<number>()) {
  const lines = [
    "SSBS NEW YEAR PARTY 2027",
    "Lottery entry certificate",
    "Order " + order,
    "Total entries: " + numbers.length,
    "",
    "Issued entry numbers",
  ];
  let start = numbers[0],
    prev = start;
  for (const n of [...numbers.slice(1), Infinity]) {
    if (n !== prev + 1 || disabled.has(n) !== disabled.has(prev)) {
      lines.push(entry(start) + (start === prev ? "" : " - " + entry(prev)) + (disabled.has(prev) ? "  DISABLED - excluded from draw" : ""));
      start = n;
    }
    prev = n;
  }
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += 38) pages.push(lines.slice(i, i + 38));
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count " +
      pages.length +
      " /Kids [" +
      pages.map((_, i) => 4 + 2 * i + " 0 R").join(" ") +
      "] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",
  ];
  for (const [i, p] of pages.entries()) {
    const stream =
      "BT /F 12 Tf 50 770 Td 17 TL " +
      p.map((l, j) => (j ? "T* " : "") + "(" + l + ") Tj").join("\n") +
      " ET";
    objects.push(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F 3 0 R >> >> /Contents " +
        (5 + i * 2) +
        " 0 R >>",
      "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
    );
  }
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += i + 1 + " 0 obj\n" + o + "\nendobj\n";
  });
  const xref = pdf.length;
  pdf +=
    "xref\n0 " +
    offsets.length +
    "\n0000000000 65535 f \n" +
    offsets
      .slice(1)
      .map((n) => String(n).padStart(10, "0") + " 00000 n \n")
      .join("") +
    "trailer\n<< /Size " +
    offsets.length +
    " /Root 1 0 R >>\nstartxref\n" +
    xref +
    "\n%%EOF";
  return Buffer.from(pdf);
}
export function downloads(app: any, db: Store, key: string | Buffer) {
  const sig = (id: string, user: string, expiry: string, kind: string) =>
    createHmac("sha256", key)
      .update([id, user, expiry, kind].join("|"))
      .digest("hex");
  app.get("/api/v1/admin/order/:id/pdf", async (req: any, reply: any) => {
    const actor = await staff(db, req, ["admin", "finance"]),
      id = String(req.params.id);
    const numbers = await rows(
      db,
      "SELECT e.id,e.eligible FROM entries e JOIN orders o ON o.id=e.order_id WHERE o.id=$1 AND o.status='ENTRIES_ISSUED' ORDER BY e.id",
      [id],
    );
    if (!numbers.length) fail(404, "没有有效抽奖券");
    await audit(db, actor.id, "ticket.pdf_regenerated", { id });
    return reply
      .type("application/pdf")
      .header(
        "Content-Disposition",
        'attachment; filename="NYP-' + id + '.pdf"',
      )
      .send(
        collector(
          id,
          numbers.map((n) => n.id), new Set(numbers.filter(n => !n.eligible).map(n => n.id)),
        ),
      );
  });
  function signedFile(id: string, user: string, kind: string) {
    const exp = String(Date.now() + 120000);
    return (
      "/api/v1/me/file/" +
      encodeURIComponent(id) +
      "/" +
      kind +
      "?exp=" +
      exp +
      "&sig=" +
      sig(id, user, exp, kind)
    );
  }
  async function claim(id: string, user: string) {
    const row = await one(
      db,
      "SELECT claim_key FROM award_register s JOIN entries e ON s.winner=e.id WHERE s.id=$1 AND e.user_id=$2 AND revealed IS NOT NULL AND redeemed IS NULL",
      [id, user],
    );
    if (!row) fail(404, "无有效凭证");
    return row.claim_key;
  }
  app.get("/api/v1/me/claims/:id/qr", async (req: any, reply: any) => {
    const u = await session(db, req),
      id = req.params.id;
    await claim(id, u.id);
    return reply.redirect(signedFile(id, u.id, "claim"));
  });
  app.get("/api/v1/me/download/:id/:kind", async (req: any, reply: any) => {
    const u = await session(db, req),
      { id, kind } = req.params;
    if (!["csv", "pdf"].includes(kind)) fail(404, "类型无效");
    if (
      !(await one(
        db,
        "SELECT id FROM orders WHERE user_id=$1 AND id=$2 AND status='ENTRIES_ISSUED'",
        [u.id, id],
      ))
    )
      fail(404, "未找到");
    return reply.redirect(signedFile(id, u.id, kind));
  });
  app.get("/api/v1/me/file/:id/:kind", async (req: any, reply: any) => {
    const u = await session(db, req),
      { id, kind } = req.params,
      { sig: s, exp } = req.query,
      now = Date.now();
    if (
      !["pdf", "csv", "claim"].includes(kind) ||
      !/^\d+$/.test(exp) ||
      +exp < now ||
      +exp > now + 120000 ||
      typeof s !== "string" ||
      !/^[0-9a-f]{64}$/.test(s) ||
      !timingSafeEqual(Buffer.from(s), Buffer.from(sig(id, u.id, exp, kind)))
    )
      fail(403, "下载链接已失效");
    if (kind === "claim")
      return reply.type("image/png").send(
        await QRCode.toBuffer(await claim(id, u.id), {
          width: 260,
          margin: 4,
        }),
      );
    const tickets = await rows(
        db,
        "SELECT e.id,e.eligible FROM entries e JOIN orders o ON o.id=e.order_id WHERE e.user_id=$1 AND e.order_id=$2 AND o.status='ENTRIES_ISSUED' ORDER BY e.id",
        [u.id, id],
      );
    const ids = tickets.map(e => e.id);
    const disabled = new Set<number>(tickets.filter(e => !e.eligible).map(e => e.id));
    if (!ids.length) fail(404, "找不到抽奖券");
    reply.header(
      "Content-Disposition",
      'attachment; filename="NYP-' + id + "." + kind + '"',
    );
    return kind === "pdf"
      ? reply.type("application/pdf").send(collector(id, ids, disabled))
      : reply
          .type("text/csv")
          .send(disabled.size ? "entry_number,draw_status\r\n" + tickets.map(e => entry(e.id) + "," + (e.eligible ? "eligible" : "disabled")).join("\r\n") : "entry_number\r\n" + ids.map(entry).join("\r\n"));
  });
}

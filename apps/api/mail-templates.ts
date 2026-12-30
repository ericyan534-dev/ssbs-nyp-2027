import { renderReceipt, type ReceiptFields } from "./receipt-email.ts";
import { fail, mail, one, type Query } from "./db.ts";

export const variables = {
  receipt: ["package", "count", "order", "numbers", "link", "pdf"],
  winner: ["prize", "number", "link"],
} as const;
export type MailKind = keyof typeof variables;

export function validateTemplate(kind: MailKind, subject: string, body: string) {
  const names = variables[kind];
  const text = body.replace(/\{\{([a-z]+)\}\}/g, (_, name) => {
    if (!(names as readonly string[]).includes(name)) fail(400, "模板包含未知字段");
    return "";
  });
  if (/[{}\r\n]/.test(subject) || /[{}]/.test(text) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(body + subject))
    fail(400, "请检查邮件主题和模板括号");
  for (const name of names)
    if (!body.includes("{{" + name + "}}")) fail(400, "模板必须保留字段 {{" + name + "}}");
}

export async function templateMail<K extends MailKind>(
  db: Query, key: string, to: string, owner: string, kind: K,
  values: Record<(typeof variables)[K][number], string>,
) {
  if (kind === "receipt") {
    const receipt = values as ReceiptFields;
    const order = await one(db, `SELECT t.subject,t.body,o.fen,o.package_name,o.entries
      FROM orders o JOIN mail_templates t ON t.kind='receipt'
      WHERE o.id=$1 AND o.user_id=$2 AND o.profile->>'email'=$3 AND o.status='ENTRIES_ISSUED'`,
      [receipt.order, owner, to]);
    if (!order || String(order.entries) !== receipt.count) throw Error("Issued receipt does not match order");
    const rendered = renderReceipt(order.body, { ...receipt, package: order.package_name }, order.fen);
    await mail(db, key, to, order.subject, rendered.text, { owner, kind, html: rendered.html });
    return;
  }
  const template = await one(db, "SELECT subject,body FROM mail_templates WHERE kind=$1", [kind]);
  if (!template) throw Error("Transactional mail template missing");
  const body = String(template.body).replace(/\{\{([a-z]+)\}\}/g, (_, name: keyof typeof values) => values[name]);
  await mail(db, key, to, template.subject, body, { owner, kind });
  await db.query("SELECT pg_notify('nyp_receipt_ready','')");
}

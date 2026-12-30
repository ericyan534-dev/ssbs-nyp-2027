export type ReceiptFields = {
  package: string;
  count: string;
  order: string;
  numbers: string;
  link: string;
  pdf: string;
};

export const standardReceiptTemplate = [
  "票种 / Package · {{package}}",
  "号码数量 / Entries · {{count}}",
  "订单 / Order · {{order}}",
  "抽奖号码 / Your numbers · {{numbers}}",
  "",
  "我的抽奖券 / My tickets",
  "{{link}}",
  "",
  "登录后下载 PDF / Sign in to download your PDF",
  "{{pdf}}",
].join("\n");

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!
));
const label = "font:12px/1.5 Arial,'PingFang SC','Microsoft YaHei',sans-serif;letter-spacing:.35px";
const serif = "Georgia,'Songti SC','Noto Serif CJK SC',serif";
const mono = "'Courier New',monospace";

export function renderReceipt(template: string, fields: ReceiptFields, fen: number) {
  const count = Number(fields.count);
  const range = /^(\d{8,10}) – (\d{8,10})$/.exec(fields.numbers);
  if (!range || !Number.isSafeInteger(count) || count < 1 || Number(range[1]) < 1 ||
      Number(range[2]) > 2147483647 || Number(range[2]) - Number(range[1]) + 1 !== count ||
      !Number.isSafeInteger(fen) || fen < 0) throw Error("Invalid issued receipt values");

  const tickets = new URL(fields.link);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(tickets.hostname);
  if (!(tickets.protocol === "https:" || (local && tickets.protocol === "http:")) ||
      tickets.href !== tickets.origin + "/tickets") throw Error("Invalid ticket account URL");
  const download = tickets.origin + "/api/v1/me/download/" + encodeURIComponent(fields.order);
  if (fields.pdf !== download + "/pdf") throw Error("Invalid ticket download URL");

  const codes = count <= 220 ? Array.from({ length: count }, (_, i) =>
    String(Number(range[1]) + i).padStart(8, "0")) : [];
  const price = "¥" + (fen / 100).toFixed(2);
  const rangeText = count === 1 ? range[1] : fields.numbers;
  const message = template.replace(/\{\{([a-z]+)\}\}/g, (_, name: keyof ReceiptFields) =>
    name === "numbers" ? rangeText : fields[name]);
  const text = [
    message, "票面总额 / Ticket value · " + price,
    ...(codes.length ? ["完整号码 / All ticket numbers", codes.join("  ")] : [
      "此订单包含上述范围内的每一个号码。 / This order contains every number in the range shown.",
    ]),
    "登录后下载 CSV / Sign in to download the CSV", download + "/csv",
  ].join("\n\n");

  // Use inline styles, real text and presentation tables so the ticket survives
  // image blocking and email clients that discard the head or media queries.
  const customMessage = template === standardReceiptTemplate ? "" :
    `<p style="margin:0 0 24px;line-height:1.65;color:#efe6d3;word-break:break-word">${esc(message).replace(/\r?\n/g, "<br>")}</p>`;
  const list = codes.length
    ? `<p style="margin:0;font:14px/2.1 ${mono};color:#29231c">${codes.map(n =>
        `<span style="display:inline-block;min-width:9.5ch;margin-right:5px">${n}</span>`).join(" ")}</p>`
    : `<p style="margin:0;line-height:1.6">此订单包含以上范围内的每一个号码。<br><span lang="en">Your order includes every number in this range. Use the download links above for the complete list.</span></p>`;
  const html = `<!doctype html>
<html lang="zh-Hans"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>抽奖凭证 · Raffle tickets</title></head>
<body style="margin:0;background:#10100f;color:#eee7d4;font:15px/1.5 Arial,'PingFang SC','Microsoft YaHei',sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#10100f"><tr><td align="center" style="padding:20px 10px">
<!--[if mso]><table role="presentation" width="600" cellspacing="0" cellpadding="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;text-align:left;border:1px solid #84724d;border-top:4px double #ddc080;background:#1b1b18">
<tr><td style="padding:17px 22px;border-bottom:1px solid #534b39;color:#e3c98d;font:15px/1.25 ${serif};letter-spacing:.7px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="font:15px/1.35 ${serif};color:#e3c98d">SSBS <span style="color:#a99b7d">/</span> New Year Party</td><td align="right" style="font:italic 24px/1 ${serif};letter-spacing:1px;color:#e3c98d">2027</td></tr></table></td></tr>
<tr><td style="padding:24px 22px 20px">
<h1 style="margin:0;color:#faf2df;font:normal 40px/1.15 ${serif}">抽奖凭证</h1>
<p lang="en" style="margin:5px 0 20px;color:#ddc080;font:italic 21px/1.35 ${serif}">Your raffle tickets</p>
<p style="margin:0 0 2px;${label};color:#c3b69c">票种 / Package</p>
<p style="margin:0 0 13px;font-size:19px;color:#f2ead8;word-break:break-word">${esc(fields.package)}</p>
<p style="margin:0;color:#d9ceb5">票面总额 / Ticket value &nbsp; <strong style="color:#faf2df">${price}</strong></p></td></tr>
<tr><td style="padding:0 22px 22px">${customMessage}
<a href="${esc(tickets.href)}" style="display:inline-block;padding:10px 14px;background:#ddc080;color:#242117;font-weight:bold;text-decoration:none;border:1px solid #e5d099">我的抽奖券 / My tickets</a>
<p style="margin:12px 0 0;color:#d3c8b0;font-size:13px">下载号码 / Download numbers &nbsp;
<a href="${esc(fields.pdf)}" style="color:#f0d394;text-decoration:underline;font-weight:bold">PDF</a> &nbsp;·&nbsp;
<a href="${esc(download + "/csv")}" style="color:#f0d394;text-decoration:underline;font-weight:bold">CSV</a></p></td></tr>
<tr><td style="padding:20px 22px;background:#eadfc8;color:#29231c;border-top:4px double #766644">
<p style="margin:0;${label};color:#5c4b32">号码范围 / Ticket range</p>
<p style="margin:5px 0 4px;font:bold 21px/1.4 ${mono};color:#28221a">${esc(rangeText)}</p>
<p style="margin:0 0 15px;color:#51452f">${count} 张抽奖券 / ${count} ${count === 1 ? "ticket" : "tickets"}</p>
<div style="padding-top:13px;border-top:1px solid #998762">${list}</div></td></tr>
<tr><td style="padding:18px 22px 24px;border-top:4px double #b39a69">
<p style="margin:0 0 3px;${label};color:#c3b69c">订单号 / Order number</p>
<p style="margin:0;font:14px/1.5 ${mono};color:#f2ead8;word-break:break-all">${esc(fields.order)}</p></td></tr>
</table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`;
  return { text, html };
}

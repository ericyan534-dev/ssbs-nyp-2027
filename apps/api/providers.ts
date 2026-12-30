import {
  createSign,
  createVerify,
  createDecipheriv,
  randomBytes,
} from "node:crypto";
import { readFileSync } from "node:fs";
import { fail } from "./db.ts";
export type Provider = "wechat" | "alipay" | "sandbox";
type Order = {
  id: string;
  fen: number;
  package_name: string;
  cutoff?: number | string | null;
};
type Config = Record<string, string | undefined>;
export const methods = (env: Config) => [
  ...(env.WECHAT_APP_ID &&
  env.WECHAT_MCH_ID &&
  env.WECHAT_KEY_FILE &&
  env.WECHAT_SERIAL &&
  env.WECHAT_PLATFORM_KEY_FILE &&
  env.WECHAT_PLATFORM_SERIAL &&
  env.WECHAT_API_V3_KEY
    ? ["wechat"]
    : []),
  ...(env.ALIPAY_APP_ID &&
  env.ALIPAY_SELLER_ID &&
  env.ALIPAY_KEY_FILE &&
  env.ALIPAY_PLATFORM_KEY_FILE
    ? ["alipay"]
    : []),
];
const sign = (text: string, key: string) =>
  createSign("RSA-SHA256").update(text).sign(readFileSync(key), "base64");
const verify = (text: string, sig: string, key: string) =>
  createVerify("RSA-SHA256")
    .update(text)
    .verify(readFileSync(key), sig, "base64");
export const ordered = (body: Record<string, string>) =>
  Object.keys(body)
    .filter((k) => body[k] !== "" && k !== "sign")
    .sort()
    .map((k) => k + "=" + body[k])
    .join("&");
const pad = (v: number) => String(v).padStart(2, "0");
function shanghaiTime(time = Date.now()) {
  return new Date(time + 8 * 3600000)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
}
function paymentExpiry(order: Order) {
  const now = Date.now(),
    end = Math.min(Number(order.cutoff) || Infinity, now + 2 * 3600000);
  if (end <= now) fail(409, "销售已结束");
  return new Date(end);
}
function wechatOrder(order: Order, origin: string, env: Config) {
  return {
    appid: env.WECHAT_APP_ID,
    mchid: env.WECHAT_MCH_ID,
    description: order.package_name,
    out_trade_no: order.id,
    notify_url: origin + "/api/v1/payments/wechat",
    amount: { total: order.fen, currency: "CNY" },
    time_expire: paymentExpiry(order)
      .toISOString()
      .replace(/\.\d{3}Z$/, "+00:00"),
  };
}
export function verifyWechatMessage(raw: string, headers: any, env: Config) {
  const time = headers["wechatpay-timestamp"],
    nonce = headers["wechatpay-nonce"],
    sig = headers["wechatpay-signature"];
  if (
    !time ||
    !/^\d+$/.test(time) ||
    Math.abs(Date.now() / 1000 - Number(time)) > 300 ||
    !nonce ||
    !sig ||
    headers["wechatpay-serial"] !== env.WECHAT_PLATFORM_SERIAL
  )
    fail(403, "微信签名无效");
  if (
    !verify(
      [time, nonce, raw, ""].join("\n"),
      sig,
      env.WECHAT_PLATFORM_KEY_FILE!,
    )
  )
    fail(403, "微信签名无效");
}
export async function checkoutLink(
  provider: string,
  order: Order,
  ip: string,
  origin: string,
  env: Config,
  fetcher = fetch,
) {
  if (!methods(env).includes(provider)) fail(503, "支付渠道尚未开通");
  if (provider === "alipay") {
    const p = {
      app_id: env.ALIPAY_APP_ID!,
      method: "alipay.trade.wap.pay",
      format: "JSON",
      charset: "utf-8",
      sign_type: "RSA2",
      timestamp: shanghaiTime(),
      version: "1.0",
      notify_url: origin + "/api/v1/payments/alipay",
      return_url: origin + "/tickets",
      biz_content: JSON.stringify({
        out_trade_no: order.id,
        total_amount: Math.floor(order.fen / 100) + "." + pad(order.fen % 100),
        subject: order.package_name,
        product_code: "QUICK_WAP_WAY",
        time_expire: shanghaiTime(paymentExpiry(order).getTime()),
      }),
    };
    return (
      "https://openapi.alipay.com/gateway.do?" +
      new URLSearchParams({
        ...p,
        sign: sign(ordered(p), env.ALIPAY_KEY_FILE!),
      })
    );
  }
  const result = await wechatApi(
    "POST",
    "/v3/pay/transactions/h5",
    {
      ...wechatOrder(order, origin, env),
      scene_info: { payer_client_ip: ip, h5_info: { type: "Wap" } },
    },
    env,
    fetcher,
  );
  const url = new URL(result.h5_url);
  if (url.protocol !== "https:") fail(502, "支付链接无效");
  url.searchParams.set("redirect_url", origin + "/tickets");
  return url.href;
}
export function receipt(
  provider: string,
  raw: string,
  headers: any,
  env: Config,
) {
  if (!methods(env).includes(provider)) fail(503, "支付渠道尚未开通");
  if (provider === "alipay") {
    const q = new URLSearchParams(raw);
    if ([...q.keys()].length !== new Set(q.keys()).size) fail(400, "重复参数");
    const p = Object.fromEntries(q);
    const { sign: signature, sign_type, ...signed } = p;
    if (
      sign_type !== "RSA2" ||
      !signature ||
      !verify(ordered(signed), signature, env.ALIPAY_PLATFORM_KEY_FILE!) ||
      p.app_id !== env.ALIPAY_APP_ID ||
      p.seller_id !== env.ALIPAY_SELLER_ID
    )
      fail(403, "支付宝签名或商户无效");
    if (!["TRADE_SUCCESS", "TRADE_FINISHED"].includes(p.trade_status))
      return null;
    if (!/^\d+(\.\d{1,2})?$/.test(p.total_amount)) fail(400, "金额无效");
    const [units, cents = ""] = p.total_amount.split(".");
    return {
      order: p.out_trade_no,
      txn: p.trade_no,
      fen: Number(units) * 100 + Number(cents.padEnd(2, "0")),
    };
  }
  verifyWechatMessage(raw, headers, env);
  const event = JSON.parse(raw);
  if (event.event_type !== "TRANSACTION.SUCCESS") return null;
  const r = event.resource;
  if (r.algorithm !== "AEAD_AES_256_GCM") fail(403, "加密格式无效");
  const data = Buffer.from(r.ciphertext, "base64"),
    cipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(env.WECHAT_API_V3_KEY!),
      r.nonce,
    );
  cipher.setAuthTag(data.subarray(-16));
  cipher.setAAD(Buffer.from(r.associated_data || ""));
  const p = JSON.parse(
    Buffer.concat([
      cipher.update(data.subarray(0, -16)),
      cipher.final(),
    ]).toString(),
  );
  if (
    p.appid !== env.WECHAT_APP_ID ||
    p.mchid !== env.WECHAT_MCH_ID ||
    p.trade_state !== "SUCCESS" ||
    p.amount.currency !== "CNY"
  )
    fail(403, "交易信息无效");
  return { order: p.out_trade_no, txn: p.transaction_id, fen: p.amount.total };
}

async function wechatApi(
  method: string,
  path: string,
  data: object | null,
  env: Config,
  fetcher = fetch,
) {
  const body = data ? JSON.stringify(data) : "",
    time = String(Math.floor(Date.now() / 1000)),
    nonce = randomBytes(16).toString("hex");
  const signature = sign(
    [method, path, time, nonce, body, ""].join("\n"),
    env.WECHAT_KEY_FILE!,
  );
  const response = await fetcher("https://api.mch.weixin.qq.com" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization:
        'WECHATPAY2-SHA256-RSA2048 mchid="' +
        env.WECHAT_MCH_ID +
        '",nonce_str="' +
        nonce +
        '",signature="' +
        signature +
        '",timestamp="' +
        time +
        '",serial_no="' +
        env.WECHAT_SERIAL +
        '"',
    },
    ...(body ? { body } : {}),
    signal: AbortSignal.timeout(10000),
  });
  const raw = await response.text();
  verifyWechatMessage(
    raw,
    response.headers ? Object.fromEntries(response.headers) : {},
    env,
  );
  if (!response.ok) {
    const error = raw ? JSON.parse(raw) : {};
    if (method === "GET" && error.code === "ORDER_NOT_EXIST")
      return { missing: true };
    fail(502, "微信支付对账未完成");
  }
  return raw ? JSON.parse(raw) : {};
}
function signedResponse(raw: string, name: string) {
  // Alipay signs the exact JSON bytes of the response object, including its whitespace.
  const key = JSON.stringify(name);
  const at = raw.indexOf(key);
  if (at < 0) fail(502, "支付响应缺少签名内容");
  let i = raw.indexOf(":", at + key.length) + 1;
  while (/\s/.test(raw[i] || "x")) i++;
  const start = i;
  if (raw[i] !== "{") fail(502, "无效支付响应");
  let depth = 0,
    quoted = false,
    escaped = false;
  for (; i < raw.length; i++) {
    const c = raw[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return raw.slice(start, i + 1);
  }
  fail(502, "支付响应不完整");
}
async function alipayApi(
  method: string,
  content: object,
  env: Config,
  fetcher = fetch,
) {
  const p = {
    app_id: env.ALIPAY_APP_ID!,
    method,
    format: "JSON",
    charset: "utf-8",
    sign_type: "RSA2",
    timestamp: shanghaiTime(),
    version: "1.0",
    biz_content: JSON.stringify(content),
  };
  const response = await fetcher("https://openapi.alipay.com/gateway.do", {
    method: "POST",
    body: new URLSearchParams({
      ...p,
      sign: sign(ordered(p), env.ALIPAY_KEY_FILE!),
    }),
    signal: AbortSignal.timeout(10000),
  });
  const raw = await response.text(),
    signed = signedResponse(raw, method.replaceAll(".", "_") + "_response"),
    sig = JSON.parse(raw).sign;
  if (
    !response.ok ||
    !sig ||
    !verify(signed, sig, env.ALIPAY_PLATFORM_KEY_FILE!)
  )
    fail(502, "支付宝响应验证失败");
  const result = JSON.parse(signed);
  if (
    method === "alipay.trade.query" &&
    result.sub_code === "ACQ.TRADE_NOT_EXIST"
  )
    return { missing: true };
  if (result.code !== "10000") fail(502, "支付宝对账未完成");
  return result;
}
export async function queryPayment(order: any, env: Config) {
  if (!methods(env).includes(order.provider)) fail(503, "支付渠道未配置");
  if (order.provider === "wechat") {
    const r = await wechatApi(
      "GET",
      "/v3/pay/transactions/out-trade-no/" +
        encodeURIComponent(order.id) +
        "?mchid=" +
        encodeURIComponent(env.WECHAT_MCH_ID!),
      null,
      env,
    );
    if (r.missing) return { status: "MISSING" };
    if (
      r.mchid !== env.WECHAT_MCH_ID ||
      r.appid !== env.WECHAT_APP_ID ||
      r.out_trade_no !== order.id
    )
      fail(409, "商户订单不匹配");
    if (r.trade_state === "SUCCESS" && r.amount.currency === "CNY")
      return { status: "PAID", txn: r.transaction_id, fen: r.amount.total };
    return {
      status: ["CLOSED", "REVOKED", "PAYERROR"].includes(r.trade_state)
        ? "CLOSED"
        : "PENDING",
    };
  }
  const r = await alipayApi(
    "alipay.trade.query",
    { out_trade_no: order.id },
    env,
  );
  if (r.missing) return { status: "MISSING" };
  if (r.out_trade_no !== order.id) fail(409, "订单不匹配");
  if (["TRADE_SUCCESS", "TRADE_FINISHED"].includes(r.trade_status))
    return {
      status: "PAID",
      txn: r.trade_no,
      fen: Math.round(Number(r.total_amount) * 100),
    };
  return { status: r.trade_status === "TRADE_CLOSED" ? "CLOSED" : "PENDING" };
}
export async function providerRefund(order: any, env: Config) {
  if (!methods(env).includes(order.provider)) fail(503, "支付渠道未配置");
  const ref = "RF" + order.id;
  if (order.provider === "wechat") {
    const r = await wechatApi(
      "POST",
      "/v3/refund/domestic/refunds",
      {
        out_trade_no: order.id,
        out_refund_no: ref,
        amount: { refund: order.fen, total: order.fen, currency: "CNY" },
      },
      env,
    );
    if (r.out_refund_no !== ref || r.amount.refund !== order.fen)
      fail(409, "退款数据不匹配");
    return r.status === "SUCCESS";
  }
  const r = await alipayApi(
    "alipay.trade.refund",
    {
      out_trade_no: order.id,
      out_request_no: ref,
      refund_amount: (order.fen / 100).toFixed(2),
    },
    env,
  );
  if (
    r.out_trade_no !== order.id ||
    Math.round(Number(r.refund_fee) * 100) !== order.fen
  )
    fail(409, "退款数据不匹配");
  return true;
}

export async function closePayment(order: any, env: Config) {
  if (!methods(env).includes(order.provider)) fail(503, "支付渠道未配置");
  if (order.provider === "wechat")
    await wechatApi(
      "POST",
      "/v3/pay/transactions/out-trade-no/" +
        encodeURIComponent(order.id) +
        "/close",
      { mchid: env.WECHAT_MCH_ID },
      env,
    );
  else await alipayApi("alipay.trade.close", { out_trade_no: order.id }, env);
}

export async function embeddedWechatPayment(
  order: Order,
  code: string,
  origin: string,
  env: Config,
  fetcher = fetch,
) {
  if (!env.WECHAT_OAUTH_SECRET || !methods(env).includes("wechat"))
    fail(503, "微信内支付尚未开通");
  const identityUrl = new URL(
    "https://api.weixin.qq.com/sns/oauth2/access_token",
  );
  identityUrl.search = new URLSearchParams({
    appid: env.WECHAT_APP_ID!,
    secret: env.WECHAT_OAUTH_SECRET,
    code,
    grant_type: "authorization_code",
  }).toString();
  const res = await fetcher(identityUrl, { signal: AbortSignal.timeout(6000) }),
    identity = await res.json();
  if (
    !res.ok ||
    identity.errcode ||
    typeof identity.openid !== "string" ||
    !identity.openid
  )
    fail(409, "微信授权已失效，请在订单中重试");
  const prepay = await wechatApi(
    "POST",
    "/v3/pay/transactions/jsapi",
    { ...wechatOrder(order, origin, env), payer: { openid: identity.openid } },
    env,
    fetcher,
  );
  if (typeof prepay.prepay_id !== "string" || !prepay.prepay_id)
    fail(502, "微信未返回支付凭证");
  const appId = env.WECHAT_APP_ID!,
    timeStamp = String(Math.floor(Date.now() / 1000)),
    nonceStr = randomBytes(16).toString("hex"),
    pkg = "prepay_id=" + prepay.prepay_id;
  return {
    appId,
    timeStamp,
    nonceStr,
    package: pkg,
    signType: "RSA",
    paySign: sign(
      [appId, timeStamp, nonceStr, pkg, ""].join("\n"),
      env.WECHAT_KEY_FILE!,
    ),
  };
}

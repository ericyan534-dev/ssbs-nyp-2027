import {smallAwards} from "./small-awards.ts";
import {listenForWins} from "./winner-events.ts";
import { disabledRanges } from "./ticket-eligibility.ts";
import { hostedProduct } from "./jinshuju.ts";
import { merchantCashier } from "./merchant-cashier.ts";
import { templateMail } from "./mail-templates.ts";
import { randomUUID } from "node:crypto";
import { rows, one, fail, string, integer, audit, type Query, type Store } from "./db.ts";
import { session, hash, token, limit } from "./auth.ts";
import {
  methods,
  receipt,
  checkoutLink,
  embeddedWechatPayment,
} from "./providers.ts";
export const numberOf = (n: number) => String(n).padStart(8, "0");
function registerSearch(raw: unknown) {
  const text = raw === undefined || (typeof raw === "string" && !raw.trim())
    ? "" : string(raw, 100);
  const digits = /^[0-9]+$/.test(text);
  const number = digits ? Number(text) : 0;
  return { text, digits, entry: number > 0 && number <= 2147483647 ? number : null };
}
const complimentaryMaxEntries = 500;

export async function issueEntries(tx: Query, o: any, origin: string, actor?: string) {
  const id = o.id;
  const complimentary = o.provider === "complimentary";
  const { first } = await one(tx, "SELECT reserve_entry_range($1) AS first", [o.entries]);
  const last = first + o.entries - 1;
  await tx.query(
    "INSERT INTO entries(id,order_id,user_id) SELECT n,$1,$2 FROM generate_series($3::int,$4::int) AS n",
    [id, o.user_id, first, last],
  );
  await tx.query(
    "UPDATE orders SET status='ENTRIES_ISSUED',paid=$2 WHERE id=$1",
    [id, complimentary ? null : Date.now()],
  );
  await templateMail(
    tx,
    "receipt:" + id,
    o.profile.email,
    o.user_id,
    "receipt",
    {
      package: o.package_name,
      count: String(o.entries),
      order: id,
      numbers: numberOf(first) + " – " + numberOf(last),
      link: origin + "/tickets",
      pdf: origin + "/api/v1/me/download/" + encodeURIComponent(id) + "/pdf",
    },
  );
  // PostgreSQL publishes this only when the tickets and their receipt commit.
  if (o.provider === "jinshuju") await tx.query("SELECT pg_notify('nyp_receipt_ready','')");
  await audit(tx, actor ?? (complimentary ? o.user_id : "provider"), "tickets.issued", { id, count: o.entries });
  return "ENTRIES_ISSUED";
}

export async function settle(
  db: Store,
  provider: string,
  id: string,
  txn: string,
  fen: number,
  origin = process.env.PUBLIC_ORIGIN || "http://localhost:3000",
  wallet: string | null = null,
  confirmedAt = Date.now(),
) {
  string(txn, 128);
  return db.transaction(async (tx) => {
    // A freeze waits for in-flight settlements while independent orders can issue together.
    const gate = await one(tx, "SELECT phase,cutoff FROM event WHERE id=1 FOR SHARE");
    const o = await one(tx, "SELECT * FROM orders WHERE id=$1 FOR UPDATE", [id]);
    if (!o || o.provider === "complimentary" || o.provider !== provider || o.fen !== fen)
      fail(409, "订单与支付信息不匹配");
    const recorded = await one(
      tx,
      `INSERT INTO payments(provider,txn,order_id,fen,wallet) VALUES($1,$2,$3,$4,$5)
       ON CONFLICT DO NOTHING RETURNING order_id`,
      [provider, txn, id, fen, wallet],
    );
    if (!recorded) {
      const previous = await one(
        tx,
        "SELECT 1 FROM payments WHERE provider=$1 AND txn=$2 AND order_id=$3",
        [provider, txn, id],
      );
      if (!previous) fail(409, "交易编号冲突");
      await tx.query(
        "INSERT INTO event_counters VALUES('duplicate_callback',1) ON CONFLICT(key) DO UPDATE SET value=event_counters.value+1",
      );
      return o.status;
    }
    if (
      !["OPEN", "CLOSED"].includes(gate.phase) ||
      (provider === "jinshuju" && gate.cutoff && confirmedAt >= Number(gate.cutoff)) ||
      o.status !== "AWAITING_PAYMENT"
    ) {
      await tx.query(
        "UPDATE orders SET status='REVIEW_REQUIRED',paid=$2 WHERE id=$1",
        [id, Date.now()],
      );
      await audit(tx, "provider", "payment.review", { id });
      return "REVIEW_REQUIRED";
    }
    return issueEntries(tx, o, origin);
  });
}
function channelsFor(event: { phase: string; cutoff: number | string | null }, env: Record<string, string | undefined>, sandbox: boolean) {
  if (env.JINSHUJU_TOKEN_FILE) return ["jinshuju"];
  const merchants = methods(env);
  if (env.COMPLIMENTARY_TICKETS !== "true") return sandbox ? ["sandbox"] : merchants;
  if (merchants.length) return merchants;
  const beforeCutoff = !event.cutoff || Date.now() < Number(event.cutoff);
  return beforeCutoff && ["DRAFT", "OPEN"].includes(event.phase) ? ["complimentary"] : [];
}

export async function readProgramme(db: Query, env: Record<string, string | undefined>, sandbox: boolean) {
  const { prize_stage, prize_category_zh: zh, prize_category_en: en, tickets_per_stage, sold, progress_adjustment, ...e } = await one(db,
    `SELECT e.phase,e.starts,e.cutoff,e.policy,e.prize_stage,e.prize_category_zh,e.prize_category_en,
       l.tickets_per_stage, CASE WHEN l.id IS NOT NULL THEN (SELECT coalesce(sum(tickets),0) FROM prize_sale_credits) END AS sold,
       coalesce(c.value,0) AS progress_adjustment
     FROM event e LEFT JOIN prize_sales_launch l ON l.id=e.id
     LEFT JOIN event_counters c ON c.key='prize_progress_adjustment' WHERE e.id=1`);
  const automatic = tickets_per_stage != null;
  const tickets = Math.max(0, Number(sold) + Number(progress_adjustment));
  const stage = automatic ? Math.min(4, 1 + Math.floor(tickets / tickets_per_stage)) : prize_stage;
  const progressPercent = automatic ? Math.min(100, 25 + tickets * 25 / tickets_per_stage) : stage * 25;
  // Older clients still position their needle using the stage and band.
  const band = stage === 4 ? 0 : Math.min(19, Math.ceil((tickets % tickets_per_stage) * 20 / tickets_per_stage));
  const category = automatic ? { zh: "年度大奖", en: "Grand prize" } : stage ? { zh, en } : null;
  const channels = channelsFor(e, env, sandbox);
  const complimentary = channels.includes("complimentary");
  const packages = await rows(
    db,
    "SELECT * FROM packages WHERE active=true AND (starts_at IS NULL OR starts_at<=$1) AND (ends_at IS NULL OR ends_at>$1) ORDER BY fen",
    [Date.now()],
  );
  return {
    ...e,
    grandPrize: { stage, round: stage === 4 ? "regular" : stage ? "earlyBird" : "upcoming", category, progressPercent, ...(automatic ? { band } : {}) },
    packages: channels.includes("jinshuju") ? packages.filter(p => hostedProduct(p.id,p.fen,p.entries)) : packages,
    channels,
    complimentaryMaxEntries: complimentary ? complimentaryMaxEntries : null,
    wechatEmbedded: !!env.WECHAT_OAUTH_SECRET,
    sandbox,
  };
}

export function commerce(
  app: any,
  db: Store,
  env: any,
  origin: string,
  sandbox: boolean,
) {
  if (env.JINSHUJU_TOKEN_FILE) {
    merchantCashier(app,db,env.JINSHUJU_TOKEN_FILE,origin,Number(env.JINSHUJU_HOURLY_LIMIT || 100));
  }
  app.get("/api/v1/programme", () => readProgramme(db, env, sandbox));
  app.get("/api/v1/prizes", () =>
    rows(
      db,
      "SELECT id,seq,title,tier,mode,instructions,photo,value_fen,sponsor,stock FROM slots ORDER BY seq",
    ),
  );
  smallAwards(app,db);
  app.get("/api/v1/results", (req: any) => {
    const search = registerSearch(req.query.q);
    return rows(
      db,
      `SELECT id,title,tier,mode,lpad(winner::text,greatest(8,length(winner::text)),'0') AS number,revealed
       FROM award_register WHERE revealed IS NOT NULL
       AND ($1::text='' OR winner=$2::int OR title=$1 OR (NOT $3::boolean AND strpos(lower(title),lower($1))>0))
       ORDER BY seq`,
      [search.text, search.entry, search.digits],
    );
  });
  app.post("/api/v1/orders", async (req: any) => {
    const u = await session(db, req),
      b = req.body || {},
      quantity = integer(b.quantity, 1, 1000),
      key = string(req.headers["idempotency-key"], 100),
      provider = string(b.provider, 20);
    return db.transaction(async (tx) => {
      const e = await one(tx, "SELECT * FROM event WHERE id=1 FOR UPDATE");
      const previous = await one(
        tx,
        "SELECT * FROM orders WHERE user_id=$1 AND request_key=$2",
        [u.id, key],
      );
      if (previous) {
        if (
          previous.package_id !== b.packageId ||
          previous.quantity !== quantity ||
          previous.provider !== provider
        )
          fail(409, "订单请求不同，请重新确认");
        return { id: previous.id, status: previous.status };
      }
      const complimentary = provider === "complimentary";
      if (!(e.phase === "OPEN" || (complimentary && e.phase === "DRAFT")) || (e.cutoff && Number(e.cutoff) <= Date.now()))
        fail(409, "当前无法购买");
      if (!channelsFor(e, env, sandbox).includes(provider)) fail(503, "支付渠道尚未开通");
      const p = await one(
        tx,
        "SELECT * FROM packages WHERE id=$1 AND active AND (starts_at IS NULL OR starts_at<=$2) AND (ends_at IS NULL OR ends_at>$2)",
        [string(b.packageId), Date.now()],
      );
      if (!p || (provider === "jinshuju" && !hostedProduct(p.id,p.fen,p.entries))) fail(400, "套餐已下架");
      if (!u.profile.email || !u.profile.className || !u.profile.realName)
        fail(422, "请先保存购票资料");
      const count = p.entries * quantity;
      if (complimentary && count > complimentaryMaxEntries)
        fail(400, "每份免付订单最多可领取 500 个抽奖号码");
      const fen = integer(p.fen * quantity, 1, 2147483647);
      integer(count, 1, 250000);
      await limit(tx, "checkout:new:" + u.id, 30, 60_000);
      const id = randomUUID().replaceAll("-", "");
      const order = await one(
        tx,
        "INSERT INTO orders(id,user_id,request_key,package_id,package_name,quantity,fen,entries,profile,provider,status,created,paid) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'AWAITING_PAYMENT',$11,NULL) RETURNING *",
        [
          id,
          u.id,
          key,
          p.id,
          p.name,
          quantity,
          fen,
          count,
          JSON.stringify(u.profile),
          provider,
          Date.now(),
        ],
      );
      return { id, status: complimentary ? await issueEntries(tx, order, origin) : order.status };
    });
  });
  app.post("/api/v1/orders/:id/pay", async (req: any) => {
    const u = await session(db, req);
    const o = await db.transaction(async (tx) => {
      const e = await one(tx, "SELECT phase,cutoff FROM event FOR SHARE");
      if (e.phase !== "OPEN" || (e.cutoff && Number(e.cutoff) <= Date.now()))
        fail(409, "销售已结束");
      const payable = await one(
        tx,
        "UPDATE orders SET checkout_started=$3 WHERE id=$1 AND user_id=$2 AND status='AWAITING_PAYMENT' RETURNING *, $4::bigint AS cutoff",
        [req.params.id, u.id, Date.now(), e.cutoff],
      );
      if (!payable) fail(409, "订单不可支付");
      await limit(tx, "checkout:pay:" + u.id, 30, 60_000);
      return payable;
    });
    if (o.provider === "jinshuju") return {url: o.request_key.startsWith("merchant-entry:")
      ? "/tickets" : "/api/v1/orders/" + o.id + "/cashier"};
    if (sandbox && o.provider === "sandbox") {
      await settle(db, "sandbox", o.id, "local-" + o.id, o.fen, origin);
      return { url: "/tickets" };
    }
    if (
      o.provider === "wechat" &&
      /MicroMessenger/i.test(String(req.headers["user-agent"]))
    ) {
      if (!env.WECHAT_OAUTH_SECRET) fail(503, "请在系统浏览器中打开此订单");
      const state = token(),
        url = new URL("https://open.weixin.qq.com/connect/oauth2/authorize");
      await db.transaction(async (tx) => {
        await tx.query("DELETE FROM wechat_checkout_states WHERE expires<=$1", [
          Date.now(),
        ]);
        await tx.query(
          "INSERT INTO wechat_checkout_states VALUES($1,$2,$3,$4)",
          [hash(state), u.id, o.id, Date.now() + 300000],
        );
      });
      url.search = new URLSearchParams({
        appid: env.WECHAT_APP_ID,
        redirect_uri: origin + "/checkout/wechat",
        response_type: "code",
        scope: "snsapi_base",
        state,
      }).toString();
      url.hash = "wechat_redirect";
      return { url: url.href };
    }
    return { url: await checkoutLink(o.provider, o, req.ip, origin, env) };
  });
  app.post("/api/v1/payments/wechat/jsapi", async (req: any) => {
    const u = await session(db, req),
      state = string(req.body?.state, 128),
      code = string(req.body?.code, 256);
    const order = await db.transaction(async (tx) => {
      const event = await one(tx, "SELECT phase,cutoff FROM event FOR SHARE");
      if (
        event.phase !== "OPEN" ||
        (event.cutoff && Number(event.cutoff) <= Date.now())
      )
        fail(409, "销售已结束");
      const challenge = await one(
        tx,
        "DELETE FROM wechat_checkout_states WHERE digest=$1 AND user_id=$2 AND expires>$3 RETURNING order_id",
        [hash(state), u.id, Date.now()],
      );
      if (!challenge) fail(409, "授权已过期，请从我的抽奖券继续支付");
      const o = await one(
        tx,
        "UPDATE orders SET checkout_started=$3 WHERE id=$1 AND user_id=$2 AND provider='wechat' AND status='AWAITING_PAYMENT' RETURNING *, $4::bigint AS cutoff",
        [challenge.order_id, u.id, Date.now(), event.cutoff],
      );
      if (!o) fail(409, "订单已处理");
      return o;
    });
    return embeddedWechatPayment(order, code, origin, env);
  });
  app.register(async function callbacks(scope: any) {
    scope.removeAllContentTypeParsers();
    for (const mime of [
      "application/json",
      "application/x-www-form-urlencoded",
    ])
      scope.addContentTypeParser(
        mime,
        { parseAs: "string" },
        (_r: any, b: string, done: any) => done(null, b),
      );
    for (const p of ["wechat", "alipay"])
      scope.post("/api/v1/payments/" + p, async (req: any, reply: any) => {
        const r = receipt(p, req.body, req.headers, env);
        if (r) await settle(db, p, r.order, r.txn, r.fen, origin);
        return p === "wechat"
          ? reply.code(204).send()
          : reply.type("text/plain").send("success");
      });
  });
  app.get("/api/v1/me/tickets", async (req: any) => {
    const u = await session(db, req);
    const page = integer(Number(req.query.page || 1), 1, 1000000);
    const search = registerSearch(req.query.q);
    return rows(
      db,
      `SELECT o.id,o.package_name,o.fen,o.entries,o.status,o.created,o.provider,o.paid,(o.request_key LIKE 'merchant-entry:%') AS merchant_submitted,CASE WHEN o.paid IS NULL THEN 0 ELSE o.fen END AS collected_fen,
              (SELECT min(id) FROM entries WHERE order_id=o.id) AS first,
              (SELECT max(id) FROM entries WHERE order_id=o.id) AS last,
              ${disabledRanges} AS disabled_ranges, matched.id AS matched_entry, matched.eligible AS matched_eligible
       FROM orders o LEFT JOIN entries matched ON matched.id=$3::int AND matched.order_id=o.id AND matched.user_id=o.user_id
       WHERE o.user_id=$1 AND ($2::text='' OR matched.id IS NOT NULL OR lower(o.id)=lower($2)
         OR (NOT $4::boolean AND strpos(lower(o.id),lower($2))>0))
       ORDER BY o.created DESC, o.id LIMIT 30 OFFSET $5`,
      [u.id, search.text, search.entry, search.digits, (page - 1) * 30],
    );
  });
  app.get("/api/v1/me/events", async (req: any, reply: any) => {
    const u = await session(db, req);
    reply.hijack();
    const stream = reply.raw;
    stream.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    });
    stream.write(": connected\n\n");
    const seen = new Set<string>();
    let busy = false, again=false;
    async function send() {
      if (busy || stream.destroyed) return;
      busy = true;
      try {
        await session(db, req);
        const wins = await rows(
          db,
          "SELECT s.id,s.title,s.tier,s.mode,s.call_until,lpad(e.id::text,greatest(8,length(e.id::text)),'0') AS number FROM award_register s JOIN entries e ON e.id=s.winner WHERE e.user_id=$1 AND (s.revealed IS NOT NULL OR (s.mode='LIVE' AND EXISTS (SELECT 1 FROM outbox m WHERE m.job_key='win:'||s.id AND m.owner_id=e.user_id))) ORDER BY s.seq",
          [u.id],
        );
        const group=wins.filter(w=>w.id.startsWith("small-"));
        for (const win of wins) {
          if(win.id.startsWith("small-")){
            if(win!==group[0])continue;
            win.id="small-batch";
            win.number=String(group.length);
          }
          if (seen.has(win.id)) continue;
          seen.add(win.id);
          stream.write(
            "event: lottery.winner_revealed\nid: " +
              win.id +
              "\ndata: " +
              JSON.stringify(win) +
              "\n\n",
          );
        }
        stream.write(": heartbeat\n\n");
      } catch {
        stream.end();
      } finally {
        busy = false;
        if(again){again=false;void send()}
      }
    }
    const detach=listenForWins(db,u.id,()=>{if(busy)again=true;else void send()});
    const timer = setInterval(send, 2500);
    stream.on("close", () => {detach();clearInterval(timer)});
    await send();
  });
  app.get("/api/v1/me/claims", async (req: any) => {
    const u = await session(db, req);
    return rows(
      db,
      "SELECT s.id,s.title,s.tier,s.mode,s.instructions,CASE WHEN s.revealed IS NOT NULL THEN s.claim_key END AS claim_key,s.redeemed,s.call_until,s.revealed,lpad(e.id::text,greatest(8,length(e.id::text)),'0') AS number FROM award_register s JOIN entries e ON e.id=s.winner WHERE e.user_id=$1 AND (s.revealed IS NOT NULL OR (s.mode='LIVE' AND EXISTS (SELECT 1 FROM outbox m WHERE m.job_key='win:'||s.id AND m.owner_id=e.user_id))) ORDER BY s.seq",
      [u.id],
    );
  });
}

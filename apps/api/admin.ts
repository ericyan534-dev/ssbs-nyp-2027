import {wakeWinners} from "./winner-events.ts";
import {drawReconciliation} from "./draw-reconcile.ts";
import {drawShow, hasInterlude, notifyLiveWinners} from "./draw-show.ts";
import {awardSlots, breakAfter, isProgramme} from "../../packages/awards/lineup.ts";
import { ticketGrants } from "./ticket-grants.ts";
import { orderLedger, auditLedger } from "./ledger-queries.ts";
import { assignFrozen } from "./draw.ts";
import { freezePool } from "./freeze-pool.ts";
import { templateMail } from "./mail-templates.ts";
import { staff } from "./auth.ts";
import { one, rows, string, integer, fail, audit, type Store } from "./db.ts";
import {
  chain,
  roundTime,
  verifyBeacon,
} from "../../packages/lottery-verifier/index.ts";
import { issuedValueFen } from "./metrics.ts";
import { numberOf, readProgramme } from "./commerce.ts";
import { ticketSalesOpen } from "../../packages/ui/event-phase.ts";
export function administration(app: any, db: Store, origin: string, env: Record<string, string | undefined>, sandbox: boolean) {
  ticketGrants(app, db, origin);
  drawShow(app, db);
  if(env.JINSHUJU_TOKEN_FILE) drawReconciliation(app, db, env.JINSHUJU_TOKEN_FILE);
  app.get("/api/v1/admin/me", async (req: any) => {
    const s = await staff(db, req, [
      "admin",
      "finance",
      "claims",
      "moderator",
      "operator",
    ]);
    return { username: s.username, role: s.role };
  });
  app.get("/api/v1/admin/overview", async (req: any) => {
    const viewer = await staff(db, req, [
      "admin",
      "finance",
      "claims",
      "operator",
      "moderator",
    ]);
    const programme = await readProgramme(db, env, sandbox);
    return {
      recentOrders: ["admin", "finance"].includes(viewer.role) ? await orderLedger(db, {}, 5) : [],
      incidents: await rows(
        db,
        "SELECT at,action FROM audit WHERE action IN ('staff.new_device','staff.mfa_failed','payment.review','claim.rejected','operations.incident','operations.recovered') ORDER BY id DESC LIMIT 5",
      ),
      latestScene:
        (
          await one(
            db,
            "SELECT detail->>'scene' AS scene FROM venue_journal WHERE detail->>'scene' IS NOT NULL ORDER BY seq DESC LIMIT 1",
          )
        )?.scene || null,
      phase: programme.phase,
      prizesEditable: programme.phase === "DRAFT" || (["OPEN","CLOSED"].includes(programme.phase) && programme.policy?.length === 0),
      starts: programme.starts,
      cutoff: programme.cutoff,
      ticketSalesOpen: ticketSalesOpen(programme),
      ...(await one(
        db,
        `SELECT count(*) AS orders,COALESCE(sum(sales_fen) FILTER(WHERE status='ENTRIES_ISSUED' AND paid IS NOT NULL),0) AS revenue,${issuedValueFen} AS income_fen,COALESCE(sum(entries) FILTER(WHERE status='ENTRIES_ISSUED'),0) AS entries,count(DISTINCT user_id) AS buyers FROM ticket_sales_report`,
      )),
      ...(await one(
        db,
        "SELECT count(*) FILTER(WHERE delivered IS NULL AND stopped_at IS NULL) AS mail_pending FROM outbox",
      )),
    };
  });
  app.get("/api/v1/admin/orders", async (req: any) => {
    await staff(db, req, ["admin", "finance"]);
    return orderLedger(db, req.query);
  });
  app.get("/api/v1/admin/audit", async (req: any) => {
    await staff(db, req);
    return auditLedger(db, req.query);
  });
  app.get("/api/v1/admin/mail", async (req: any) => {
    await staff(db, req);
    return rows(
      db,
      "SELECT id,subject,attempts,due,delivered,failure,stop_reason FROM outbox ORDER BY id DESC LIMIT 200",
    );
  });
  app.post("/api/v1/admin/mail/:id/retry", async (req: any) => {
    const u = await staff(db, req);
    return db.transaction(async (tx) => {
      const job = await one(
        tx,
        "UPDATE outbox SET due=$1 WHERE id=$2 AND delivered IS NULL AND stopped_at IS NULL RETURNING id",
        [Date.now(), req.params.id],
      );
      if (!job) fail(409, "这封邮件已处理，请刷新队列");
      await audit(tx, u.id, "mail.retry", { id: req.params.id });
      return { ok: true };
    });
  });
  async function readPublicProof() {
    const e = await one(db, "SELECT phase,policy,draw FROM event");
    const policy = {
      version: e.draw?.version ?? 2,
      chain,
      eligibility: "All valid issued entry numbers at freeze participate on equal terms, including entries issued without a payment. Refunded entries are excluded.",
      duplicatePolicy: e.draw?.version === 1
        ? "Each entry can win once. A buyer may win on more than one entry."
        : "One prize per buyer account across all Special and Grand Awards. All eligible tickets enter the shuffle. After a win, skip that buyer’s remaining tickets.",
    };
    if (!e.draw) return { ...policy, phase: e.phase, slots: e.policy || [] };
    const { digest, total, round, version } = e.draw;
    const brief = {
      ...policy,
      phase: e.phase,
      digest,
      total,
      round,
      roundAt: roundTime(round),
      version,
      chain,
      slots: e.policy,
    };
    const beacon = e.draw.beacon && {
      round: e.draw.beacon.round,
      signature: e.draw.beacon.signature,
      randomness: e.draw.beacon.randomness,
    };
    if (e.phase !== "PUBLISHED") return beacon ? { ...brief, beacon } : brief;
    return {
      ...brief,
      nonce: e.draw.nonce,
      ...(version === 2 ? {buyerHashes:e.draw.buyerHashes, buyerChecks:e.draw.buyerChecks} : {}),
      entries: [...e.draw.entries].sort(),
      beacon,
      winners: await rows(
        db,
        "SELECT id,lpad(winner::text,greatest(8,length(winner::text)),'0') AS number FROM slots ORDER BY seq",
      ),
    };
  }
  // The published proof is identical for every reader. Share its serialized
  // bytes for bursts after the show. Never cache a private record or a live phase.
  let published: {body:Buffer; until:number} | undefined;
  let reading: Promise<Buffer> | undefined;
  async function publicProofBytes() {
    const proof = await readPublicProof();
    const body = Buffer.from(JSON.stringify(proof));
    if (proof.phase === "PUBLISHED") published = {body,until:Date.now()+60000};
    return body;
  }
  app.get("/api/v1/draw/proof", async (_req:any, reply:any) => {
    const body = published && published.until > Date.now()
      ? published.body
      : await (reading ??= publicProofBytes().finally(() => { reading=undefined; }));
    return reply.type("application/json; charset=utf-8").send(body);
  });
  app.get("/api/v1/admin/packages/history", async (req: any) => {
    await staff(db, req);
    return rows(
      db,
      "SELECT id,at,actor,detail FROM audit WHERE action='package.saved' ORDER BY id DESC LIMIT 500",
    );
  });
  app.get("/api/v1/admin/packages", async (req: any) => {
    await staff(db, req);
    return rows(db, "SELECT * FROM packages ORDER BY fen,id");
  });
  app.get("/api/v1/admin/claims", async (req: any) => {
    await staff(db, req, ["admin", "claims"]);
    return rows(
      db,
      "SELECT id,seq,title,tier,instructions,lpad(winner::text,greatest(8,length(winner::text)),'0') AS number,revealed,redeemed,stock - CASE WHEN redeemed IS NULL THEN 0 ELSE 1 END AS available FROM award_register WHERE revealed IS NOT NULL AND ($1='' OR title ILIKE '%'||$1||'%' OR id=$1 OR winner::text=ltrim($1,'0')) ORDER BY seq",
      [String(req.query.q || "").slice(0, 100)],
    );
  });
  app.post("/api/v1/admin/claims/lookup", async (req: any) => {
    const u = await staff(db, req, ["admin", "claims"]);
    const record = await one(
      db,
      "SELECT s.id,s.title,s.tier,s.instructions,s.redeemed,lpad(e.id::text,greatest(8,length(e.id::text)),'0') AS number,o.profile->>'realName' AS \"realName\",o.profile->>'className' AS \"className\" FROM award_register s JOIN entries e ON e.id=s.winner JOIN orders o ON o.id=e.order_id WHERE s.claim_key=$1 AND s.revealed IS NOT NULL",
      [string(req.body?.credential)],
    );
    if (!record) fail(404, "凭证无效");
    await audit(db, u.id, "claim.checked", { slot: record.id });
    return record;
  });
  app.post("/api/v1/admin/packages", async (req: any) => {
    const u = await staff(db, req),
      b = req.body;
    return db.transaction(async (tx) => {
      const e = await one(tx, "SELECT phase FROM event FOR UPDATE");
      if (!["DRAFT", "OPEN"].includes(e.phase)) fail(409, "销售配置已锁定");
      const startsAt =
          b.startsAt == null
            ? null
            : integer(b.startsAt, 1, Number.MAX_SAFE_INTEGER),
        endsAt =
          b.endsAt == null
            ? null
            : integer(b.endsAt, 1, Number.MAX_SAFE_INTEGER);
      if (startsAt && endsAt && endsAt <= startsAt)
        fail(400, "结束时间须晚于开始时间");
      const v = [
        string(b.id, 40),
        string(b.name, 80),
        integer(b.fen, 1, 10000000),
        integer(b.entries, 1, 10000),
        b.active === true,
        startsAt,
        endsAt,
      ];
      const previous = await one(tx, "SELECT * FROM packages WHERE id=$1", [
        v[0],
      ]);
      await tx.query(
        "INSERT INTO packages(id,name,fen,entries,active,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO UPDATE SET name=$2,fen=$3,entries=$4,active=$5,starts_at=$6,ends_at=$7",
        v,
      );
      await audit(tx, u.id, "package.saved", {
        values: v,
        before: previous || null,
      });
      return { ok: true };
    });
  });
  app.post("/api/v1/admin/grand-prize", async (req: any) => {
    const actor = await staff(db, req, ["admin"]);
    const stage = integer(req.body?.stage, 1, 4);
    const zh = stage === 1 ? string(req.body?.categoryZh, 100) : null;
    const en = stage === 1 ? string(req.body?.categoryEn, 140) : null;
    return db.transaction(async tx => {
      const event = await one(tx, "SELECT prize_stage,prize_category_zh,prize_category_en FROM event WHERE id=1 FOR UPDATE");
      if (await one(tx, "SELECT 1 FROM prize_sales_launch WHERE id=1")) fail(409, "当前大奖阶段随购票进度自动更新。");
      if (stage === event.prize_stage && (stage !== 1 || (zh === event.prize_category_zh && en === event.prize_category_en)))
        return { stage };
      if (stage !== event.prize_stage + 1) fail(409, "大奖阶段已更新，请刷新后重试。");
      if (!ticketSalesOpen(await readProgramme(tx, env, sandbox))) fail(409, "请先开放购票，再公布大奖阶段。");
      await tx.query("UPDATE event SET prize_stage=$1,prize_category_zh=coalesce($2,prize_category_zh),prize_category_en=coalesce($3,prize_category_en) WHERE id=1", [stage, zh, en]);
      await audit(tx, actor.id, "grand_prize.advanced", { stage, ...(zh ? { categoryZh: zh, categoryEn: en } : {}) });
      return { stage };
    });
  });
  app.post("/api/v1/admin/slots", async (req: any) => {
    const u = await staff(db, req),
      b = req.body;
    return db.transaction(async (tx) => {
      const e = await one(tx, "SELECT phase,policy FROM event FOR UPDATE");
      if (e.phase !== "DRAFT" && !(["OPEN","CLOSED"].includes(e.phase) && e.policy?.length === 0)) fail(409, "奖项顺序已公示");
      if (
        !["TOP", "FIRST", "SECOND", "THIRD", "SPECIAL"].includes(b.tier) ||
        !["LIVE", "POST_EVENT"].includes(b.mode) ||
        (b.tier !== "SPECIAL" && b.mode !== "LIVE")
      )
        fail(400, "奖项类别无效");
      await tx.query(
        "INSERT INTO slots(id,seq,title,tier,mode,instructions) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET seq=$2,title=$3,tier=$4,mode=$5,instructions=$6",
        [
          string(b.id, 40),
          integer(b.seq, 1, 10000),
          string(b.title, 120),
          b.tier,
          b.mode,
          String(b.instructions || "").slice(0, 500),
        ],
      );
      if (b.photo && !/^\/media\/[a-f0-9]{64}\.webp$/.test(b.photo))
        fail(400, "奖品图片无效");
      await tx.query(
        "UPDATE slots SET photo=$1,value_fen=$2,sponsor=$3,stock=coalesce($5,stock) WHERE id=$4",
        [
          b.photo || null,
          b.valueFen ? integer(b.valueFen, 1, 100000000) : null,
          b.sponsor ? string(b.sponsor, 100) : null,
          b.id,
          b.stock == null ? null : integer(b.stock, 0, 100000),
        ],
      );
      await audit(tx, u.id, "slot.saved", { id: b.id });
      return { ok: true };
    });
  });
  app.post("/api/v1/admin/event/:action", async (req: any) => {
    const u = await staff(db, req),
      action = req.params.action,
      b = req.body || {};
    let beacon = b.beacon;
    if (
      ![
        "open",
        "close",
        "freeze",
        "draw",
        "publish",
        "interlude",
        "reveal",
        "end-call",
      ].includes(action)
    )
      fail(404, "未知操作");
    if (action === "freeze") {
      if (Date.now() - Number(u.authenticated) > 300000)
        fail(403,"请重新登录以审批");
      return freezePool(db,u.id,b.round);
    }
    if (action === "draw" && !beacon) {
      const e = await one(db, "SELECT phase,draw FROM event");
      if (e.phase !== "FROZEN") fail(409, "当前无法分配奖项");
      for (const relay of ["https://api.drand.sh", "https://api2.drand.sh"]) {
        try {
          const r = await fetch(relay + "/" + chain + "/public/" + e.draw.round, {
            signal: AbortSignal.timeout(4000),
          });
          if (r.ok) {
            const candidate = await r.json();
            if (verifyBeacon(candidate, e.draw.round)) {
              beacon = candidate;
              break;
            }
          }
        } catch {
          // A second relay can supply the same signed round.
        }
      }
      if (!beacon) fail(503, "尚未取得已承诺轮次的有效签名，请稍后重试");
    }
    const recipients=new Set<string>();
    const result=await db.transaction(async (tx) => {
      const e = await one(tx, "SELECT * FROM event FOR UPDATE");
      async function approvePublication(fingerprint: string) {
        if (Date.now() - Number(u.authenticated) > 300000)
          fail(403, "请重新登录以审批");
        const prior = await one(tx, "SELECT * FROM approvals WHERE action=$1", [
          action,
        ]);
        if (
          prior?.fingerprint === fingerprint &&
          Number(prior.expires) > Date.now()
        ) {
          if (prior.actor === u.id) fail(409, "需要另一名管理员审批");
          await tx.query("DELETE FROM approvals WHERE action=$1", [action]);
          return true;
        }
        const expires = Number(u.authenticated) + 300000;
        await tx.query(
          "INSERT INTO approvals(action,actor,fingerprint,expires,round) VALUES($1,$2,$3,$4,$5) ON CONFLICT(action) DO UPDATE SET actor=$2,fingerprint=$3,expires=$4,round=$5",
          [action, u.id, fingerprint, expires, null],
        );
        await audit(tx, u.id, "approval.requested", { action, fingerprint });
        return false;
      }
      if (action === "open") {
        if (e.phase !== "DRAFT") fail(409, "无法开始销售");
        const slots = await rows(
          tx,
          "SELECT id,title,tier,mode,seq FROM slots ORDER BY seq",
        );
        // An empty opening catalogue is finalized at the freeze vote.
        const cutoff = integer(
          b.cutoff,
          Date.now() + 1000,
          Number.MAX_SAFE_INTEGER,
        );
        await tx.query(
          "UPDATE event SET phase='OPEN',cutoff=$1,policy=$2,starts=$3",
          [
            cutoff,
            JSON.stringify(slots),
            b.starts ? integer(b.starts, 1, Number.MAX_SAFE_INTEGER) : null,
          ],
        );
      }
      if (action === "close") {
        if (e.phase !== "OPEN") fail(409, "当前未售票");
        await tx.query("UPDATE event SET phase='CLOSED'");
      }
      if (action === "draw") {
        if (e.reveal_authority === "venue" && isProgramme(e.policy)) fail(409,"请在现场导播台操作");
        const scheduled=await rows(tx,"SELECT id,title,tier,mode,seq FROM slots ORDER BY seq");
        if (scheduled.length!==e.policy?.length || scheduled.some((slot,i)=>
          Object.keys(slot).some(key=>slot[key]!==e.policy[i][key]))) fail(409,"奖项与冻结记录不符");
        await assignFrozen(tx, e, beacon);
        await notifyLiveWinners(tx, origin, isProgramme(e.policy)?"special":"all",recipients);
      }
      async function publishSlot(slot: any, callUntil: number | null) {
        await tx.query(
          "UPDATE slots SET revealed=$1,call_until=$2 WHERE id=$3",
          [Date.now(), callUntil, slot.id],
        );
        if (slot.mode === "LIVE") return;
        const buyer = await one(
          tx,
          "SELECT o.profile,o.user_id FROM entries t JOIN orders o ON t.order_id=o.id WHERE t.id=$1",
          [slot.winner],
        );
        await templateMail(
          tx,
          "win:" + slot.id,
          buyer.profile.email,
          buyer.user_id,
          "winner",
          {
            prize: slot.title,
            number: numberOf(slot.winner),
            link: origin + "/claims",
          },
        );
      }
      if (
        ["reveal", "interlude", "end-call"].includes(action) &&
        e.reveal_authority === "venue"
      )
        fail(409, "请在现场导播台操作");
      if (action === "interlude") {
        const next = await one(tx,"SELECT id FROM slots WHERE revealed IS NULL ORDER BY seq LIMIT 1");
        if (e.phase !== "DRAWN" || !isProgramme(e.policy) || next?.id!==awardSlots[breakAfter].id ||
            await hasInterlude(tx,e.draw.digest)) fail(409,"请刷新后确认下一个奖项");
        await audit(tx,u.id,"event.interlude",{digest:e.draw.digest});
        return {ok:true};
      }
      if (action === "reveal") {
        if (e.phase !== "DRAWN") fail(409, "奖项未就绪");
        const slot = await one(
          tx,
          "SELECT * FROM slots WHERE mode='LIVE' AND revealed IS NULL ORDER BY seq LIMIT 1",
        );
        if (!slot || slot.id !== b.slot) fail(409, "请刷新后确认下一个奖项");
        if (isProgramme(e.policy) && slot.seq===breakAfter+1 && !await hasInterlude(tx,e.draw.digest))
          fail(409,"请先显示大奖过场");
        if (isProgramme(e.policy) && slot.seq===breakAfter+1)
          await notifyLiveWinners(tx, origin, "grand",recipients);
        await publishSlot(
          slot,
          b.callSeconds
            ? Date.now() + 1000 * integer(b.callSeconds, 1, 600)
            : null,
        );
      }
      if (action === "end-call") {
        await tx.query("UPDATE slots SET call_until=NULL WHERE id=$1", [
          string(b.slot),
        ]);
      }
      if (action === "publish") {
        if (
          e.phase !== "DRAWN" ||
          (await one(
            tx,
            "SELECT id FROM slots WHERE mode='LIVE' AND revealed IS NULL LIMIT 1",
          ))
        )
          fail(409, "请先完成现场揭晓");
        if (!(await approvePublication(e.draw.digest))) return { pending: true };
        for (const s of await rows(
          tx,
          "SELECT * FROM slots WHERE revealed IS NULL",
        ))
          await publishSlot(s, null);
        await tx.query("UPDATE event SET phase='PUBLISHED'");
        await audit(tx, u.id, "lottery.deferred_published", {
          digest: e.draw.digest,
        });
      }
      await audit(tx, u.id, "event." + action, { slot: b.slot });
      return { ok: true };
    });
    wakeWinners(db,recipients);
    return result;
  });
  app.get("/api/v1/admin/claims/adjustments", async (req: any) => {
    await staff(db, req, ["admin", "claims"]);
    return rows(
      db,
      "SELECT * FROM claim_adjustments ORDER BY created DESC LIMIT 200",
    );
  });
  app.post("/api/v1/admin/claims/adjustments", async (req: any) => {
    const u = await staff(db, req, ["admin", "claims"]),
      b = req.body || {},
      slot = string(b.slot, 40),
      kind = string(b.kind, 20),
      reason = string(b.reason, 300),
      id = string(b.requestId, 36);
    if (
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
        id,
      ) ||
      !["inventory", "exception"].includes(kind)
    )
      fail(400, "调整内容无效");
    const delta = kind === "inventory" ? integer(b.delta, -10000, 10000) : 0;
    if (kind === "inventory" && delta === 0) fail(400, "库存调整量不可为零");
    return db.transaction(async (tx) => {
      const item = await one(
        tx,
        "SELECT id,revealed,redeemed FROM slots WHERE id=$1 FOR UPDATE",
        [slot],
      );
      if (!item || !item.revealed) fail(404, "未找到已揭晓奖项");
      const previous = await one(
        tx,
        "SELECT * FROM claim_adjustments WHERE id=$1",
        [id],
      );
      if (previous) {
        if (
          previous.requested_by !== u.id ||
          previous.slot !== slot ||
          previous.kind !== kind ||
          previous.reason !== reason ||
          previous.delta !== delta
        )
          fail(409, "请求编号冲突");
        return { id, status: previous.status };
      }
      if (kind === "exception" && item.redeemed) fail(409, "奖品已领取");
      await tx.query(
        "INSERT INTO claim_adjustments(id,slot,kind,reason,delta,status,requested_by,created) VALUES($1,$2,$3,$4,$5,'PENDING',$6,$7)",
        [id, slot, kind, reason, delta, u.id, Date.now()],
      );
      await audit(tx, u.id, "claim.adjustment_requested", {
        id,
        slot,
        kind,
        delta,
      });
      return { id, status: "PENDING" };
    });
  });
  app.post("/api/v1/admin/claims/adjustments/:id/approve", async (req: any) => {
    const u = await staff(db, req);
    if (Date.now() - Number(u.authenticated) > 300000)
      fail(403, "请重新登录审批");
    return db.transaction(async (tx) => {
      const adjustment = await one(
        tx,
        "SELECT * FROM claim_adjustments WHERE id::text=$1 FOR UPDATE",
        [req.params.id],
      );
      if (!adjustment) fail(404, "未找到申请");
      if (adjustment.requested_by === u.id) fail(403, "需要另一位管理员审批");
      if (adjustment.status === "APPROVED") return { ok: true };
      const now = Date.now();
      if (adjustment.kind === "inventory") {
        const item = await one(
          tx,
          "UPDATE slots SET stock=stock+$1 WHERE id=$2 AND stock+$1>=CASE WHEN redeemed IS NULL THEN 0 ELSE 1 END RETURNING id",
          [adjustment.delta, adjustment.slot],
        );
        if (!item) fail(409, "库存不足");
      } else {
        const item = await one(
          tx,
          "UPDATE slots SET redeemed=$1 WHERE id=$2 AND revealed IS NOT NULL AND redeemed IS NULL AND stock>0 RETURNING id",
          [now, adjustment.slot],
        );
        if (!item) fail(409, "无法领取或库存不足");
        await audit(tx, u.id, "claim.redeemed", {
          slot: adjustment.slot,
          exception: adjustment.id,
        });
      }
      await tx.query(
        "UPDATE claim_adjustments SET status='APPROVED',approved=$1,approved_by=$2 WHERE id=$3",
        [now, u.id, adjustment.id],
      );
      await audit(tx, u.id, "claim.adjustment_approved", {
        id: adjustment.id,
        slot: adjustment.slot,
        kind: adjustment.kind,
        delta: adjustment.delta,
      });
      return { ok: true };
    });
  });
  app.post("/api/v1/admin/claims/redeem", async (req: any) => {
    const u = await staff(db, req, ["admin", "claims"]);
    const result = await db.transaction(async (tx) => {
      const table=String(req.body?.credential).startsWith("small-")?"small_awards":"slots";
      const slot = await one(
        tx,
        "UPDATE "+table+" SET redeemed=$1 WHERE claim_key=$2 AND revealed IS NOT NULL AND redeemed IS NULL AND stock>0 RETURNING id,title",
        [Date.now(), string(req.body?.credential)],
      );
      if (!slot) {
        const previous = await one(
          tx,
          "SELECT id FROM award_register WHERE claim_key=$1 AND revealed IS NOT NULL AND redeemed IS NOT NULL",
          [string(req.body?.credential)],
        );
        await audit(tx, u.id, "claim.rejected", { slot: previous?.id || null });
        return null;
      }
      await audit(tx, u.id, "claim.redeemed", { slot: slot.id });
      return slot;
    });
    if (!result) fail(409, "凭证无效或已领取");
    return result;
  });
}

import {wakeWinners} from "./winner-events.ts";
import {isProgramme,breakAfter} from "../../packages/awards/lineup.ts";
import { assignFrozen } from "./draw.ts";
import { hasInterlude, notifyLiveWinners } from "./draw-show.ts";
import { one, rows, fail, audit, type Store } from "./db.ts";
import { hash, staff } from "./auth.ts";
import { ownerTag, sealPack } from "../../packages/live-protocol/show-pack.ts";
import { readFile } from "node:fs/promises";
import { timingSafeEqual, createHash } from "node:crypto";
import { chain } from "../../packages/lottery-verifier/index.ts";
import { numberOf } from "./commerce.ts";
export function bridge(app: any, db: Store, env: any, signingKey: string) {
  function edge(req: any) {
    if (
      !env.BRIDGE_TOKEN ||
      !timingSafeEqual(
        Buffer.from(hash(req.headers.authorization || "")),
        Buffer.from(hash("Bearer " + env.BRIDGE_TOKEN)),
      )
    )
      fail(403, "同步权限不足");
  }
  async function pack(actor: string) {
    return db.transaction(async (tx) => {
      const e = await one(tx, "SELECT * FROM event FOR UPDATE");
      if (
        await one(
          tx,
          "SELECT id FROM audit WHERE action='pack.retired' AND detail->>'commitment'=$1 LIMIT 1",
          [e.draw?.digest || ""],
        )
      )
        fail(410, "演出包已按保留政策清除");
      if (!e.draw || !env.SHOW_PACK_KEY) fail(409, "演出包尚未就绪");
      if (
        !["FROZEN", "DRAWN"].includes(e.phase) &&
        !(e.phase === "PUBLISHED" && e.reveal_authority === "venue")
      )
        fail(409, "奖项当前无法打包");
      if (
        e.reveal_authority === "central" &&
        (await one(
          tx,
          "SELECT id FROM slots WHERE revealed IS NOT NULL LIMIT 1",
        ))
      )
        fail(409, "请继续使用已启用的中央揭晓台");
      // A background bridge poll must not take the named projector away
      // from the host. Explicit offline handoff still works before reveal #1.
      if (actor === "venue-bridge" && e.reveal_authority === "central" && isProgramme(e.policy))
        fail(409, "请先在现场制作中交接揭晓权");
      await tx.query("UPDATE event SET reveal_authority='venue'");
      const media = (
        await rows(
          tx,
          "SELECT a.metadata FROM assets a WHERE a.digest IN(SELECT substring(photo from 8 for 64) FROM slots WHERE photo IS NOT NULL AND mode='LIVE')",
        )
      ).map((row) => row.metadata);
      const build = await readFile("dist/verify-offline.html").catch(
        () => null,
      );
      if (!build) fail(503, "尚未安装离线验证器");
      const verifierSha256 = createHash("sha256").update(build).digest("hex");
      const base = {
        verifierSha256,
        event: "nyp-2027",
        starts: e.starts,
        commitment: e.draw.digest,
        media,
      };
      async function sealed(payload: object) {
        const result = sealPack(payload, env.SHOW_PACK_KEY, signingKey);
        await audit(tx, actor, "pack.exported", {
          digest: result.digest,
          commitment: e.draw.digest,
          stage: e.phase,
        });
        return result;
      }
      if (e.phase === "FROZEN") {
        const owners = new Map(
          (await rows(tx, `SELECT t.id,t.user_id,o.profile->>'realName' AS name,o.profile->>'className' AS room
            FROM entries t JOIN orders o ON t.order_id=o.id AND t.user_id=o.user_id WHERE t.eligible`)).map(
            (row) => [numberOf(row.id), row],
          ),
        );
        const ownerTags = e.draw.entries.map((entry: string) => {
          const subject = owners.get(entry)?.user_id;
          if (typeof subject !== "string" || !subject)
            fail(409, "演出包与开奖记录不匹配");
          return ownerTag(env.SHOW_PACK_KEY, e.draw.digest, entry, subject);
        });
        const slots = await rows(
          tx,
          "SELECT id,seq,title,tier,instructions,photo,sponsor FROM slots WHERE mode='LIVE' ORDER BY seq",
        );
        return sealed({
          ...base,
          slots,
          ownerTags,
          // Keep stage labels inside the sealed venue package. The browser
          // receives only the current announced winner through a staff route.
          ...(isProgramme(e.policy) && {stageLabels:e.draw.entries.map((n:string)=>{
            const {name,room}=owners.get(n);
            if (!name || !room) fail(409,"演出包与开奖记录不匹配");
            return {name,room};
          })}),
          frozen: { ...e.draw, chain, slots: e.policy },
        });
      }
      const slots = await rows(
        tx,
        `SELECT s.id,s.seq,s.title,s.tier,s.instructions,s.photo,s.sponsor,
          lpad(s.winner::text,greatest(8,length(s.winner::text)),'0') AS number,e.user_id AS recipient,
          jsonb_build_object('name',o.profile->>'realName','room',o.profile->>'className') AS "stageLabel"
          FROM slots s JOIN entries e ON e.id=s.winner JOIN orders o ON o.id=e.order_id WHERE s.mode='LIVE' ORDER BY seq`,
      );
      return sealed({
        ...base,
        slots,
        proof: {
          ...e.draw,
          chain,
          slots: e.policy,
          winners: await rows(
            tx,
            "SELECT id,lpad(winner::text,greatest(8,length(winner::text)),'0') AS number FROM slots ORDER BY seq",
          ),
        },
      });
    });
  }
  app.get("/api/v1/internal/show-pack", async (req: any) => {
    edge(req);
    return pack("venue-bridge");
  });
  app.get("/api/v1/admin/show-pack", async (req: any) => {
    const u = await staff(db, req);
    if (Date.now() - Number(u.authenticated) > 300000)
      fail(403, "请重新验证身份");
    return pack(u.id);
  });
  app.post("/api/v1/internal/journal", async (req: any) => {
    edge(req);
    const events = req.body?.events;
    if (!Array.isArray(events) || !events.length || events.length > 200)
      fail(400, "同步批次无效");
    const recipients=new Set<string>();
    const origin=env.PUBLIC_ORIGIN || "http://localhost:3000";
    const result=await db.transaction(async (tx) => {
      const e = await one(tx, "SELECT * FROM event FOR UPDATE");
      let cursor = Number(
        (await one(tx, "SELECT coalesce(max(seq),0) AS seq FROM venue_journal"))
          .seq,
      );
      let previousSequence: number | undefined;
      for (const row of events) {
        if (previousSequence !== undefined && row?.seq !== previousSequence + 1)
          fail(409, "同步批次序号不连续");
        previousSequence = row?.seq;
        if (
          !Number.isSafeInteger(row?.seq) ||
          row.seq <= 0 ||
          !Number.isSafeInteger(row.at) ||
          row.at <= 0 ||
          [row.id, row.type, row.actor].some(
            (value) =>
              typeof value !== "string" || !value || value.length > 200,
          )
        )
          fail(400, "事件序号无效");
        let detail;
        try {
          detail =
            typeof row.detail === "string"
              ? JSON.parse(row.detail)
              : row.detail;
        } catch {
          fail(400, "事件内容无效");
        }
        if (!detail || typeof detail !== "object" || Array.isArray(detail))
          fail(400, "事件内容无效");
        if (row.seq <= cursor) {
          const matching = await one(
            tx,
            "SELECT id FROM venue_journal WHERE seq=$1 AND id=$2 AND at=$3 AND actor=$4 AND type=$5 AND detail=$6::jsonb",
            [
              row.seq,
              row.id,
              row.at,
              row.actor,
              row.type,
              JSON.stringify(detail),
            ],
          );
          if (!matching) fail(409, "现场日志冲突");
          continue;
        }
        if (
          row.seq > cursor &&
          (await one(tx, "SELECT seq FROM venue_journal WHERE id=$1", [row.id]))
        )
          fail(409, "现场日志编号冲突");
        if (row.seq !== cursor + 1) fail(409, "现场日志缺少前序事件");
        if (row.type === "lottery.beacon_verified") {
          if (
            e.reveal_authority !== "venue" ||
            e.draw?.digest !== detail.commitment
          )
            fail(409, "演出包与开奖记录不匹配");
          const beacon = detail.beacon;
          if (e.phase === "FROZEN") {
            await assignFrozen(tx, e, beacon);
            await notifyLiveWinners(tx, origin, isProgramme(e.policy)?"special":"all",recipients);
            e.phase = "DRAWN";
            e.draw.beacon = beacon;
          } else if (
            !e.draw?.beacon ||
            ["round", "signature", "randomness"].some(
              (k) => e.draw.beacon[k] !== beacon?.[k],
            )
          )
            fail(409, "信标验证失败或奖项已分配");
        }
        if (row.type === "lottery.grand_title") {
          if (e.reveal_authority !== "venue" || e.phase !== "DRAWN" ||
              e.draw?.digest !== detail.commitment || !isProgramme(e.policy) ||
              Number((await one(tx,"SELECT count(*) AS n FROM slots WHERE revealed IS NOT NULL")).n)!==breakAfter)
            fail(409,"演出包与开奖记录不匹配");
          await audit(tx,row.actor,"event.interlude",{digest:e.draw.digest});
        }
        if (row.type === "lottery.winner_revealed") {
          if (
            e.reveal_authority !== "venue" ||
            e.draw?.digest !== detail.commitment
          )
            fail(409, "演出包与开奖记录不匹配");
          const s = await one(
            tx,
            "SELECT * FROM slots WHERE id=$1 AND mode='LIVE'",
            [detail.slot],
          );
          if (!s || !s.winner) fail(409, "奖项无效");
          if (!s.revealed) {
            if(isProgramme(e.policy)){
              const next=await one(tx,"SELECT id FROM slots WHERE revealed IS NULL ORDER BY seq LIMIT 1");
              if(next?.id!==s.id)fail(409,"请按顺序揭晓奖项");
              if(s.seq===breakAfter+1){
                if(!await hasInterlude(tx,e.draw.digest))fail(409,"请先显示大奖过场");
                await notifyLiveWinners(tx,origin,"grand",recipients);
              }
            }
            await tx.query(
              "UPDATE slots SET revealed=$1,call_until=$2 WHERE id=$3",
              [row.at, detail.callUntil, s.id],
            );
          }
        }
        if (row.type === "lottery.stage_call_closed")
          await tx.query("UPDATE slots SET call_until=NULL WHERE id=$1", [
            detail.slot,
          ]);
        await tx.query("INSERT INTO venue_journal VALUES($1,$2,$3,$4,$5,$6)", [
          row.seq,
          row.id,
          row.at,
          row.actor,
          row.type,
          JSON.stringify(detail),
        ]);
        cursor = row.seq;
      }
      return { cursor: events.at(-1).seq };
    });
    wakeWinners(db,recipients);
    return result;
  });
}

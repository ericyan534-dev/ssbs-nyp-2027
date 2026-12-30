import { cookie, hash, session, staff } from "./auth.ts";
import { audit, fail, integer, one, rows, string, type Store } from "./db.ts";
import { issueEntries } from "./commerce.ts";

const grant = "o.package_id='admin-grant' AND o.provider='complimentary' AND o.status='ENTRIES_ISSUED'";
const recipientColumns = "id,profile->>'realName' AS name,profile->>'className' AS room";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function ticketGrants(app: any, db: Store, origin: string) {
  app.get("/api/v1/admin/grant-recipients", async (req: any) => {
    await staff(db,req);
    const query=string(req.query.q,100);
    return rows(db,`SELECT ${recipientColumns},
        regexp_replace(profile->>'email','^(.).*(@.*)$','\\1…\\2') AS hint
      FROM people WHERE realm='student' AND role<>'revoked'
      AND coalesce(profile->>'email','')<>'' AND coalesce(profile->>'realName','')<>''
      AND (strpos(lower(profile->>'realName'),lower($1))>0 OR strpos(lower(profile->>'className'),lower($1))>0)
      ORDER BY lower(profile->>'realName'),profile->>'className',id LIMIT 25`,[query]);
  });

  app.get("/api/v1/admin/ticket-grants", async (req: any) => {
    await staff(db,req);
    return rows(db,`SELECT o.id,o.entries AS count,o.profile->>'realName' AS name,o.profile->>'className' AS room,
      o.created FROM orders o WHERE ${grant} ORDER BY o.created DESC,o.id DESC LIMIT 10`);
  });

  app.post("/api/v1/admin/ticket-grants", async (req: any) => {
    const actor=await staff(db,req);
    const recipient=string(req.body?.recipient,36), count=integer(req.body?.count,1,500);
    const key=string(req.headers["idempotency-key"],36);
    if (!uuid.test(key) || !uuid.test(recipient)) fail(400,"请检查输入内容");
    const requestKey="admin-grant:"+hash(actor.id+":"+key);
    // A given confirmation identifies one order even if retried with a different recipient.
    const id=requestKey.slice(-32);
    return db.transaction(async tx=>{
      const event=await one(tx,"SELECT phase FROM event WHERE id=1 FOR SHARE");
      await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))",[requestKey]);
      let order=await one(tx,"SELECT * FROM orders WHERE id=$1",[id]);
      if (order) {
        if (order.user_id!==recipient || order.entries!==count || order.request_key!==requestKey || order.status!=="ENTRIES_ISSUED")
          fail(409,"订单请求不同，请重新确认");
      } else {
        if (!["DRAFT","OPEN","CLOSED"].includes(event.phase)) fail(409,"抽奖名单已锁定，无法发放赠票。");
        const person=await one(tx,"SELECT profile FROM people WHERE id=$1 AND realm='student' AND role<>'revoked' FOR SHARE",[recipient]);
        if (!person?.profile.email || !person.profile.realName || !person.profile.className) fail(422,"请先保存购票资料");
        order=await one(tx,`INSERT INTO orders(id,user_id,request_key,package_id,package_name,quantity,fen,entries,profile,provider,status,created)
          VALUES($1,$2,$3,'admin-grant','赠票 / Complimentary tickets',1,0,$4,$5,'complimentary','AWAITING_PAYMENT',$6) RETURNING *`,
          [id,recipient,requestKey,count,JSON.stringify(person.profile),Date.now()]);
        await issueEntries(tx,order,origin,actor.id);
        await audit(tx,actor.id,"tickets.admin_grant",{id,entries:count});
        await tx.query("SELECT pg_notify('nyp_receipt_ready','')");
      }
      return one(tx,"SELECT $1::text AS id,min(id) AS first,max(id) AS last,count(*)::int AS count FROM entries WHERE order_id=$1",[id]);
    });
  });

  app.get("/api/v1/me/ticket-grants", async (req: any) => {
    if (!cookie(req,"nyp_student")) return [];
    const user=await session(db,req);
    const latest=req.query.latest==="1";
    // Disabled numbers can split an order into several eligible ranges.
    return rows(db,`SELECT o.id,sum(r.n)::int AS count,json_agg(json_build_array(r.lo,r.hi) ORDER BY r.lo) AS ranges
      FROM orders o JOIN LATERAL (
        SELECT min(id) AS lo,max(id) AS hi,count(*) AS n FROM (
          SELECT id,id-row_number() OVER (ORDER BY id) AS run FROM entries WHERE order_id=o.id AND eligible
        ) numbered GROUP BY run
      ) r ON true
      WHERE ${grant} AND o.user_id=$1 AND ($2 OR o.grant_seen_at IS NULL)
      GROUP BY o.id ORDER BY o.created DESC,o.id DESC LIMIT $3`,[user.id,latest,latest?1:50]);
  });

  app.post("/api/v1/me/ticket-grants/seen", async (req: any) => {
    const user=await session(db,req), ids=req.body?.ids;
    if (!Array.isArray(ids) || !ids.length || ids.length>50 || !ids.every(id=>typeof id==="string" && /^[0-9a-f]{32}$/.test(id)))
      fail(400,"请检查输入内容");
    await db.query(`UPDATE orders o SET grant_seen_at=$1 WHERE ${grant} AND o.user_id=$2 AND o.id=ANY($3::text[]) AND o.grant_seen_at IS NULL`,[Date.now(),user.id,ids]);
    return {ok:true};
  });
}

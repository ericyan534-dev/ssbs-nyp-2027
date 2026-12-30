import { audit, fail, one, type Query, type Store } from "./db.ts";
import { hash } from "./auth.ts";

export const setupUnavailable = "此浏览器的首次设置未获授权或已过期";
export const browserWindow = 12 * 60 * 60_000;

export async function inviteFirstKey(db:Store, username:string, invitationDigest:string) {
  if(!/^[0-9a-f]{64}$/.test(invitationDigest)) throw Error("Invalid invitation digest");
  await db.transaction(async tx => {
    const user=await one(tx,"SELECT id,password_hash FROM people WHERE username=$1 AND realm='staff' AND role='admin' FOR UPDATE",[username]);
    if(!user || await one(tx,"SELECT id FROM staff_passkeys WHERE owner=$1 LIMIT 1",[user.id]))
      throw Error("First-key setup requires an administrator with no registered passkeys");
    await tx.query(`INSERT INTO staff_first_key_setups(owner,proof,phase,password_binding,expires)
      VALUES($1,$2,'invited',$3,$4) ON CONFLICT(owner) DO UPDATE SET proof=EXCLUDED.proof,
      phase=EXCLUDED.phase,password_binding=EXCLUDED.password_binding,expires=EXCLUDED.expires`,
      [user.id,invitationDigest,hash(user.password_hash),Date.now()+5*60_000]);
    await audit(tx,user.id,"staff.first_key_authorized");
  });
}
export async function claimFirstKey(db:Store, invitation:string, browserSecret:string) {
  if(typeof invitation!=="string" || !/^[a-f0-9]{64}$/.test(invitation))fail(403,setupUnavailable);
  return db.transaction(async tx=>{
    const user=await one(tx,`UPDATE staff_first_key_setups s SET phase='claimed',proof=$2,expires=$3
      FROM people p WHERE p.id=s.owner AND p.realm='staff' AND p.role='admin' AND s.phase='invited'
      AND s.proof=$1 AND s.expires>$4 AND NOT EXISTS(SELECT 1 FROM staff_passkeys WHERE owner=p.id)
      RETURNING p.id,p.username,p.password_hash,s.password_binding`,
      [hash(invitation),hash(browserSecret),Date.now()+browserWindow,Date.now()]);
    if(!user || hash(user.password_hash)!==user.password_binding)fail(403,setupUnavailable);
    return {username:user.username};
  });
}
export async function firstKeyOwner(db:Query, browserDigest:string) {
  const user=await one(db,`SELECT p.id,p.username,p.password_hash,s.password_binding FROM staff_first_key_setups s
    JOIN people p ON p.id=s.owner WHERE s.proof=$1 AND s.phase='claimed' AND s.expires>$2
    AND p.realm='staff' AND p.role='admin' AND NOT EXISTS(SELECT 1 FROM staff_passkeys WHERE owner=p.id)`,
    [browserDigest,Date.now()]);
  return user && hash(user.password_hash)===user.password_binding ? user : null;
}

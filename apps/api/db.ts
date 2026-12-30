import { readFile, mkdir, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

export type Query = {
  query: (sql: string, args?: any[]) => Promise<{ rows: any[] }>;
};
export type Store = Query & {
  transaction: <T>(run: (tx: Query) => Promise<T>) => Promise<T>;
  close: () => Promise<void>;
};
async function migrateDevelopment(db:Store){
 const root=new URL("../../infrastructure/production/prisma/migrations/",import.meta.url);
 const files=(await readdir(root,{withFileTypes:true})).filter(d=>d.isDirectory()).map(d=>d.name).sort();
 await db.transaction(async tx=>{
  await tx.query("CREATE TABLE IF NOT EXISTS nyp_local_migrations(name text PRIMARY KEY)");
  await tx.query("LOCK TABLE nyp_local_migrations IN EXCLUSIVE MODE");
  const applied=new Set((await tx.query("SELECT name FROM nyp_local_migrations")).rows.map(r=>r.name));
  for(const dir of files){
   if(applied.has(dir))continue;
   const sql=await readFile(new URL(dir+"/migration.sql",root),"utf8");
   if("exec" in tx && typeof tx.exec==="function")await tx.exec(sql);else await tx.query(sql);
   await tx.query("INSERT INTO nyp_local_migrations VALUES($1)",[dir]);
  }
 });
}
export async function database(url?:string,directory?:string):Promise<Store>{
  if (!url) {
    if (process.env.NODE_ENV === "production")
      throw Error("DATABASE_URL required");
    if (directory) await mkdir(directory, { recursive: true, mode: 0o700 });
    const db = new PGlite(directory);
    await migrateDevelopment(db);
    return db;
  }
  const pool = new pg.Pool({ connectionString: url });
  const db:Store = {
    query: pool.query.bind(pool),
    close: () => pool.end(),
    async transaction(run) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const value = await run(client);
        await client.query("COMMIT");
        return value;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  };
  if(process.env.NODE_ENV!=="production")await migrateDevelopment(db);
  return db;
}
export async function one(db: Query, sql: string, args: any[] = []) {
  return (await db.query(sql, args)).rows[0];
}
export const rows = async (db: Query, sql: string, args: any[] = []) =>
  (await db.query(sql, args)).rows;
export function fail(statusCode: number, message: string): never {
  throw Object.assign(new Error(message), { statusCode });
}
export function string(value: unknown, max = 128) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    fail(400, "请检查输入内容");
  return value.trim();
}
export function integer(value: unknown, min: number, max: number) {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  )
    fail(400, "数值超出范围");
  return value;
}
export const audit = (
  db: Query,
  actor: string,
  action: string,
  data: object = {},
) =>
  db.query("INSERT INTO audit(at,actor,action,detail) VALUES($1,$2,$3,$4)", [
    Date.now(),
    actor,
    action,
    JSON.stringify(data),
  ]);
export const mail = (
  db: Query,
  key: string,
  to: string,
  subject: string,
  body: string,
  metadata: { owner?: string; kind?: string; digest?: string; html?: string } = {},
) =>
  db.query(
    `INSERT INTO outbox(job_key,recipient,subject,body,due,owner_id,template_kind,credential_digest,stopped_at,stop_reason,html_body)
     SELECT $1,$2,$3,CASE WHEN blocked AND $7::text IN ('verify','reset') THEN '' ELSE $4 END,
       $5,$6,$7,CASE WHEN blocked THEN NULL ELSE $8 END,
       CASE WHEN blocked THEN $5::bigint ELSE NULL END,CASE WHEN blocked THEN 'suppressed' ELSE NULL END,$9
     FROM (SELECT EXISTS(SELECT 1 FROM mail_suppressions WHERE address=lower($2)) AS blocked) recipient_status
     ON CONFLICT(job_key) DO NOTHING RETURNING id`,
    [key, to, subject, body, Date.now(), metadata.owner || null, metadata.kind || null, metadata.digest || null, metadata.html || null],
  );

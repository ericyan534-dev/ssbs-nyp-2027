// Pipe into the deployed API container's node. Pipe stdout directly into the
// private loopback server's stdin. No contact details or excluded IDs leave it.
import pg from "pg";
const db = new pg.Client({connectionString:process.env.DATABASE_URL, options:"-c default_transaction_read_only=on"});
await db.connect();
try {
  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const {rows:[summary]} = await db.query(`SELECT transaction_timestamp() AS at,
    (SELECT count(*)::int FROM entries WHERE eligible) AS total,
    (SELECT count(*)::int FROM entries WHERE NOT eligible) AS excluded,
    phase, (SELECT count(*)::int FROM slots WHERE winner IS NOT NULL) AS assigned FROM event`);
  const {rows} = await db.query(`SELECT e.id, dense_rank() OVER (ORDER BY e.user_id)::text AS buyer, o.profile->>'realName' AS name, o.profile->>'className' AS room
    FROM entries e JOIN orders o ON e.order_id=o.id WHERE e.eligible ORDER BY e.id`);
  await db.query("ROLLBACK");
  if (rows.length !== summary.total || !rows.length || rows.some(r=>!r.name?.trim() || !r.room?.trim()))
    throw Error("Missing ticket or identity in the eligible pool");
  if (process.stdout.isTTY) throw Error("Pipe directly into the local stage");
  process.stdout.write(JSON.stringify({...summary,rows}));
} finally {await db.end()}

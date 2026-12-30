import { database } from "../apps/api/db.ts";
import { recordOperations } from "../apps/api/operations-alerts.ts";

const db = await database(process.env.DATABASE_URL);
try {
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  await recordOperations(db, JSON.parse(input), process.env.OPERATIONS_ALERT_EMAILS || "");
} finally {
  await db.close();
}

import { database } from "../apps/api/db.ts";
import { creditUnlinkedPayment } from "../apps/api/jinshuju.ts";

const [serial, transaction, order] = process.argv.slice(2);
const { DATABASE_URL, JINSHUJU_TOKEN_FILE, PUBLIC_ORIGIN } = process.env;
if (!DATABASE_URL || !JINSHUJU_TOKEN_FILE || !PUBLIC_ORIGIN || !serial || !transaction || !order)
  throw Error("Supply the merchant entry serial, exact WeChat transaction and verified SSBS order in the configured API environment");
const db = await database(DATABASE_URL);
try {
  const status = await creditUnlinkedPayment(db,JINSHUJU_TOKEN_FILE,PUBLIC_ORIGIN,Number(serial),transaction,order);
  console.log(status);
  if (status !== "ENTRIES_ISSUED") process.exitCode=1;
} finally {
  await db.close();
}

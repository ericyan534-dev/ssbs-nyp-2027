// Operator command. Only the digest goes to the VPS. The one-use invitation stays on the enrollment Mac.
import {database} from "../apps/api/db.ts";
import {inviteFirstKey} from "../apps/api/first-passkey.ts";
const [username,digest]=process.argv.slice(2);
if(!process.env.DATABASE_URL || !username || !digest)throw Error("Expected administrator username and SHA-256 invitation digest");
const db=await database(process.env.DATABASE_URL);
try{await inviteFirstKey(db,username,digest)}finally{await db.close()}

import { readFile } from "node:fs/promises";
import { verifyProof } from "../packages/lottery-verifier/index.ts";
if (!process.argv[2])
  throw Error("Supply the path to the downloaded draw proof JSON.");
const proof = JSON.parse(await readFile(process.argv[2], "utf8"));
const frozen = process.argv[3]
  ? JSON.parse(await readFile(process.argv[3], "utf8"))
  : undefined;
if (!verifyProof(proof, frozen))
  throw Error("The published proof did not verify.");
console.log(
  "Verified " +
    proof.winners.length +
    " prize slots and " +
    proof.total +
    " eligible entries.",
);

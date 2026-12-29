// Offline drill with both writers fenced. Keep the combined manifest outside
// the images, and pin its digest through the independent recovery registry.
import {receiptSnapshot,verifyReceipts} from "./receipt-recovery.mjs";
import {createHash} from "node:crypto";

const digest=value=>createHash("sha256").update(JSON.stringify(["joint-fixture-v1",value])).digest("hex");
export async function saveCombined(writer,ledger,snapshot,read,revision,at,policies,journal){
  if(!Array.isArray(policies))throw Error("Missing policy history");
  if(!Array.isArray(journal))throw Error("Missing independent journal");
  const receipts=receiptSnapshot(ledger,policies,journal);
  const checkpoint=await writer.record(snapshot,read,revision,at,digest(receipts),()=>verifyReceipts(ledger,receipts,policies,journal));
  verifyReceipts(ledger,receipts,policies,journal);
  return {checkpoint,receipts};
}
export async function checkCombined(reader,saved,ledger,snapshot,read,constraints,policies,journal){
  if(!Array.isArray(policies))throw Error("Missing policy history");
  if(!Array.isArray(journal))throw Error("Missing independent journal");
  if(saved?.checkpoint?.binding!==digest(saved?.receipts))throw Error("Unbound recovery set");
  const checkpoint=structuredClone(saved.checkpoint);
  const expected=structuredClone(saved.receipts);
  const count=verifyReceipts(ledger,expected,policies,journal);
  const attachments=await reader.verify(structuredClone(checkpoint),snapshot,read,constraints);
  if(digest(saved.checkpoint)!==digest(checkpoint)||digest(saved.receipts)!==digest(expected))throw Error("Receipt manifest changed");
  verifyReceipts(ledger,expected,policies,journal);
  return {receipts:count,attachments};
}

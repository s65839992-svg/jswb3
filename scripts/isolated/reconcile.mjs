// Independent fixture journal versus custody proofs and attested receipts.
// Keys must come from the test harness, never from the submitted rows.
import {verify} from "node:crypto";

export function reconcile(journal,proofs,receipts,custody,attestor){
  const deny=()=>{throw Error("Fixture reconciliation failed")};
  if(custody.type!=="public"||attestor.type!=="public"||custody.equals(attestor)||
     journal.length!==proofs.length||journal.length!==receipts.length)deny();
  const expected=new Map(),pending=new Set(),sequences=new Set();
  let total=0;
  for(const {id,amount} of journal){
    if(typeof id!=="string"||!/^fixture-[0-9]{1,6}$/.test(id)||expected.has(id)||
       !Number.isSafeInteger(amount)||amount<1||amount>3000000)deny();
    expected.set(id,amount);
    total+=amount;
  }
  for(const {sequence,id,amount,proof} of proofs){
    if(!Number.isSafeInteger(sequence)||sequence<1||sequences.has(sequence)||
       expected.get(id)!==amount||typeof proof!=="string")deny();
    const record=JSON.stringify(["jswb3-isolated-hold-v1",sequence,id,amount]);
    if(!verify(null,Buffer.from(record),custody,Buffer.from(proof,"base64")))deny();
    sequences.add(sequence);
    expected.delete(id);
    pending.add(JSON.stringify(["jswb3-isolated-receipt-v1",sequence,id,amount]));
  }
  for(const {receipt,signature} of receipts){
    if(!pending.delete(receipt)||typeof signature!=="string"||
       !verify(null,Buffer.from(receipt),attestor,Buffer.from(signature,"base64")))deny();
  }
  if(expected.size||pending.size)deny();
  return {count:journal.length,total};
}

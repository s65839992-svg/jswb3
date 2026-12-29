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
       expected.get(id)!==amount||typeof proof!=="string"||proof.length!==88||
       Buffer.from(proof,"base64").toString("base64")!==proof)deny();
    const record=JSON.stringify(["jswb3-isolated-hold-v1",sequence,id,amount]);
    if(!verify(null,Buffer.from(record),custody,Buffer.from(proof,"base64")))deny();
    sequences.add(sequence);
    expected.delete(id);
    pending.add(JSON.stringify(["jswb3-isolated-receipt-v1",sequence,id,amount]));
  }
  for(const {receipt,signature} of receipts){
    if(!pending.delete(receipt)||typeof signature!=="string"||signature.length!==88||
       Buffer.from(signature,"base64").toString("base64")!==signature||
       !verify(null,Buffer.from(receipt),attestor,Buffer.from(signature,"base64")))deny();
  }
  if(expected.size||pending.size)deny();
  return {count:journal.length,total};
}

// This verifies synthetic attestations only. It has no transaction encoder or RPC.
// Rebuild the policy from trusted enrollment data after restart or revocation.
export function quorum(custody,pins,revoked=[]){
  const fail=()=>{throw Error("Invalid fixture quorum");};
  if(!Array.isArray(pins)||!Array.isArray(revoked)||revoked.length>1||
    (revoked.length===1&&![0,1,2].includes(revoked[0])))fail();
  const keys=[custody,...pins];
  if(pins.length!==3||keys.some((k,i)=>k?.type!=="public"||k.asymmetricKeyType!=="ed25519"||
    keys.slice(0,i).some(other=>other.equals(k))))fail();
  const active=pins.filter((_,i)=>!revoked.includes(i));
  if(active.length<2)fail();
  return (journal,proof,receipts)=>{
    if(!Array.isArray(receipts)||receipts.length<2||receipts.length>active.length)fail();
    const used=new Set();
    for(const item of receipts){
      if(typeof item?.receipt!=="string"||item.receipt.length>160||
        typeof item.signature!=="string"||item.signature.length!==88||
        Buffer.from(item.signature,"base64").toString("base64")!==item.signature)fail();
      const key=active.find(k=>verify(null,Buffer.from(item.receipt),k,Buffer.from(item.signature,"base64")));
      if(!key||used.has(key))fail();
      reconcile([journal],[proof],[item],custody,key);
      used.add(key);
    }
    return {approvals:used.size,amount:journal.amount};
  };
}

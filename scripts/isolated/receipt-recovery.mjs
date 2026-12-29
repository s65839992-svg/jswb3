// Use on a quiesced fixture ledger only. Pin independently of the restore image.
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {checkLedgerSchema,policyDigest} from "./receipt-ledger.mjs";
import {quorum} from "./reconcile.mjs";
export function receiptSnapshot(file,policies,expectedJournal){
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    db.exec("BEGIN");
    checkLedgerSchema(db);
    if(db.prepare("PRAGMA quick_check").get().quick_check!=="ok")throw Error("Invalid journal");
    const keys=db.prepare("SELECT revision,fingerprint,floor FROM enrollment ORDER BY revision").all();
    if(!keys.length||keys.some((k,i)=>!Number.isSafeInteger(k.revision)||k.revision<1||!Number.isSafeInteger(k.floor)||k.floor<0||
      (i===0?k.floor!==0:k.floor<keys[i-1].floor)||
      !/^[a-f0-9]{64}$/.test(k.fingerprint)||(i&&k.revision!==keys[i-1].revision+1)))throw Error("Invalid enrollment");
    const checks=new Map();
    if(policies!==undefined){
      if(!Array.isArray(policies)||policies.length!==keys.length)throw Error("Missing policy history");
      keys.forEach(({revision,fingerprint,floor},i)=>{
        const p=policies[i];
        if(p?.revision!==revision||policyDigest(p)!==fingerprint||
           (!i&&(p.previousFingerprint!==undefined||p.retiredThrough!==undefined))||(i&&(p.retiredThrough!==floor||p.previousFingerprint!==keys[i-1].fingerprint)))
          throw Error("Invalid policy history");
        checks.set(revision,quorum(p.custody,p.pins,p.revoked));
      });
    }
    const outstanding=new Map();
    if(expectedJournal!==undefined){
      if(!Array.isArray(expectedJournal)||!policies)throw Error("Missing independent verification");
      for(const {id,amount,sequence,revision} of expectedJournal){
        if(outstanding.has(id))throw Error("Duplicate journal entry");
        outstanding.set(id,{amount,sequence,revision});
      }
    }
    const hash=createHash("sha256").update(JSON.stringify(["fixture-receipts-v3",keys]));
    let count=0,total=0;
    for(const item of db.prepare("SELECT id,sequence,amount,revision,approvals,evidence FROM consumed ORDER BY sequence").iterate()){
      if(!/^fixture-[0-9]{1,6}$/.test(item.id)||!Number.isSafeInteger(item.sequence)||item.sequence<1||
        !Number.isSafeInteger(item.amount)||item.amount<1||item.amount>3000000||![2,3].includes(item.approvals)||
        !keys.some((k,i)=>k.revision===item.revision&&item.sequence>k.floor&&item.sequence<=(keys[i+1]?.floor??Number.MAX_SAFE_INTEGER)))throw Error("Invalid consumption");
      if(policies){
        const {id,amount,sequence,revision,approvals}=item;
        if(expectedJournal!==undefined){
          const expected=outstanding.get(id);
          if(expected?.amount!==amount||expected.sequence!==sequence||expected.revision!==revision)throw Error("Independent journal mismatch");
          outstanding.delete(id);
        }
        const [proof,receipts]=JSON.parse(item.evidence);
        if(!Array.isArray(receipts)||item.evidence!==JSON.stringify([proof,
          receipts.map(({receipt,signature})=>({receipt,signature}))]))throw Error("Invalid evidence encoding");
        const result=checks.get(revision)({id,amount},{id,amount,sequence,proof},receipts);
        if(result.approvals!==approvals)throw Error("Approval count mismatch");
      }
      count++;total+=item.amount;
      if(!Number.isSafeInteger(total))throw Error("Invalid total");
      hash.update(JSON.stringify(item));
    }
    if(outstanding.size)throw Error("Missing receipt");
    return {revision:keys.at(-1).revision,count,total,digest:hash.digest("hex")};
  }finally{db.close();}
}
export function verifyReceipts(file,expected,policies,journal){
  const actual=receiptSnapshot(file,policies,journal);
  if(!expected||Object.keys(actual).some(k=>actual[k]!==expected[k]))throw Error("Receipt restore mismatch");
  return actual.count;
}

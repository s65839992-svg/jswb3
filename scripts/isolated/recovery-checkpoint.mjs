// Offline fixture exports only. Retain the checkpoint separately from the
// restored data. No database, object storage or key material is accessed.
import {createHash} from "node:crypto";
import {verifyFunds,verifyPayoutAudit,verifyDepositSources,verifySettlements} from "./funds-check.mjs";
import {evidenceIndex} from "./joint-backup.mjs";
import {verifyJointRestore} from "./attachment-plan.mjs";

const tables={
  staging_credits:["user_id","amount","reference","created"],
  chain_events:["network","tx","event_index","block_height","block_time","token","address","amount",
    "order_id","status","decimals","final_micros"],
  scan_progress:["network","token","address","height","covered_at"],
  deposit_actions:["id","network","tx","event_index","token","destination","height","micros","kind","beneficiary","applicant",
    "state","approver","handler","refund_tx","posted"],
  orders:["id","state","payable_amount","buyer","seller"],
  settlements:["order_id","beneficiary","credit","revenue","reason"],
  withdrawals:["id","applicant","submission","amount","fee","status","network","tx"],
  withdrawal_events:["id","withdrawal","status","actor","tx"],
  funds:["id","available","reserved","withdrawn","fees"],
  disputes:["id","order_id","upload_batch"]
};

function fingerprint(snapshot){
  const hash=createHash("sha256");
  for(const [name,fields] of Object.entries(tables)){
    const rows=snapshot[name];
    if(!Array.isArray(rows))throw Error("Missing snapshot table");
    const composite=name==="chain_events"||name==="scan_progress";
    const keyed=new Map();
    for(const row of rows){
      const values=fields.map(field=>row[field]);
      const text=value=>typeof value==="string"&&value.length>0;
      const validKey=composite ? text(values[0])&&text(values[1])&&
        (name==="chain_events"?Number.isSafeInteger(values[2])&&values[2]>=0:text(values[2]))
        : Number.isSafeInteger(values[0])&&values[0]>0;
      const key=JSON.stringify(values.slice(0,composite?3:1));
      if(!validKey||keyed.has(key)||
        values.some(value=>value!==null&&typeof value!=="string"&&!Number.isSafeInteger(value)))
        throw Error("Incomplete or duplicate snapshot row");
      keyed.set(key,values);
    }
    hash.update(JSON.stringify([name,fields,rows.length]));
    for(const key of [...keyed.keys()].sort()){
      const values=keyed.get(key);
      hash.update(JSON.stringify(values));
    }
  }
  verifySettlements(snapshot);
  verifyDepositSources(snapshot);
  verifyFunds(snapshot);
  verifyPayoutAudit(snapshot);
  return hash.digest("hex");
}

export function checkpoint(snapshot){
  const {index,pin}=evidenceIndex(snapshot.evidence);
  return {version:6,ledger:fingerprint(snapshot),attachments:index.manifest,indexPin:pin};
}

export async function verifyCheckpoint(saved,snapshot,read){
  if(saved.version!==6||saved.ledger!==fingerprint(snapshot))throw Error("Ledger checkpoint mismatch");
  if(saved.indexPin!==evidenceIndex(snapshot.evidence).pin)throw Error("Evidence checkpoint mismatch");
  const pinned=structuredClone(saved);
  const count=await verifyJointRestore(pinned.attachments,snapshot.evidence,snapshot.orders,snapshot.disputes,read);
  if(JSON.stringify(pinned)!==JSON.stringify(saved)||pinned.ledger!==fingerprint(snapshot)||pinned.indexPin!==evidenceIndex(snapshot.evidence).pin)
    throw Error("Snapshot changed during checkpoint verification");
  return count;
}

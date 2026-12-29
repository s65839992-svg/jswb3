// Offline only. Never print rows, identifiers, paths or SQL errors.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

export function verifySnapshot(file) {
  const db=new DatabaseSync(file,{readOnly:true});
  try {
    db.exec("PRAGMA query_only=ON; BEGIN");
    if(db.prepare("PRAGMA integrity_check").get().integrity_check!=="ok") throw Error("integrity");
    if(db.prepare("PRAGMA foreign_key_check").get()) throw Error("foreign_keys");
    const read=name=>db.prepare(readFileSync(new URL(name,import.meta.url),"utf8")).get();
    const ledger=read("staging-reconciliation.sql");
    const payouts=read("staging-payout-audit.sql");
    const failures=[];
    for(const key of ["deposit_conflicts","credit_errors","credit_count_errors","settlement_errors",
      "correction_errors","payout_overlap","payout_errors","negative_balances"]){
      if(ledger[key]!==0) failures.push(key);
    }
    for(const key of ["separation_errors","missing_paid_audit","duplicate_paid","orphan_paid","recovery_overlap","deposit_overlap"]){
      if(payouts[key]!==0) failures.push(key);
    }
    return {failures,legacyPrecision:ledger.legacy_credits,legacyClaims:payouts.legacy_self_claims,
      pendingCorrections:ledger.awaiting_approval,refundChecks:ledger.refunds_checking};
  } finally { db.close(); }
}

if(import.meta.main){
  try{
    const report=verifySnapshot(process.argv[2]);
    console.log(JSON.stringify(report));
    if(Object.values(report).some(v=>Array.isArray(v)?v.length:v)) process.exitCode=1;
  }catch{
    console.error("Snapshot unavailable, incompatible or damaged");
    process.exitCode=2;
  }
}

// Synthetic receipt consumption only. No wallet, transaction or automatic retry.
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {existsSync} from "node:fs";
import {quorum} from "./reconcile.mjs";
export const ledgerSchema=`CREATE TABLE enrollment(revision INTEGER PRIMARY KEY,fingerprint TEXT NOT NULL,floor INTEGER NOT NULL CHECK(floor>=0));
        CREATE TABLE consumed(id TEXT PRIMARY KEY,sequence INTEGER UNIQUE,amount INTEGER,revision INTEGER,approvals INTEGER,evidence TEXT NOT NULL);`;
export function checkLedgerSchema(db){
  const expected=ledgerSchema.split(";").map(sql=>sql.trim()).filter(Boolean).sort();
  const actual=db.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' ORDER BY sql").all();
  if(actual.length!==expected.length||actual.some(({sql},i)=>sql!==expected[i]))throw Error("Invalid journal schema");
}
export function policyDigest({custody,pins,revoked=[]}){
  return createHash("sha256").update(JSON.stringify([
    [custody,...pins].map(k=>k.export({format:"jwk"})),revoked])).digest("hex");
}
export function receiptLedger(file,policy,mode="open"){
  if(!["initialize","open","rotate"].includes(mode))throw Error("Invalid mode");
  if(!file||file===":memory:"||(mode!=="initialize"&&!existsSync(file)))throw Error("Missing journal");
  const {custody,pins,revoked=[],revision}=policy;
  const check=quorum(custody,pins,revoked);
  if(!Number.isSafeInteger(revision)||revision<1)throw Error("Invalid revision");
  if(mode==="initialize"&&(policy.previousFingerprint!==undefined||policy.retiredThrough!==undefined))throw Error("Invalid initial lineage");
  const fingerprint=policyDigest(policy);
  const db=new DatabaseSync(file,{timeout:2000});
  try{
    if(mode==="initialize"){
      db.exec(ledgerSchema);
      db.prepare("INSERT INTO enrollment VALUES(?,?,0)").run(revision,fingerprint);
    }
    checkLedgerSchema(db);
    const active=db.prepare("SELECT revision,fingerprint,floor FROM enrollment ORDER BY revision DESC LIMIT 1").get();
    if(!active||revision!==active.revision+Number(mode==="rotate"))throw Error("Stale revision");
    if(mode==="rotate"){
      // Fence the outgoing enrollment at its independently verified last issued sequence.
      if(policy.previousFingerprint!==active.fingerprint)throw Error("Previous policy mismatch");
      const floor=policy.retiredThrough;
      if(!Number.isSafeInteger(floor)||floor<0)throw Error("Missing rotation boundary");
      const saved=db.prepare(`INSERT INTO enrollment SELECT ?1,?2,?3
        WHERE ?1=(SELECT max(revision)+1 FROM enrollment)
        AND ?4=(SELECT fingerprint FROM enrollment WHERE revision=?1-1)
        AND ?3>=(SELECT max(floor) FROM enrollment)
        AND ?3>=coalesce((SELECT max(sequence) FROM consumed),0) RETURNING revision`)
        .get({1:revision,2:fingerprint,3:floor,4:policy.previousFingerprint});
      if(!saved)throw Error("Stale rotation boundary");
    }
    else if(active.fingerprint!==fingerprint)throw Error("Policy mismatch");
    const floor=policy.retiredThrough??0;
    if(mode!=="rotate"){
      const previous=db.prepare("SELECT fingerprint FROM enrollment WHERE revision=?").get(revision-1);
      if(active.floor!==floor||previous?.fingerprint!==policy.previousFingerprint)
        throw Error("Policy lineage mismatch");
    }
    const predecessor=policy.previousFingerprint??null;
    const consume=db.prepare(`INSERT INTO consumed
      SELECT ?1,?2,?3,?4,?5,?7 WHERE ?4=(SELECT max(revision) FROM enrollment)
      AND ?2>(SELECT floor FROM enrollment WHERE revision=?4 AND fingerprint=?6 AND floor=?8)
      AND (SELECT fingerprint FROM enrollment WHERE revision=?4-1) IS ?9
      ON CONFLICT DO NOTHING RETURNING id`);
    return {close:()=>db.close(),consume(journal,proof,receipts){
      const {amount,approvals}=check(journal,proof,receipts);
      const evidence=JSON.stringify([proof.proof,receipts.map(({receipt,signature})=>({receipt,signature}))]);
      if(!consume.get({1:journal.id,2:proof.sequence,3:amount,4:revision,5:approvals,6:fingerprint,7:evidence,8:floor,9:predecessor}))throw Error("Replayed or stale receipt");
      return {amount,approvals};
    }};
  }catch(error){db.close();throw error;}
}

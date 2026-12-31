// Offline, synthetic SQLite snapshots only. Never replace a working database.
import {DatabaseSync,backup} from "node:sqlite";
import {createHash} from "node:crypto";
import {readFileSync,mkdtempSync,rmSync,existsSync} from "node:fs";
import {join} from "node:path";

export function snapshotHash(file){
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}
function verifyAttachments(db){
  if(db.prepare(`SELECT 1 FROM evidence e LEFT JOIN s2_seals s USING(batch,slot)
    LEFT JOIN disputes d ON d.upload_batch=e.batch JOIN orders o ON o.id=e.order_id
    WHERE s.hash IS NULL OR s.order_id<>e.order_id OR s.buyer<>o.buyer OR e.case_id IS NOT d.id
      OR d.order_id<>e.order_id OR s.cycle<>d.cycle LIMIT 1`).get()||
    db.prepare(`SELECT 1 FROM disputes d WHERE upload_batch IS NOT NULL AND NOT EXISTS
      (SELECT 1 FROM evidence WHERE case_id=d.id) LIMIT 1`).get())throw Error("attachment_reference");
  const parts=db.prepare("SELECT part,data FROM evidence WHERE batch=? AND slot=? ORDER BY part");
  for(const seal of db.prepare("SELECT * FROM s2_seals").iterate()){
    const hash=createHash("sha256");
    let bytes=0,index=0;
    for(const part of parts.iterate(seal.batch,seal.slot)){
      const chunk=Buffer.from(part.data,"base64");
      if(index++!==part.part||chunk.length!==Math.min(524288,seal.bytes-bytes)||
        chunk.toString("base64")!==part.data)throw Error("attachment_chunk");
      hash.update(chunk);
      bytes+=chunk.length;
    }
    if(bytes!==seal.bytes||hash.digest("hex")!==seal.hash)throw Error("attachment_digest");
  }
}
function validate(db){
  db.exec("PRAGMA query_only=ON");
  if(db.prepare("SELECT value FROM app_metadata WHERE key='environment'").get()?.value!=="s2-isolated")
    throw Error("isolated_only");
  if(db.prepare("PRAGMA integrity_check").get().integrity_check!=="ok"||db.prepare("PRAGMA foreign_key_check").get())
    throw Error("invalid_snapshot");
  if(db.prepare("SELECT 1 FROM s2_balances WHERE mismatch=1 LIMIT 1").get())throw Error("ledger_gap");
  verifyAttachments(db);
  if(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='s2_proofs'").get()){
    for(const proof of db.prepare("SELECT payload,digest FROM s2_proofs").iterate())
      if(createHash("sha256").update(proof.payload).digest("base64url")!==proof.digest)throw Error("proof_digest");
    if(db.prepare(`SELECT 1 FROM s2_proofs p JOIN s2_signoffs s ON s.adjustment=p.adjustment
      WHERE s.verdict='approve' AND NOT EXISTS(SELECT 1 FROM s2_proof_check c WHERE c.adjustment=p.adjustment)`).get())
      throw Error("proof_reference");
  }
  return db.prepare("SELECT count(*) n FROM s2_entries").get().n;
}
export async function restoreDrill(file,expected,directory){
  if(snapshotHash(file)!==expected||["-wal","-journal"].some(s=>existsSync(file+s)))throw Error("snapshot_changed");
  const source=new DatabaseSync(file,{readOnly:true});
  let folder;
  try{
    const count=validate(source);
    folder=mkdtempSync(join(directory,"verified-"));
    const output=join(folder,"restored.db");
    await backup(source,output);
    const copy=new DatabaseSync(output,{readOnly:true});
    try{
      if(validate(copy)!==count||snapshotHash(file)!==expected)throw Error("snapshot_changed");
    }finally{copy.close();}
    return output;
  }catch(error){
    if(folder)rmSync(folder,{recursive:true,force:true});
    throw error;
  }finally{source.close();}
}

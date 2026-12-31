// Compares code-defined schemas in memory. Does not open any user database.
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {baseline} from "./production-baseline.mjs";
const hash=s=>createHash("sha256").update(s).digest("hex");
export function auditSchema(){
  const db=new DatabaseSync(":memory:");
  try{
    db.exec(baseline().statements.join("\n"));
    db.exec(readFileSync("production/s1-review.sql","utf8"));
    const schema=()=>db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' ORDER BY type,name").all();
    const original=schema(),sql=readFileSync("candidate/s2/guards.sql","utf8");
    const segments=sql.split(/(?=^-- Round \d+\b)/m);
    const steps=segments.map(part=>({round:Number(part.match(/^-- Round (\d+)/)?.[1]??4),sha256:hash(part)}));
    db.exec("BEGIN");
    assert.throws(()=>db.exec(sql),/CHECK constraint failed/);
    db.exec("ROLLBACK");
    assert.deepEqual(schema(),original);
    db.exec("BEGIN; UPDATE app_metadata SET value='s2-isolated' WHERE key='environment'");
    const previous=new Set(original.map(r=>r.name));
    for(const [i,part] of segments.entries()){
      db.exec(part);
      steps[i].objects=schema().length-original.length;
    }
    const installed=schema(),added=installed.filter(r=>!previous.has(r.name));
    assert.deepEqual(installed.filter(r=>previous.has(r.name)),original);
    assert.ok(added.every(r=>r.name.startsWith("s2_")));
    const inventory={};
    for(const r of added){
      (inventory[r.type]??=[]).push(r.name);
      if(r.type==="view"){
        assert.match(r.name,/^s2_\w+$/);
        db.prepare("SELECT * FROM "+r.name+" LIMIT 0").all();
      }
    }
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
    db.exec("ROLLBACK");
    assert.deepEqual(schema(),original);
    return {productionWrites:false,releaseApproved:false,base:hash(JSON.stringify(original)),overlay:hash(sql),
      steps,inventory,legacyTargets:[...new Set(added.filter(r=>previous.has(r.tbl_name)).map(r=>r.tbl_name))].sort()};
  }finally{db.close();}
}
if(import.meta.main)console.log(JSON.stringify(auditSchema(),null,2));

// Pure local compilation. Never reads a remote database or credentials.
import {rehearse} from "./production-rehearsal.mjs";
import {DatabaseSync} from "node:sqlite";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";

export function baseline(){
  const statements=[];
  rehearse((db,digest)=>{
    const objects=db.prepare("SELECT name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 1 WHEN 'index' THEN 2 WHEN 'view' THEN 3 ELSE 4 END,rowid").all();
    for(const {sql} of objects){
      assert.match(sql,/^CREATE (UNIQUE )?(TABLE|INDEX|VIEW|TRIGGER) /i);
      statements.push(sql+";");
    }
    statements.push("CREATE TRIGGER production_s0_lock BEFORE INSERT ON launch_history WHEN NEW.revision<>0 OR NEW.stage<>'S0' OR EXISTS(SELECT 1 FROM launch_history) BEGIN SELECT RAISE(ABORT,'production_locked'); END;");
    for(const table of ["app_metadata","admin_roles","system_parameters","launch_review_start"]){
      const cols=db.prepare("PRAGMA table_info("+table+")").all().map(c=>c.name);
      const values=db.prepare("SELECT "+cols.map(c=>"quote("+c+")").join(",")+" FROM "+table+" ORDER BY 1").all();
      statements.push("INSERT INTO "+table+" VALUES "+values.map(r=>"("+Object.values(r).join(",")+")").join(",")+";");
    }
    statements.push("INSERT INTO sqlite_sequence(name,seq) VALUES('users',144);");
    statements.push("INSERT INTO launch_history(revision,reason,stage,members,trc,stopped) VALUES(0,'Production S0','S0','[]',0,'[]');");
    statements.push("INSERT INTO app_metadata VALUES ('environment','production'),('baseline_sha256','"+digest+"');");
  });
  const sql=statements.join("\n");
  const local=new DatabaseSync(":memory:");
  try{
    local.exec(sql);
    assert.equal(local.prepare("SELECT stage FROM launch_current").get().stage,"S0");
    for(const stage of ["sandbox","S1","S2"])
      assert.throws(()=>local.prepare("INSERT INTO launch_history(revision,stage,reason,members,trc,stopped) VALUES(1,?,'test','[]',0,'[]')").run(stage),/production_locked/);
    assert.throws(()=>local.exec("INSERT INTO users(registration_method,created_at) VALUES('email',unixepoch())"),/launch_paused/);
    assert.throws(()=>local.exec(sql),/already exists/);
    assert.deepEqual(local.prepare("PRAGMA foreign_key_check").all(),[]);
    assert.equal(local.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
    for(const {name} of local.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT IN ('sqlite_sequence','launch_history','launch_review_start','app_metadata','admin_roles','system_parameters')").all())
      assert.equal(local.prepare("SELECT count(*) n FROM "+name).get().n,0);
  }finally{local.close();}
  return {statements,sha256:createHash("sha256").update(sql).digest("hex")};
}
if(import.meta.main){
  const {statements,sha256}=baseline();
  console.log(sha256,statements.length,Buffer.byteLength(statements.join("\n")));
}

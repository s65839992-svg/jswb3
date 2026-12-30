import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync,backup} from "node:sqlite";
import {mkdtempSync,rmSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {baseline} from "../scripts/production-baseline.mjs";

// No remote database, credentials, or exported records. Use the isolated S0 seed.
test("restore a verified S0 snapshot into a fresh local database and retain all locks",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"jswb3-s0-restore-"));
  const file=join(dir,"backup.sqlite");
  const digest=()=>createHash("sha256").update(readFileSync(file)).digest("hex");
  const source=new DatabaseSync(":memory:");
  let copy,restored;
  try{
    source.exec(baseline().statements.join("\n"));
    const snapshot=db=>db.prepare("SELECT type,name,sql FROM sqlite_schema ORDER BY type,name").all()
      .map(obj=>[obj,obj.type==="table"?db.prepare('SELECT * FROM "' + obj.name.replaceAll('"','""') + '"').all():null]);
    const expected=snapshot(source);
    await backup(source,file);
    const hash=digest();
    source.exec("DROP TRIGGER production_s0_lock");
    assert.notDeepEqual(snapshot(source),expected);
    assert.equal(digest(),hash);
    copy=new DatabaseSync(file,{readOnly:true});
    const target=join(dir,"restored.sqlite");
    await backup(copy,target);
    restored=new DatabaseSync(target);
    assert.deepEqual(snapshot(restored),expected);
    assert.equal(restored.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
    assert.deepEqual(restored.prepare("PRAGMA foreign_key_check").all(),[]);
    assert.equal(restored.prepare("SELECT stage FROM launch_current").get().stage,"S0");
    for(const stage of ["sandbox","S1","S2"])
      assert.throws(()=>restored.prepare("INSERT INTO launch_history(revision,stage,reason,members,trc,stopped) VALUES(1,?,'test','[]',0,'[]')").run(stage),/production_locked/);
    assert.throws(()=>restored.exec("INSERT INTO users(registration_method,created_at) VALUES('email',unixepoch())"),/launch_paused/);
    assert.deepEqual(snapshot(restored),expected);
  }finally{
    restored?.close();copy?.close();source.close();
    rmSync(dir,{recursive:true,force:true});
  }
});

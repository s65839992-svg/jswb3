import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import {auditSchema} from "../scripts/s2-schema-audit.mjs";

test("round 23 offline migration inventory preserves baseline and compiles every view",()=>{
  const a=auditSchema();
  assert.deepEqual(a,auditSchema());
  assert.equal(a.releaseApproved,false);
  assert.equal(a.productionWrites,false);
  assert.equal(a.steps.at(-1).objects,Object.values(a.inventory).flat().length);
  assert.equal(a.steps.at(-1).round,23);
  assert.ok(a.inventory.view.includes("s2_proof_status"));
});

test("round 23 large case and receipt history uses indexed lookups without changing results",t=>{
  const db=new DatabaseSync(":memory:");
  try{
    for(const f of readdirSync("migrations").filter(x=>x.endsWith(".sql")).sort())db.exec(readFileSync("migrations/"+f,"utf8"));
    db.exec("INSERT INTO app_metadata VALUES('environment','s2-isolated')");
    const [prior,delta]=readFileSync("candidate/s2/guards.sql","utf8").split("-- Round 23");
    db.exec(prior);
    db.exec(`INSERT INTO admins(username,password_hash,totp_ciphertext,last_totp_step,role_id) VALUES('owner','mock','mock',1,1);
      INSERT INTO s2_alerts(code,active,created) VALUES('fixture',1,unixepoch());
      WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<20000)
      INSERT INTO s2_findings(snapshot,observed,maker,reference,note) SELECT 'fixture-'||(i%1000),i,1,'CASE-'||i,'sim' FROM seq;
      INSERT INTO s2_attempt_log(alert,attempt,outcome,created) SELECT 1,id,'retry',created FROM s2_findings;`);
    const sql="SELECT max(id) latest FROM s2_findings WHERE snapshot=?";
    const measure=()=>{
      const q=db.prepare(sql),start=performance.now();
      const ids=Array.from({length:100},(_,i)=>q.get("fixture-"+i).latest);
      return {ids,ms:Math.round((performance.now()-start)*100)/100};
    };
    const before=measure();
    // A legacy index with the same name must stop the upgrade without partial installation.
    db.exec("CREATE INDEX s2_attempt_history ON s2_attempt_log(attempt); BEGIN");
    assert.throws(()=>db.exec(delta),/s2_attempt_history already exists/);
    db.exec("ROLLBACK");
    assert.equal(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name IN ('s2_install23','s2_findings_snapshot')").get().n,0);
    assert.equal(db.prepare("SELECT count(*) n FROM s2_attempt_log").get().n,20000);
    assert.deepEqual(measure().ids,before.ids);
    db.exec("DROP INDEX s2_attempt_history");
    db.exec(delta);
    const after=measure();
    assert.deepEqual(after.ids,before.ids);
    assert.match(db.prepare("EXPLAIN QUERY PLAN "+sql).all("fixture-1").map(x=>x.detail).join(),/s2_findings_snapshot/);
    assert.match(db.prepare("EXPLAIN QUERY PLAN SELECT id FROM s2_attempt_log WHERE alert=1 ORDER BY id DESC LIMIT 20").all().map(x=>x.detail).join(),/s2_attempt_history/);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
    t.diagnostic("20k findings, 100 local lookups ms "+before.ms+" -> "+after.ms);
  }finally{db.close();}
});

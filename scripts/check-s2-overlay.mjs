import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {baseline} from "./production-baseline.mjs";

export function checkOverlay(){
  const db=new DatabaseSync(":memory:");
  const sql=readFileSync("candidate/s2/guards.sql","utf8");
  try{
    const {statements,sha256}=baseline();
    db.exec(statements.join("\n"));
    // Model the S1 guard transition exclusively on the empty in-memory copy.
    db.exec(readFileSync("production/s1-review.sql","utf8"));
    // Replay the original approval window with a fixed clock in this connection only.
    db.function("unixepoch",()=>Date.parse("2026-12-30T04:00:00Z")/1000);
    db.exec(`INSERT INTO admins(username,password_hash,totp_ciphertext,last_totp_step,role_id)
      VALUES('maker','mock','mock',1,1),('reviewer','mock','mock',1,2);
      UPDATE admin_roles SET permissions='["launch.review"]' WHERE id=2;
      INSERT INTO launch_requests(base,applicant,action,reason,stage,members,trc,stopped)
        SELECT revision,1,'configure','fixture','S1','[]',0,'[]' FROM launch_current;
      INSERT INTO launch_decisions(request_id,reviewer,verdict,note)
        SELECT max(id),2,'approve','fixture' FROM launch_requests;`);
    assert.equal(db.prepare("SELECT stage FROM launch_current").get().stage,"S1");
    db.exec("INSERT INTO users(email,registration_method,created_at) VALUES('before@example.test','email',1)");
    const accounts=()=>db.prepare("SELECT id,email,registration_method,created_at FROM users ORDER BY id").all();
    const original=accounts();
    const inventory=readFileSync("scripts/s2-s1-preflight.sql","utf8");
    const inspect=()=>({...db.prepare(inventory).get()});
    const clean={production_marker:1,closed_s1:1,guard_names:4,existing_s2_objects:0,
      pending_stage_requests:0,test_credits:0,orders_to_review:0,chain_events_to_review:0,
      withdrawals_to_review:0,balances_to_review:0};
    db.exec("PRAGMA query_only=ON");
    assert.deepEqual(inspect(),clean);
    db.exec("PRAGMA query_only=OFF");
    db.exec("BEGIN; CREATE TABLE S2_partial(id INTEGER); DROP TRIGGER production_credit_guard");
    assert.deepEqual(inspect(),{...clean,guard_names:3,existing_s2_objects:1});
    db.exec("ROLLBACK");
    assert.deepEqual(inspect(),clean);
    const schema=()=>db.prepare("SELECT name,sql FROM sqlite_schema ORDER BY name").all();
    const before=schema();
    // First additive release slice, separate from the disposable overlay.
    const consent=readFileSync("scripts/s2-consent-review.sql","utf8");
    db.exec("BEGIN");
    db.exec(consent);
    assert.equal(db.prepare("SELECT count(*) n FROM s2_consent_audit").get().n,0);
    assert.deepEqual(inspect(),{...clean,existing_s2_objects:14});
    for(const insert of [
      "INSERT INTO s2_terms(version,zh,en) VALUES(1,'模拟','test')",
      "INSERT INTO s2_acceptances(account,version,locale) SELECT id,1,'zh' FROM users",
      "INSERT INTO s2_consent_log(account,version,step,locale,note) SELECT id,1,'withdraw','zh','test' FROM users"
    ])assert.throws(()=>db.exec(insert),/consent_closed/);
    assert.throws(()=>db.exec(consent),/already exists/);
    db.exec(readFileSync("scripts/s2-access-review.sql","utf8"));
    assert.equal(db.prepare("SELECT count(*) n FROM s2_eligible").get().n,0);
    assert.throws(()=>db.exec("INSERT INTO s2_access_events(account,step,actor,version,note) SELECT id,'pause',1,1,'test' FROM users"),/access_closed/);
    const events=readFileSync("scripts/s2-event-review.sql","utf8");
    const seed=db.prepare(`INSERT INTO chain_events(network,tx,event_index,block_height,block_time,
      token,address,amount,status) VALUES('BEP20','fixture',?,1,1,'test','test','1','unassigned')`);
    seed.run(0);
    db.exec(events);
    seed.run(1);
    assert.throws(()=>seed.run(0),/UNIQUE/);
    assert.deepEqual(db.prepare("SELECT idx FROM s2_event_ids ORDER BY id").all().map(r=>r.idx),[0,1]);
    assert.equal(db.prepare("SELECT count(*) n FROM orders").get().n,0);
    assert.equal(db.prepare("SELECT count(*) n FROM funds WHERE available<>0 OR reserved<>0").get().n,0);
    assert.equal(db.prepare("SELECT stage FROM launch_current").get().stage,"S1");
    db.exec("INSERT INTO users(email,registration_method,created_at) VALUES('compat@example.test','email',2)");
    assert.equal(accounts().length,original.length+1);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
    db.exec("ROLLBACK");
    assert.deepEqual(schema(),before);
    assert.deepEqual(accounts(),original);
    const guards=before.map(r=>r.name);
    for(const name of ["production_stage_guard","production_review_guard","production_credit_guard","production_correction_guard"])
      assert.ok(guards.includes(name));
    db.exec("BEGIN");
    assert.throws(()=>db.exec(sql),/CHECK constraint failed/);
    db.exec("ROLLBACK");
    assert.deepEqual(schema(),before);
    db.exec("BEGIN");
    db.exec("UPDATE app_metadata SET value='s2-isolated' WHERE key='environment'");
    db.exec(sql);
    for(const view of ["s2_cases","s2_hold","s2_inflight","s2_legacy"])
      db.prepare("SELECT * FROM "+view).all();
    assert.throws(()=>db.exec("INSERT INTO launch_history(revision,actor,reason,stage,members,trc,stopped) VALUES(2,1,'probe','S2','[]',0,'[]')"),/candidate_denied|production_stage_blocked|production_review_required/);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
    db.exec("ROLLBACK");
    assert.deepEqual(schema(),before);
    assert.equal(db.prepare("SELECT value FROM app_metadata WHERE key='environment'").get().value,"production");
    assert.deepEqual(accounts(),original);
    // Commit only in volatile storage. Simulate returning to old reads without undoing data.
    db.exec("BEGIN; UPDATE app_metadata SET value='s2-isolated' WHERE key='environment'");
    db.exec(sql);
    db.exec("COMMIT");
    const installed=new Map(schema().filter(row=>row.sql).map(row=>[row.name,row.sql]));
    for(const row of before)if(row.sql)assert.equal(installed.get(row.name),row.sql,row.name);
    assert.deepEqual(accounts(),original);
    db.exec("INSERT INTO users(email,registration_method,created_at) VALUES('after@example.test','email',2)");
    assert.deepEqual(accounts().slice(0,-1),original);
    assert.equal(accounts().at(-1).email,"after@example.test");
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
    return {legacyReads:true,legacyInsert:true,baseline:sha256,isolatedOnly:true,overlayRollback:true,publicRoutes:[],schedules:[],releaseApproved:false};
  }finally{db.close();}
}
if(import.meta.main)console.log(checkOverlay());

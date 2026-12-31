import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {baseline} from "../scripts/production-baseline.mjs";
import {approved,drafts} from "../scripts/s1-legal.mjs";

test("production legal versions and staging acknowledgements are separate",()=>{
  const data=approved();
  assert.deepEqual(data,JSON.parse(readFileSync("production/legal.json")));
  for(const [key,doc] of Object.entries(data)){
    assert.notEqual(doc.version,drafts()[key].version);
    assert.match(doc.version,/^s1-1\.0-/);
    assert.match(JSON.stringify(doc),/If S1 does not open that day/);
  }
});

test("isolated approved day, two-person release, stop and rollback",t=>{
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec(baseline().statements.join("\n"));
  let now=Date.parse("2026-12-30T22:00:00+08:00")/1000;
  db.function("unixepoch",()=>now);
  db.exec(`INSERT INTO admins(username,password_hash,totp_ciphertext,last_totp_step,role_id)
    VALUES('owner','fixture','fixture',1,1),('reviewer','fixture','fixture',1,2);
    UPDATE admin_roles SET permissions='["launch.review"]' WHERE id=2;`);
  const stage=()=>db.prepare("SELECT stage FROM launch_current").get().stage;
  const ask=s=>db.prepare("INSERT INTO launch_requests(base,applicant,action,reason,stage,members,trc,stopped) SELECT revision,1,'configure','exercise',?,'[]',0,'[]' FROM launch_current").run(s).lastInsertRowid;
  const approve=(id,a=2)=>db.prepare("INSERT INTO launch_decisions(request_id,reviewer,verdict,note) VALUES(?,?,'approve','exercise')").run(id,a);
  const id=ask("S1");
  assert.throws(()=>approve(id),/production_locked/);
  db.exec(readFileSync("production/s1-review.sql","utf8"));
  assert.equal(stage(),"S0");
  assert.throws(()=>approve(id,1),/launch_changed/);
  assert.throws(()=>db.exec("INSERT INTO launch_history(revision,actor,reason,stage,members,trc,stopped) VALUES(1,1,'bypass','S1','[]',0,'[]')"),/production_review_required/);
  approve(id);
  assert.equal(stage(),"S1");
  assert.throws(()=>approve(ask("S2")),/production_/);
  db.exec(`INSERT INTO launch_history(revision,actor,reason,stage,members,trc,stopped) VALUES(2,1,'stop','S1','[]',0,'["publish"]')`);
  assert.throws(()=>db.exec("INSERT INTO launch_history(revision,actor,reason,stage,members,trc,stopped) VALUES(3,1,'resume','S1','[]',0,'[]')"),/production_review_required/);
  approve(ask("S0"));
  assert.equal(stage(),"S0");
  now=Date.parse("2026-12-31T00:00:00+08:00")/1000;
  assert.throws(()=>approve(ask("S1")),/production_review_required/);
  assert.equal(stage(),"S0");
});

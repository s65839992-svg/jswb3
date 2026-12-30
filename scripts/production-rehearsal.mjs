// Offline only. Never accepts a connection, a database path or a remote target.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { manifest } from "./staging-schema.mjs";
import { capabilities } from "../apps/worker/launch.js";
import plan from "../production/plan.json" with {type:"json"};

export function checkPlan(input){
  assert.deepEqual(input,{
    environment:"production", origin:"https://jswb3.dev",
    worker:"jswb3-production", database:"jswb3-production",
    accountId:null, databaseId:null, initialStage:"S0", targetStage:"S1",
    workersDev:false, previewUrls:false, routes:[], schedules:[],
    publicAccess:false, funds:false
  },"Only the unbound, offline production plan is allowed");
}

function substitute(sql,original,replacement){
  assert.equal(sql.split(original).length,2,"Unexpected migration baseline");
  return sql.replace(original,replacement);
}

export function rehearse(inspect){
  checkPlan(plan);
  const {names,digest}=manifest();
  assert.equal(names.length,29,"Review new migrations first");
  const db=new DatabaseSync(":memory:");
  try{
    for(const file of names){
      let sql=readFileSync("migrations/"+file,"utf8");
      // Do not edit the historical staging files or alter any existing database.
      if(file==="0009_admin.sql")sql=substitute(sql,
        `INSERT INTO operations(kind,payload,updated) VALUES('link','{"name":"jsweb3.dev","url":"https://jsweb3.dev"}',unixepoch());`,"");
      if(file==="0027_launch_policy.sql")sql=substitute(sql,
        "VALUES(0,'Existing staging tests','sandbox','[]',0,'[]');",
        "VALUES(0,'Production S0','S0','[]',0,'[]');");
      db.exec(sql);
    }
    db.exec(`
      CREATE TRIGGER production_stage_guard BEFORE INSERT ON launch_history
      WHEN NEW.stage NOT IN ('S0','S1') OR NEW.trc <> 0 OR json_array_length(NEW.members) <> 0
      BEGIN SELECT RAISE(ABORT,'production_stage_blocked'); END;
      CREATE TRIGGER production_credit_guard BEFORE INSERT ON staging_credits
      BEGIN SELECT RAISE(ABORT,'test_credit_blocked'); END;
      CREATE TRIGGER production_correction_guard BEFORE INSERT ON staging_corrections
      BEGIN SELECT RAISE(ABORT,'test_correction_blocked'); END;
    `);
    const row=db.prepare("SELECT * FROM launch_current").get();
    assert.equal(row.stage,"S0");
    for(const stage of ["S0","S1"]){
      const allowed=capabilities({...row,stage});
      assert.equal(allowed.publish,stage==="S1");
      for(const flag of ["accounts","orders","matches","quotes","withdraw"])assert.equal(allowed[flag],false);
      assert.deepEqual(allowed.networks,[]);
    }
    for(const table of ["users","admins","operations","orders","withdrawals","staging_credits","staging_corrections","s1_registration"])
      assert.equal(db.prepare("SELECT count(*) AS n FROM "+table).get().n,0,table);
    for(const stage of ["sandbox","S2"])
      assert.throws(()=>db.prepare("INSERT INTO launch_history(revision,actor,reason,stage,members,trc,stopped) VALUES(1,1,'probe',?,'[]',0,'[]')").run(stage),/production_stage_blocked/);
    assert.throws(()=>db.exec("INSERT INTO staging_credits DEFAULT VALUES"),/test_credit_blocked/);
    assert.throws(()=>db.exec("INSERT INTO staging_corrections DEFAULT VALUES"),/test_correction_blocked/);
    assert.throws(()=>db.exec("INSERT INTO users(registration_method,created_at) VALUES('email',unixepoch())"),/launch_paused/);
    assert.equal(db.prepare("SELECT count(*) AS n FROM users").get().n,0);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
    if(inspect)inspect(db,digest);
    return {offline:true,baseline:digest,stage:row.stage,releaseApproved:false};
  }finally{db.close();}
}
if(import.meta.main)console.log(rehearse());

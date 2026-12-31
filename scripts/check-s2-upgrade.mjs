import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {readFileSync,readdirSync} from "node:fs";
import assert from "node:assert/strict";

export function upgradeDrill(){
  const db=new DatabaseSync(":memory:");
  try{
    const sql=readFileSync("candidate/s2/guards.sql","utf8");
    const start=sql.indexOf("-- Round 5");
    const sixth=sql.indexOf("-- Round 6");
    const seventh=sql.indexOf("-- Round 7");
    const old=sql.slice(0,start),delta=sql.slice(start,sixth),latest=sql.slice(sixth,seventh);
    const eighth=sql.indexOf("-- Round 8");
    const ninth=sql.indexOf("-- Round 9");
    const tenth=sql.indexOf("-- Round 10");
    const twentyThird=sql.indexOf("-- Round 23");
    assert.equal(createHash("sha256").update(sql.slice(0,twentyThird)).digest("hex"),"e3dc1693654b6767849766c857475c995858eaa925ce06dd16f15201e7b5271a");
    const twentySecond=sql.indexOf("-- Round 22");
    assert.equal(createHash("sha256").update(sql.slice(0,twentySecond)).digest("hex"),"969a05421495c1522b5559b5459bf63f4dbb549ad87f66da84bf8c50d36035e4");
    const twentyFirst=sql.indexOf("-- Round 21");
    assert.equal(createHash("sha256").update(sql.slice(0,twentyFirst)).digest("hex"),"f012f6294d54cfed83ec60800c4ef1389b772e872e8b6db7846ecc719ae2baf9");
    const twentieth=sql.indexOf("-- Round 20");
    assert.equal(createHash("sha256").update(sql.slice(0,twentieth)).digest("hex"),"19eb3319c29ce38d1df32713e50b28dbc3e08e0325f0d3e0bb462b5dd2187798");
    const nineteenth=sql.indexOf("-- Round 19");
    assert.equal(createHash("sha256").update(sql.slice(0,nineteenth)).digest("hex"),"da7f0df655c4967355b383e89ebcffe17a9108ba66f6bd053ca4d99b189d7146");
    const eighteenth=sql.indexOf("-- Round 18");
    assert.equal(createHash("sha256").update(sql.slice(0,eighteenth)).digest("hex"),"f4027814b5ec23aff69da07e9110cf3250d10ff656ad3c0fa7b4d84732419246");
    const seventeenth=sql.indexOf("-- Round 17");
    assert.equal(createHash("sha256").update(sql.slice(0,seventeenth)).digest("hex"),"c162d4ec2b72a639e24517088ebe6f43e79eaa0293fadf331d799b245c5b3add");
    const sixteenth=sql.indexOf("-- Round 16");
    assert.equal(createHash("sha256").update(sql.slice(0,sixteenth)).digest("hex"),"8482b3316ddd9f51ab690624f089f6237e292ccf4a6a82aad38d42d5feeb3aaf");
    const fifteenth=sql.indexOf("-- Round 15");
    assert.equal(createHash("sha256").update(sql.slice(0,fifteenth)).digest("hex"),"cf9d7b447f50fb1b954d3449f2f83a6cfd244a8bfe925d471b0664af9a95417e");
    const fourteenth=sql.indexOf("-- Round 14");
    assert.equal(createHash("sha256").update(sql.slice(0,fourteenth)).digest("hex"),"c757eb961c8de65c247b3f0cd1dbfc797986f749c8b1a9b1f8dcfcbe47564998");
    const thirteenth=sql.indexOf("-- Round 13");
    assert.equal(createHash("sha256").update(sql.slice(0,thirteenth)).digest("hex"),"b137f84ff1a964ce9ed899ec3ac33ec66e18f2d6d0ba8d83f0462b425a9eba50");
    const twelfth=sql.indexOf("-- Round 12");
    assert.equal(createHash("sha256").update(sql.slice(0,twelfth)).digest("hex"),"2daea2b603f5541e07dae3b94e747faeb6b8ff2aac94c5c522a24175e338a543");
    const current=sql.slice(seventh,eighth),next=sql.slice(eighth,ninth),last=sql.slice(ninth,tenth);
    assert.equal(createHash("sha256").update(sql.slice(0,tenth)).digest("hex"),"13c779f1603cfcd5c40311609376124f4e34c8b24d6d80aceb93ea52b555f0f8");
    assert.equal(createHash("sha256").update(sql.slice(0,ninth)).digest("hex"),"70e6e6df98d0b0288b8ebc2d0b65ec2e4f7bc877227c67c3e55656fe601a2939");
    assert.equal(createHash("sha256").update(sql.slice(0,eighth)).digest("hex"),"03f2feb546026ca2a2484a3696e5c14155da208c2bc86646c064cab81b729be0");
    assert.equal(createHash("sha256").update(sql.slice(0,seventh)).digest("hex"),"be8e74d2a22b5b89448b1aad2c4635859506d17e3890b28f03dbb3f6a2dd1884");
    assert.equal(createHash("sha256").update(sql.slice(0,sixth)).digest("hex"),"a0bbf861a4c70c614b91620418f4cf106dd642c4b9077091ab5b5e75bb947103");
    assert.equal(createHash("sha256").update(old).digest("hex"),"13b02d68e3cee340e427cb0114642dac2b9b9e50f8bf6fda0477b1292b2bf136");
    for(const file of readdirSync("migrations").filter(n=>n.endsWith(".sql")).sort())
      db.exec(readFileSync("migrations/"+file,"utf8"));
    db.exec("INSERT INTO app_metadata VALUES('environment','s2-isolated')");
    db.exec(old);
    db.exec("INSERT INTO admins(username,password_hash,totp_ciphertext,last_totp_step,role_id) VALUES('tester','mock','mock',1,1)");
    db.exec("INSERT INTO s2_alerts(code,active,actor) SELECT code,active,1 FROM s2_alert_changes");
    const snapshot=()=>["sqlite_schema","s2_alerts","s2_outbox","launch_current"].map(table=>db.prepare("SELECT * FROM "+table).all());
    const before=snapshot();
    assert.ok(before[2].length);
    for(const production of [true,false]){
      db.exec("BEGIN");
      if(production)db.exec("UPDATE app_metadata SET value='production' WHERE key='environment'");
      assert.throws(()=>db.exec(delta+"INSERT INTO s2_upgrade VALUES('fault');"),/CHECK constraint failed/);
      if(production)assert.equal(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name='s2_notes'").get().n,0);
      else assert.ok(db.prepare("SELECT * FROM s2_tracking").all().length);
      db.exec("ROLLBACK");
      assert.deepEqual(snapshot(),before);
    }
    db.exec("BEGIN;"+delta+"COMMIT;");
    assert.deepEqual(snapshot().slice(1),before.slice(1));
    db.exec("INSERT INTO s2_notes(ref,version,actor,note,status) VALUES('signal/scan_stale',1,1,'fixture','investigate')");
    const steps=[
      [6,latest,["s2_high","s2_balances","s2_retention"]],
      [7,current,["s2_current_destination","s2_pending_suspensions"]],
      [8,next,["s2_tickets","s2_locked","s2_signals"]],
      [9,last,["s2_inspection"]],
      [10,sql.slice(tenth,twelfth),["s2_valid_votes","s2_entries","s2_inspection"]],
      [12,sql.slice(twelfth,thirteenth),["s2_entries","s2_balances"]],
      [13,sql.slice(thirteenth,fourteenth),["s2_unreplayed","s2_mail"]],
      [14,sql.slice(fourteenth,fifteenth),["s2_delivery_state","s2_recovery_files","s2_open_losses"]],
      [15,sql.slice(fifteenth,sixteenth),["s2_loss_ledger","s2_retry_queue"]],
      [16,sql.slice(sixteenth,seventeenth),["s2_proof_check","s2_fork_ready"]],
      [17,sql.slice(seventeenth,eighteenth),["s2_eligible","s2_fork_impact","s2_duty_queue"]],
      [18,sql.slice(eighteenth,nineteenth),["s2_eligible","s2_exception_queue","s2_findings_audit","s2_warranty_archive"]],
      [19,sql.slice(nineteenth,twentieth),["s2_eligible","s2_access_state","s2_case_queue"]],
      [20,sql.slice(twentieth,twentyFirst),["s2_access_state","s2_eligible","s2_full_flow"]],
      [21,sql.slice(twentyFirst,twentySecond),["s2_rollback_audit"]],
      [22,sql.slice(twentySecond,twentyThird),["s2_auth_sources","s2_live_proofs","s2_impact_status"]],
      [23,sql.slice(twentyThird),["s2_proof_status","s2_case_queue"]]
    ];
    for(const [round,change,views] of steps){
      const previous=snapshot();
      db.exec("BEGIN;"+change);
      assert.throws(()=>db.exec("INSERT INTO s2_install"+round+" VALUES('fault')"),/CHECK constraint failed/);
      db.exec("ROLLBACK");
      assert.deepEqual(snapshot(),previous);
      db.exec("BEGIN;UPDATE app_metadata SET value='production' WHERE key='environment'");
      assert.throws(()=>db.exec(change),/CHECK constraint failed/);
      db.exec("ROLLBACK");
      assert.deepEqual(snapshot(),previous);
      db.exec("BEGIN;"+change+"COMMIT;");
      for(const view of views)db.prepare("SELECT * FROM "+view).all();
      assert.deepEqual(snapshot().slice(1),before.slice(1));
    }
    // Old reader after application rollback. Leave additive schema and new audit rows intact.
    db.prepare("SELECT * FROM s2_cases").all();
    assert.deepEqual(snapshot().slice(1),before.slice(1));
    assert.equal(db.prepare("SELECT note FROM s2_notes").get().note,"fixture");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
    return true;
  }finally{db.close();}
}
if(import.meta.main)console.log(upgradeDrill());

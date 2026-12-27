import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import {apply} from "../apps/finance/service.js";
import {digest} from "../apps/worker/auth/crypto.js";

test("withdrawal reservation uses exactly the spendable funds of this applicant",async t=>{
  const sql=new DatabaseSync(":memory:");
  t.after(()=>sql.close());
  for(const file of readdirSync("migrations").sort().filter(f=>f.endsWith(".sql")))
    sql.exec(readFileSync("migrations/"+file,"utf8"));
  // Simplified inputs, original funds view and service query. The other user's
  // credits and unapproved deposits must never increase this user's balance.
  sql.exec(`
    INSERT INTO users(id,email,registration_method,created_at) VALUES
      (1,'one@example.invalid','email',1),(2,'two@example.invalid','email',1);
    DROP TABLE settlements;
    CREATE TABLE settlements(beneficiary,credit);
    INSERT INTO settlements VALUES(1,30000000),(2,99999999);
    DROP TABLE deposit_actions;
    CREATE TABLE deposit_actions(id INTEGER PRIMARY KEY,beneficiary,micros,state);
    INSERT INTO deposit_actions(beneficiary,micros,state) VALUES(1,3000000,'credited'),(1,90000000,'pending'),(2,4000000,'credited');
    DROP TRIGGER staging_only;
    INSERT INTO staging_credits(user_id,amount,reference) VALUES(1,1000000,'fixture');
  `);
  const token="x".repeat(43);
  sql.prepare("INSERT INTO sessions VALUES(?,'user',1,unixepoch()+300)").run(await digest(token));
  const db={prepare(query){
    const stmt=sql.prepare(query);
    return {bind(...args){return {first:()=>stmt.get(...(/\?1/.test(query)?
      [Object.fromEntries(args.map((x,i)=>[i+1,x]))]:args))};},first:()=>stmt.get()};
  }};
  const request=new Request("https://fixture.invalid",{headers:{Cookie:"jswb3_user="+token}});
  const env={BEP20_RPC:"https://fixture.invalid",BEP20_TOKEN:"0x"+"1".repeat(40),
    BEP20_ADDRESS:"0x"+"2".repeat(40),BEP20_START_BLOCK:"1"};
  for(const change of [
    "DELETE FROM sessions",
    "UPDATE users SET frozen=1 WHERE id=1",
    "UPDATE system_parameters SET enabled=0",
    "UPDATE system_parameters SET withdraw_fee=2500001"
  ]){
    sql.exec("SAVEPOINT race");
    let changed=false;
    const racing={prepare(query){
      if(query.startsWith("INSERT INTO withdrawals")){
        sql.exec(change);
        changed=true;
      }
      return db.prepare(query);
    }};
    await assert.rejects(apply({db:racing,request,env},{submission:"r".repeat(22),network:"BEP20",
      recipient:"0x"+"3".repeat(40),amount:"5"}),e=>e.message==="balance_low");
    assert.ok(changed);
    for(const table of ["withdrawals","withdrawal_events","order_mail"])
      assert.equal(sql.prepare("SELECT count(*) n FROM "+table).get().n,0);
    sql.exec("ROLLBACK TO race; RELEASE race");
  }
  for(const status of ["pending","approved","processing","broadcast","checking","paid","released"]){
    sql.exec("SAVEPOINT sample");
    sql.prepare(`INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount,status,tx,confirmed_block)
      VALUES(1,'fixture','BEP20','token','base','other',5000000,?,'fixture',1)`).run(status);
    const available=sql.prepare("SELECT available FROM funds WHERE id=1").get().available;
    assert.equal(available,status==="released"?34000000:29000000);
    const submit=amount=>apply({db,request,env},{submission:"a".repeat(22),network:"BEP20",
      recipient:"0x"+"3".repeat(40),amount});
    await assert.rejects(submit((available/1e6)+".000001"),e=>e.code==="balance_low"||e.message==="balance_low");
    await submit(String(available/1e6));
    assert.equal(sql.prepare("SELECT available FROM funds WHERE id=1").get().available,0);
    sql.exec("ROLLBACK TO sample; RELEASE sample");
  }
});

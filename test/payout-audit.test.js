import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

test("payout audit separates legacy claims and checks each retry against its last review",t=>{
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec(`
    CREATE TABLE withdrawal_events(id INTEGER PRIMARY KEY, withdrawal, status, actor, occurred, tx);
    CREATE TABLE withdrawals(id,status,tx);
    CREATE TABLE payout_cases(reviewer,handler,approver);
    CREATE TABLE deposit_actions(applicant,handler,approver);
    INSERT INTO withdrawal_events VALUES
      (1,1,'approved',1,1,NULL),(2,1,'processing',1,2,NULL),
      (3,1,'approved',2,unixepoch('2026-12-24 15:10:06'),NULL),
      (4,1,'processing',1,unixepoch('2026-12-24 15:10:06'),NULL),
      (5,1,'approved',3,1800000000,NULL),(6,1,'processing',3,1800000000,NULL),
      (7,2,'processing',4,1800000001,NULL),
      (8,1,'paid',NULL,1800000002,'fixture'),(9,1,'paid',NULL,1800000002,'fixture'),
      (10,3,'paid',NULL,1800000002,'orphan');
    INSERT INTO withdrawals VALUES(1,'paid','fixture'),(2,'paid','missing');
    INSERT INTO payout_cases VALUES(1,2,1);
    INSERT INTO deposit_actions VALUES(1,2,2);
  `);
  const audit=db.prepare(readFileSync("scripts/staging-payout-audit.sql","utf8"));
  assert.deepEqual({...audit.get()},{
    legacy_self_claims:1,current_claims:3,separation_errors:2,missing_paid_audit:1,
    duplicate_paid:1,orphan_paid:1,recovery_overlap:1,deposit_overlap:1
  });
});

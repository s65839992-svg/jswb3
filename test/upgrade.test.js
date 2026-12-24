import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync, readFileSync, readdirSync } from "node:fs";

test("0016 preserves pending whole quotes, day terms and legacy listings across restore",t=>{
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  const sql=name=>readFileSync("migrations/"+name,"utf8");
  for(const file of readdirSync("migrations").sort().filter(f=>f.endsWith(".sql")&&f<"0016")) db.exec(sql(file));
  db.exec(`
    INSERT INTO users(id,registration_method,created_at) VALUES(145,'email',1),(146,'email',1);
    INSERT INTO listings(owner_id,owner_email,owner_name,submission_key,kind,title,channel,contact,details,created_at,updated_at)
    VALUES(145,'test@example.test','demo','a','buy-app',printf('%090d',1),'telegram','demo','{"days":"3","payer":"buyer"}',1,1),
          (145,'test@example.test','demo','b','buy-account','budget','telegram','demo','{"min":"1.25","max":"2.50","hours":"4"}',1,1);
    INSERT INTO listing_matches(listing_id,matcher_id,created_at,quote_deadline,quote_usdt,quote_revision)
    VALUES(1,146,1,2701,22,1);
  `);
  const snapshot=()=>db.prepare("SELECT * FROM listings ORDER BY id").all();
  const before=snapshot();
  const upgrade=sql("0016_quote_cents.sql");
  const dir=mkdtempSync(tmpdir()+"/jswb3-restore-");
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=dir+"/before.sqlite";
  db.prepare("VACUUM INTO ?").run(file);
  db.exec("BEGIN;"+upgrade+"ROLLBACK;");
  assert.deepEqual(snapshot(),before);
  assert.equal(db.prepare("SELECT quote_usdt FROM listing_matches").get().quote_usdt,22);
  db.exec(upgrade);
  assert.deepEqual(snapshot(),before);
  db.exec("UPDATE listing_matches SET confirmed_at=10");
  const row=db.prepare("SELECT principal,fee,terms FROM orders").get();
  const restored=new DatabaseSync(file);
  try {
    assert.deepEqual(restored.prepare("SELECT * FROM listings ORDER BY id").all(),before);
    assert.equal(restored.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
    restored.exec(upgrade);
    restored.exec("UPDATE listing_matches SET confirmed_at=10");
    assert.deepEqual(restored.prepare("SELECT principal,fee,terms FROM orders").get(),row);
    assert.deepEqual(restored.prepare("PRAGMA foreign_key_check").all(),[]);
  } finally {
    restored.close();
  }
  assert.equal(row.principal,22000000);
  assert.equal(row.fee,2200000);
  assert.equal(JSON.parse(row.terms).details.days,"3");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
});

test("0018 preserves a held mismatched payout and excludes it from manual attribution",t=>{
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  const sql=name=>readFileSync("migrations/"+name,"utf8");
  for(const file of readdirSync("migrations").sort().filter(f=>f.endsWith(".sql")&&f<"0018")) db.exec(sql(file));
  db.exec(`
    INSERT INTO users(id,registration_method,created_at) VALUES(145,'email',1);
    INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount,fee,status,tx,note)
      VALUES(145,'prior','BEP20','token','base','customer',5000000,2500000,'checking','original','mismatch');
    INSERT INTO chain_events(network,tx,event_index,block_height,block_time,token,address,amount,status,decimals,final_micros)
      VALUES('BEP20','original',7,100,1,'token','base','2500000000000000000','unassigned',18,2500000);
  `);
  const snapshot=()=>db.prepare("SELECT tx,status,note,available,reserved,withdrawn,fees FROM withdrawals JOIN funds ON funds.id=applicant").all();
  const before=snapshot();
  const migration=sql("0018_payout_recovery.sql");
  db.exec("BEGIN;"+migration+"ROLLBACK;");
  db.exec(migration);
  assert.deepEqual(snapshot(),before);
  assert.equal(db.prepare("SELECT count(*) n FROM payout_links WHERE tx='original'").get().n,1);
  assert.equal(db.prepare("SELECT count(*) n FROM payout_cases").get().n,0);
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
});

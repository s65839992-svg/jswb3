import {capture,reconcileFull,writeVolumes,restoreVolumes} from "../scripts/s2-full-audit.mjs";
import {snapshotHash,restoreDrill} from "../scripts/s2-restore-drill.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync,backup} from "node:sqlite";
import {writeFileSync,mkdtempSync,readFileSync,readdirSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {spawnSync} from "node:child_process";

test("isolated 10k withdrawals survive abrupt WAL exit and verified snapshot restore",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"s2-restore-"));
  const file=join(dir,"fixture.db"),snapshot=join(dir,"snapshot.db");
  const handles=[];
  const open=path=>{const db=new DatabaseSync(path);handles.push(db);return db;};
  t.after(()=>{
    for(const db of handles)if(db.isOpen)db.close();
    rmSync(dir,{recursive:true,force:true});
  });
  const db=open(file);
  db.exec("PRAGMA journal_mode=WAL");
  for(const name of readdirSync("migrations").filter(n=>n.endsWith(".sql")).sort())
    db.exec(readFileSync("migrations/"+name,"utf8"));
  db.exec(`INSERT INTO app_metadata VALUES('environment','s2-isolated');
    BEGIN;
    WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<100)
    INSERT INTO users(id,email,registration_method,created_at)
    SELECT i,'delivered+jswb5-'||i||'@resend.dev','email',unixepoch() FROM ids;
    INSERT INTO staging_credits(user_id,amount,reference) SELECT id,10000000,'demo-'||id FROM users;
    WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<10000)
    INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount)
    SELECT 1+(i-1)%100,'test-'||i,'BEP20','fixture','origin','target',3000000 FROM ids;
    UPDATE withdrawals SET status='released' WHERE id<=9900;
    COMMIT;`);
  db.exec(readFileSync("candidate/s2/guards.sql","utf8"));
  const verify=copy=>{
    assert.equal(copy.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
    assert.deepEqual(copy.prepare("PRAGMA foreign_key_check").all(),[]);
    assert.equal(copy.prepare("SELECT count(*) n FROM s2_entries").get().n,20000);
    const totals=copy.prepare("SELECT sum(available) a,sum(reserved) r,sum(mismatch) m FROM s2_balances").get();
    assert.deepEqual({...totals},{a:700000000,r:300000000,m:0});
  };
  verify(db);
  const snapshotRows=capture(db);
  assert.equal(snapshotRows.rows.length,30000);
  const primary=join(dir,"primary"),secondary=join(dir,"secondary");
  const root=writeVolumes(snapshotRows,primary);
  assert.equal(writeVolumes(snapshotRows,secondary),root);
  assert.equal(JSON.parse(readFileSync(join(primary,"manifest.json"))).parts.length,61);
  writeFileSync(join(primary,"2.json"),readFileSync(join(primary,"1.json")));
  assert.throws(()=>restoreVolumes(primary,root),/part/);
  let checked=0;
  const signal={throwIfAborted(){if(++checked===30)throw Error("interrupted");}};
  assert.throws(()=>restoreVolumes(secondary,root,{signal}),/interrupted/);
  const restoredRows=restoreVolumes(secondary,root);
  assert.equal(reconcileFull(snapshotRows,{source:"fixture-full-97",rows:restoredRows.rows}).ok,true);
  assert.deepEqual(restoredRows.balances,structuredClone(snapshotRows.balances));
  rmSync(join(secondary,"60.json"));
  assert.throws(()=>restoreVolumes(secondary,root),/ENOENT/);
  await backup(db,snapshot);
  db.close();
  const crash=spawnSync(process.execPath,["--input-type=module","-e",`
    import {DatabaseSync} from "node:sqlite";
    const db=new DatabaseSync(process.argv[1]);
    db.exec("INSERT INTO scan_progress VALUES('BEP20','fixture','origin',100,unixepoch()); BEGIN IMMEDIATE; UPDATE withdrawals SET status='released' WHERE id>9900");
    process.exit(71);
  `,file],{env:{},timeout:10000});
  assert.equal(crash.status,71,crash.stderr?.toString());
  const restart=open(file);
  verify(restart);
  assert.equal(restart.prepare("SELECT height FROM scan_progress").get().height,100);
  const checksum=snapshotHash(snapshot);
  const damaged=join(dir,"damaged.db");
  writeFileSync(damaged,readFileSync(snapshot).subarray(0,512));
  await assert.rejects(restoreDrill(damaged,checksum,dir),/snapshot_changed/);
  const restored=await restoreDrill(snapshot,checksum,dir);
  assert.equal(snapshotHash(snapshot),checksum);
  const copy=open(restored);
  verify(copy);
  assert.equal(copy.prepare("SELECT count(*) n FROM scan_progress").get().n,0);
  assert.deepEqual(copy.prepare("SELECT * FROM s2_balances ORDER BY id").all(),restart.prepare("SELECT * FROM s2_balances ORDER BY id").all());
});

test("round 10 snapshot restore rejects a non-isolated source even with matching digest",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"s2-marker-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,"fixture.db");
  const db=new DatabaseSync(file);
  db.exec("CREATE TABLE app_metadata(key TEXT,value TEXT); INSERT INTO app_metadata VALUES('environment','production')");
  db.close();
  await assert.rejects(restoreDrill(file,snapshotHash(file),dir),/isolated_only/);
  assert.deepEqual(readdirSync(dir),["fixture.db"]);
});

import {createHash} from "node:crypto";
test("round 13 restores sealed evidence and rejects altered content even with a matching database digest",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"s2-case-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for(const damaged of [false,true]){
    const path=join(dir,damaged?"bad.db":"good.db");
    const db=new DatabaseSync(path);
    try{
      for(const name of readdirSync("migrations").filter(n=>n.endsWith(".sql")).sort())
        db.exec(readFileSync("migrations/"+name,"utf8"));
      db.exec(`INSERT INTO app_metadata VALUES('environment','s2-isolated');
        INSERT INTO users(id,registration_method,created_at) VALUES(1,'email',1),(2,'email',1);
        INSERT INTO invitations(id,creator,recipient,buyer,seller,submission,terms,principal,payer,created_at)
        VALUES(1,1,2,1,2,'demo','{"kind":"app"}',100000000,'seller',unixepoch());
        UPDATE invitations SET accepted_at=unixepoch();
        UPDATE orders SET state='paid',paid_at=unixepoch(),coupon_discount=0,payable_amount=original_amount;`);
      db.exec(readFileSync("candidate/s2/guards.sql","utf8"));
      const bytes=Buffer.alloc(524291,42);
      const hash=createHash("sha256").update(bytes).digest("hex");
      if(damaged)bytes[524288]=41;
      for(const i of [0,1])db.prepare("INSERT INTO evidence VALUES('sample',0,?,1,unixepoch(),NULL,'image/png',?)")
        .run(i,bytes.subarray(i*524288,(i+1)*524288).toString("base64"));
      db.prepare("INSERT INTO s2_seals(batch,slot,order_id,buyer,cycle,bytes,hash) VALUES('sample',0,1,1,0,?,?)").run(bytes.length,hash);
      db.exec(`INSERT INTO disputes(order_id,phase,kind,reason,buyer_contact,seller_contact,upload_batch,opened)
        VALUES(1,'review','refund','fixture','fixture','fixture','sample',unixepoch())`);
    }finally{db.close();}
    const restore=restoreDrill(path,snapshotHash(path),dir);
    if(damaged)await assert.rejects(restore,/attachment_digest/);
    else{
      const restored=new DatabaseSync(await restore,{readOnly:true});
      try{assert.equal(restored.prepare("SELECT count(*) n FROM evidence WHERE case_id=1").get().n,2);}
      finally{restored.close();}
    }
  }
});

test("round 15 independent processes cannot accept the same local mail twice",t=>{
  const dir=mkdtempSync(join(tmpdir(),"s2-receipts-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,"queue.db");
  const db=new DatabaseSync(path);
  try{
    for(const name of readdirSync("migrations").filter(n=>n.endsWith(".sql")).sort())
      db.exec(readFileSync("migrations/"+name,"utf8"));
    db.exec("INSERT INTO app_metadata VALUES('environment','s2-isolated'); INSERT INTO users(id,registration_method,created_at) VALUES(1,'email',1)");
    db.exec(readFileSync("candidate/s2/guards.sql","utf8"));
    db.exec("INSERT INTO s2_mail(account,kind,ref) VALUES(1,'paid',1)");
  }finally{db.close();}
  for(const expected of [1,0]){
    const child=spawnSync(process.execPath,["--input-type=module","-e",`
      import {DatabaseSync} from "node:sqlite";
      const db=new DatabaseSync(process.argv[1]);
      console.log(db.prepare("INSERT OR IGNORE INTO s2_local_accept(mail) VALUES(?) RETURNING mail").all(1).length);
      db.close();`,path],{env:{},encoding:"utf8",timeout:10000});
    assert.equal(child.status,0);
    assert.equal(child.stdout.trim(),String(expected));
  }
});

test("round 16 restore rejects a changed recovery attachment even with a refreshed file checksum",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"s2-proof-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,"snapshot.db");
  const db=new DatabaseSync(path);
  try{
    for(const name of readdirSync("migrations").filter(n=>n.endsWith(".sql")).sort())
      db.exec(readFileSync("migrations/"+name,"utf8"));
    db.exec("INSERT INTO app_metadata VALUES('environment','s2-isolated')");
    db.exec(readFileSync("candidate/s2/guards.sql","utf8"));
    // Corrupt a disposable snapshot copy only, emulating a broken import.
    db.exec(`INSERT INTO admins(username,password_hash,totp_ciphertext,last_totp_step,role_id)
      VALUES('fixture','mock','mock',1,1);
      INSERT INTO users(id,registration_method,created_at) VALUES(1,'email',1);
      INSERT INTO s2_mail(account,kind,ref) VALUES(1,'paid',1);
      INSERT INTO s2_mail_attempts VALUES(1,1,'bounce',unixepoch(),NULL);
      INSERT INTO s2_adjustments(kind,target,amount,reference,maker,reason)
        VALUES('redeliver',1,0,'REF-TEST',1,'fixture');
      DROP TRIGGER s2_proof_validate;
      INSERT INTO s2_proofs(adjustment,payload,digest,actor) VALUES(1,'{}',printf('%043d',1),1)`);
  }finally{db.close();}
  await assert.rejects(restoreDrill(path,snapshotHash(path),dir),/proof_digest/);
});

test("round 20 UTC roll-forward compares complete mocked statements including exceptions",()=>{
  const db=new DatabaseSync(":memory:");
  try{
    for(const f of readdirSync("migrations").filter(n=>n.endsWith(".sql")).sort())db.exec(readFileSync("migrations/"+f,"utf8"));
    const t=Date.parse("2026-02-01T00:00:00Z")/1000;
    db.exec(`INSERT INTO app_metadata VALUES('environment','s2-isolated');
      INSERT INTO users(id,email,registration_method,created_at) VALUES(1,'delivered+jswb5-one@resend.dev','email',1);
      INSERT INTO staging_credits VALUES(1,10000000,'sim',${t-1});
      INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount,created)
        VALUES(1,'test','BEP20','fixture','origin','target',3000000,${t});
      INSERT INTO chain_events(network,tx,event_index,block_height,block_time,token,address,amount,status,decimals,final_micros)
        VALUES('BEP20','tx1',0,200,${t},'fixture','target','5000000000000','unassigned',18,5);`);
    db.exec(readFileSync("candidate/s2/guards.sql","utf8"));
    const local=capture(db);
    const row={source:"ledger",kind:"fixture",ref:1,account:1,ts:t-1,delta:10000000,held:0,spent:0,fees:0,tx:null,status:null,raw:null,decimals:null};
    const peer={source:"fixture-full-97",rows:[row,
      {...row,ts:t,kind:"reserve",delta:-3000000,held:3000000},
      {...row,ts:t,source:"withdrawal",kind:"BEP20",delta:3000000,fees:2500000,status:"pending"},
      {...row,ts:t,source:"chain",kind:"BEP20",account:null,ref:0,tx:"tx1",delta:5,status:"unassigned",raw:"5000000000000",decimals:18}]};
    const report=reconcileFull(local,peer);
    assert.deepEqual(report.differences,[]);assert.ok(report.ok);
    assert.deepEqual(report.days[0].closing,report.days[1].opening);
    assert.deepEqual(report.days[1].closing,[7000000,3000000,0,0]);
    peer.rows[0].delta--;peer.rows.pop();peer.rows.push({...row,ref:2});
    const bad=reconcileFull(local,peer);
    assert.equal(bad.ok,false);
    assert.deepEqual(bad.differences.map(d=>d.reason).sort(),["changed","external_only","local_only"]);
    peer.rows.push(row);
    assert.throws(()=>reconcileFull(local,peer),/duplicate/);
    db.exec("UPDATE app_metadata SET value='production' WHERE key='environment'");
    assert.throws(()=>capture(db));
  }finally{db.close();}
});

test("round 20 first consent expiry cannot be refreshed by publishing a new version",()=>{
  const db=new DatabaseSync(":memory:");
  try{
    for(const f of readdirSync("migrations").filter(n=>n.endsWith(".sql")).sort())db.exec(readFileSync("migrations/"+f,"utf8"));
    let now=1800000000;
    db.function("unixepoch",()=>now);
    db.exec(`INSERT INTO app_metadata VALUES('environment','s2-isolated');
      INSERT INTO users(id,email,registration_method,created_at) VALUES(1,'one@example.test','email',1);
      INSERT INTO admins(username,password_hash,totp_ciphertext,last_totp_step,role_id) VALUES('maker','mock','mock',1,1);
      INSERT INTO launch_history(revision,actor,reason,stage,members,trc,stopped) VALUES(1,1,'fixture','S2','[1]',0,'[]');`);
    db.exec(readFileSync("candidate/s2/guards.sql","utf8"));
    db.exec("INSERT INTO s2_terms(version,zh,en) VALUES(1,'模拟','demo'); INSERT INTO s2_acceptances(account,version,locale) VALUES(1,1,'zh')");
    const eligible=()=>db.prepare("SELECT id FROM s2_eligible").get()?.id;
    now+=2591999;
    assert.equal(eligible(),1);
    now++;
    assert.equal(eligible(),undefined);
    db.exec("INSERT INTO s2_terms(version,zh,en) VALUES(2,'模拟','demo'); INSERT INTO s2_acceptances(account,version,locale) VALUES(1,2,'zh')");
    assert.equal(eligible(),undefined);
  }finally{db.close();}
});

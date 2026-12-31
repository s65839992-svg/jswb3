import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, readFileSync, readdirSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { digest } from "../apps/worker/auth/crypto.js";
import { reserve } from "../apps/orders/service.js";
import { scanAll, scan, configurations } from "../apps/orders/chain.js";
import { monitor } from "../apps/orders/monitor.js";

function database(t) {
  const sql=new DatabaseSync(":memory:");
  t.after(()=>sql.close());
  for(const file of readdirSync("migrations").sort().filter(f=>f.endsWith(".sql")))
    sql.exec(readFileSync("migrations/"+file,"utf8"));
  const db={prepare(query){
    const s=sql.prepare(query);
    let args=[];
    return {bind(...values){args=/\?1/.test(query)?[Object.fromEntries(values.map((v,i)=>[i+1,v]))]:values;return this;},
      first:()=>s.get(...args),
      run:()=>s.run(...args)};
  },batch:items=>items.map(s=>s.run())};
  const env={DB:db,BEP20_RPC:"https://fixture.example",BEP20_START_BLOCK:"1",
    BEP20_TOKEN:"0x"+"1".repeat(40),BEP20_ADDRESS:"0x"+"2".repeat(40)};
  return {sql,db,env};
}
function stats(name,times){
  times.sort((a,b)=>a-b);
  console.log(name,times.length,"p95 ms",times[Math.ceil(times.length*.95)-1].toFixed(2));
}

test("0026 reservation contention, stale cursor, restore and ledger alarms",async t=>{
  const {sql,db,env}=database(t);
  const token="a".repeat(43);
  const context={db,env,request:new Request("https://fixture.example",{headers:{Cookie:"jswb3_user="+token}})};
  sql.exec(`INSERT INTO users(id,email,registration_method,created_at) VALUES
    (1,'one@example.test','email',1),(2,'two@example.test','email',1);
    WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n<121)
    INSERT INTO invitations(creator,recipient,buyer,seller,submission,terms,principal,payer,created_at)
      SELECT 1,2,1,2,n,'{}',50000000,'seller',1 FROM ids;
    UPDATE invitations SET accepted_at=unixepoch();`);
  sql.prepare("INSERT INTO sessions VALUES (?,'user',1,unixepoch()+600)").run(await digest(token));
  const book=id=>reserve(context,{id:String(id),network:"BEP20"});
  const alerts=[];
  const monitorEnv={...env,TRC20_TOKEN:env.BEP20_TOKEN,TRC20_ADDRESS:env.BEP20_ADDRESS,
    TRC20_RPC:"https://nile.example",TRC20_START_BLOCK:"1"};
  sql.prepare("INSERT INTO scan_progress VALUES ('TRC20',?,?,1,unixepoch())").run(env.BEP20_TOKEN,env.BEP20_ADDRESS);
  const check=()=>monitor(monitorEnv,0,(...args)=>alerts.push(args.join(" ")));
  await check();
  assert.deepEqual(alerts,["scan_stale BEP20"]);
  await assert.rejects(book(1),e=>e.message==="chain_unavailable"||e.code==="chain_unavailable");
  sql.prepare("INSERT INTO scan_progress VALUES ('BEP20',?,?,1,unixepoch())").run(env.BEP20_TOKEN,env.BEP20_ADDRESS);
  const times=[];
  for(let i=1;i<=120;i+=10) await Promise.all(Array.from({length:10},async(_,j)=>{
    const start=performance.now();
    await book(i+j);
    times.push(performance.now()-start);
  }));
  stats("reserve",times);
  await Promise.all([book(1),book(1)]);
  assert.equal(sql.prepare("SELECT count(distinct payable_amount) n FROM orders").get().n,120);
  sql.exec("UPDATE users SET frozen=1 WHERE id=1");
  await assert.rejects(book(121));
  sql.exec("UPDATE users SET frozen=0 WHERE id=1; DELETE FROM sessions");
  await assert.rejects(book(121));
  sql.exec(`UPDATE orders SET state='paid',paid_at=unixepoch() WHERE id=1;
    INSERT INTO settlements SELECT id,'confirmed',unixepoch(),seller,45000000,payable_amount-45000000 FROM orders WHERE id=1`);
  alerts.length=0;
  await check();
  assert.deepEqual(alerts,[]);
  const dir=mkdtempSync(tmpdir()+"/release-");
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const snapshot=d=>["funds","orders","settlements","trade_activity","scan_progress"].map(table=>d.prepare("SELECT * FROM "+table+" ORDER BY 1").all());
  const before=snapshot(sql);
  sql.prepare("VACUUM INTO ?").run(dir+"/backup");
  sql.exec("BEGIN; UPDATE settlements SET revenue=0; ROLLBACK");
  assert.deepEqual(snapshot(sql),before);
  // Simulate a committed operation after the checkpoint, then replay twice.
  const posted=Math.floor(Date.now()/1000);
  const replay=d=>{
    d.exec("BEGIN IMMEDIATE");
    d.prepare("UPDATE orders SET state='paid',paid_at=? WHERE id=2 AND state='pay'").run(posted);
    const result=d.prepare(`INSERT INTO settlements
      SELECT id,'confirmed',?,seller,45000000,payable_amount-45000000 FROM orders
      WHERE id=2 AND state='paid' AND NOT EXISTS(SELECT 1 FROM settlements WHERE order_id=2)`).run(posted);
    d.exec("COMMIT");
    return result.changes;
  };
  assert.equal(replay(sql),1);
  const start=performance.now();
  copyFileSync(dir+"/backup",dir+"/restore");
  const copy=new DatabaseSync(dir+"/restore");
  try {
    assert.equal(copy.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
    assert.deepEqual(copy.prepare("PRAGMA foreign_key_check").all(),[]);
    assert.deepEqual(snapshot(copy),before);
    assert.equal(sql.prepare("SELECT count(*) n FROM settlements").get().n-
      copy.prepare("SELECT count(*) n FROM settlements").get().n,1);
    assert.equal(replay(copy),1);
    assert.equal(replay(copy),0);
    assert.deepEqual(snapshot(copy).slice(0,3),snapshot(sql).slice(0,3));
    for(const table of ["trade_activity","order_mail"]){
      const count=d=>d.prepare("SELECT count(*) n FROM "+table).get().n;
      assert.equal(count(copy),count(sql));
    }
    assert.deepEqual(copy.prepare("PRAGMA foreign_key_check").all(),[]);
    console.log("restore replay and verify ms",(performance.now()-start).toFixed(2));
  } finally {copy.close();}
  sql.exec("UPDATE settlements SET beneficiary=1 WHERE order_id=1");
  await check();
  assert.deepEqual(alerts,["settlement_mismatch"]);
  alerts.length=0;
  sql.exec(`UPDATE settlements SET beneficiary=2,revenue=revenue+1;
    CREATE TEMP TABLE withdrawal_events(withdrawal,status,tx);
    INSERT INTO withdrawal_events VALUES(1,'paid','sample'),(1,'paid','sample')`);
  await check();
  assert.deepEqual(alerts,["settlement_mismatch","payout_audit_orphan","duplicate_payout"]);
  alerts.length=0;
  sql.exec(`CREATE TEMP TABLE withdrawals(id,status,tx);
    INSERT INTO withdrawals VALUES(2,'paid','other')`);
  await check();
  assert.ok(alerts.includes("payout_audit_missing"));
});

test("BSC backlog survives rate limiting and resumes from last coverage",async t=>{
  const {sql,env}=database(t);
  let limited=true;
  const logs=[];
  t.mock.method(console,"error",(...args)=>logs.push(args));
  t.mock.method(globalThis,"fetch",async(_,init)=>{
    const {method,params}=JSON.parse(init.body);
    if(method==="eth_getLogs"&&limited) return new Response(null,{status:429});
    const result={eth_chainId:"0x61",eth_call:"0x12",eth_blockNumber:"0x10000",eth_getLogs:[],
      eth_getBlockByNumber:{number:params[0]==="finalized"?"0x10000":params[0],timestamp:"0x100"}}[method];
    return Response.json({id:1,jsonrpc:"2.0",result});
  });
  await scanAll(env);
  assert.equal(sql.prepare("SELECT count(*) n FROM scan_progress").get().n,0);
  limited=false;
  const times=[];
  for(let i=0;i<34;i++){
    const start=performance.now();
    await scanAll(env);
    times.push(performance.now()-start);
  }
  assert.equal(logs.length,1,JSON.stringify(logs[1]));
  assert.equal(sql.prepare("SELECT height FROM scan_progress").get().height,65536);
  stats("scan",times);
});

test("monitor isolates unavailable checks and redacts storage errors",async t=>{
  const {env,sql}=database(t);
  const alerts=[];
  const report=(...args)=>alerts.push(args.join(" "));
  sql.exec("DROP TABLE scan_progress; DROP VIEW funds");
  await monitor(env,60000,report);
  assert.deepEqual(alerts,["monitor_unavailable BEP20","scan_unconfigured TRC20"]);
  alerts.length=0;
  sql.exec(`CREATE TEMP TABLE withdrawal_events(withdrawal,status,tx);
    INSERT INTO withdrawal_events VALUES(1,'paid','sample'),(1,'paid','sample')`);
  await monitor(env,0,report);
  assert.deepEqual(alerts,["monitor_unavailable BEP20","scan_unconfigured TRC20",
    "monitor_unavailable negative_balance","payout_audit_orphan","duplicate_payout"]);
});

test("dense BSC page resumes after mid-page failure without duplicating transfers",async t=>{
  const {sql,db,env}=database(t);
  const [config]=configurations(env);
  const word=n=>"0x"+BigInt(n).toString(16).padStart(64,"0");
  const logs=Array.from({length:100},(_,i)=>({
    transactionHash:word(1000+i),blockHash:word(7),blockNumber:"0x64",logIndex:"0x"+i.toString(16),
    topics:["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",word(1),word(config.address)],
    address:config.token,data:word(10n**18n)
  }));
  let fail=true;
  t.mock.method(globalThis,"fetch",async(_,init)=>{
    const {method,params}=JSON.parse(init.body);
    const log=logs.find(l=>l.transactionHash===params[0]);
    if(method==="eth_getTransactionReceipt" && fail && log===logs[50]) return new Response(null,{status:503});
    const result={eth_chainId:"0x61",eth_call:"0x12",eth_blockNumber:"0x64",eth_getLogs:logs,
      eth_getBlockByNumber:{number:"0x64",hash:word(7),timestamp:"0x100"},
      eth_getTransactionReceipt:{transactionHash:params[0],blockNumber:"0x64",blockHash:word(7),status:"0x1",logs:[log]}}[method];
    return Response.json({id:1,jsonrpc:"2.0",result});
  });
  const count=()=>sql.prepare("SELECT count(*) n FROM chain_events WHERE status='unassigned' AND final_micros=1000000").get().n;
  await assert.rejects(scan(db,config),/503/);
  assert.equal(count(),50);
  assert.equal(sql.prepare("SELECT count(*) n FROM scan_progress").get().n,0);
  fail=false;
  const times=[];
  for(let i=0;i<20;i++){
    const start=performance.now();
    await scan(db,config);
    times.push(performance.now()-start);
    assert.equal(count(),100);
  }
  assert.equal(sql.prepare("SELECT height FROM scan_progress").get().height,100);
  stats("dense scan",times);
});

test("monitor retains incidents across failed probes, replay and recovery",async t=>{
  const {env,sql}=database(t);
  const check=sql.prepare(readFileSync("scripts/staging-monitor.sql","utf8"));
  assert.equal(check.all().filter(r=>r.health==="unobserved").length,9);
  const tick=ms=>monitor(env,ms,()=>{});
  const history=()=>sql.prepare("SELECT incident,unavailable FROM monitor_transitions WHERE name='BEP20' ORDER BY id").all().map(Object.values);
  await tick(0);
  await tick(300000);
  assert.deepEqual(history(),[["scan_stale",0]]);
  sql.exec("ALTER TABLE scan_progress RENAME TO paused");
  await tick(600000);
  assert.deepEqual(history().at(-1),["scan_stale",1]);
  sql.exec("ALTER TABLE paused RENAME TO scan_progress");
  sql.prepare("INSERT INTO scan_progress VALUES ('BEP20',?,?,1,unixepoch())").run(env.BEP20_TOKEN,env.BEP20_ADDRESS);
  await tick(300000);
  assert.equal(history().length,2);
  await tick(900000);
  assert.deepEqual(history().at(-1),[null,0]);
  assert.equal(check.all().find(r=>r.name==="BEP20").health,"heartbeat_stale");
  assert.equal(check.all().find(r=>r.name==="negative_balance").scheduled,0);
  await tick(Date.now());
  assert.equal(check.all().find(r=>r.name==="BEP20").health,"ok");
  assert.equal(history().length,3);
  sql.exec("DROP TABLE monitor_state");
  const messages=[];
  await monitor(env,1200000,code=>messages.push(code));
  assert.ok(messages.includes("monitor_storage_unavailable"));
});

test("offline verification rejects damaged or inconsistent backups without editing them",async t=>{
  const {verifySnapshot}=await import("../scripts/verify-snapshot.mjs");
  const {writeFileSync}=await import("node:fs");
  const {sql}=database(t);
  const dir=mkdtempSync(tmpdir()+"/snapshot-");
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=dir+"/snapshot.sqlite";
  sql.prepare("VACUUM INTO ?").run(file);
  const bytes=readFileSync(file);
  assert.deepEqual(verifySnapshot(file).failures,[]);
  assert.deepEqual(readFileSync(file),bytes);
  writeFileSync(file,bytes.subarray(0,128));
  assert.throws(()=>verifySnapshot(file));
  writeFileSync(file,bytes);
  const broken=new DatabaseSync(file);
  broken.exec("PRAGMA foreign_keys=OFF; INSERT INTO settlements VALUES(999,'refund',1,888,1,0)");
  broken.close();
  assert.throws(()=>verifySnapshot(file),/foreign_keys/);
});

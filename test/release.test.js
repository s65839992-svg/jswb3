import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, readFileSync, readdirSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { digest } from "../apps/worker/auth/crypto.js";
import { reserve } from "../apps/orders/service.js";
import { scanAll } from "../apps/orders/chain.js";
import { monitor } from "../apps/orders/monitor.js";

function database(t) {
  const sql=new DatabaseSync(":memory:");
  t.after(()=>sql.close());
  for(const file of readdirSync("migrations").sort().filter(f=>f.endsWith(".sql")))
    sql.exec(readFileSync("migrations/"+file,"utf8"));
  const db={prepare(query){
    const s=sql.prepare(query);
    let args=[];
    return {bind(...values){args=values;return this;},
      first:()=>s.get(...(/\?1/.test(query)?[Object.fromEntries(args.map((v,i)=>[i+1,v]))]:args)),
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

test("0023 reservation contention, stale cursor, restore and ledger alarms",async t=>{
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
  const check=()=>monitor(env,0,(...args)=>alerts.push(args.join(" ")));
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
  const start=performance.now();
  copyFileSync(dir+"/backup",dir+"/restore");
  const copy=new DatabaseSync(dir+"/restore");
  try {
    assert.equal(copy.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
    assert.deepEqual(copy.prepare("PRAGMA foreign_key_check").all(),[]);
    assert.deepEqual(snapshot(copy),before);
    console.log("restore and verify ms",(performance.now()-start).toFixed(2));
  } finally {copy.close();}
  sql.exec(`UPDATE settlements SET revenue=revenue+1;
    CREATE TEMP TABLE withdrawal_events(withdrawal,status);
    INSERT INTO withdrawal_events VALUES(1,'paid'),(1,'paid')`);
  await check();
  assert.deepEqual(alerts,["settlement_mismatch","duplicate_payout"]);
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

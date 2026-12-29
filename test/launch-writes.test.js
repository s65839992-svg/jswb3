import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {Worker} from "node:worker_threads";
import {mkdtempSync,rmSync,readFileSync,readdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),"jswb3-pilot-"));
  const path=join(dir,"isolated.sqlite");
  const db=new DatabaseSync(path);
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  db.exec("PRAGMA journal_mode=WAL");
  for(const file of readdirSync("migrations").filter(f=>f.endsWith(".sql")).sort())
    db.exec(readFileSync("migrations/"+file,"utf8"));
  db.exec(`INSERT INTO admins(username,password_hash,totp_ciphertext,last_totp_step,role_id)
    VALUES('owner','fixture','fixture',1,1);
    WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n<21)
    INSERT INTO users(id,registration_method,created_at) SELECT n,'email',unixepoch() FROM ids;`);
  const roster=JSON.stringify(Array.from({length:20},(_,i)=>i+1));
  const policy=(stage,stops=[],trc=0)=>db.prepare(`INSERT INTO launch_history(revision,actor,reason,stage,members,trc,stopped)
    SELECT revision+1,1,'fixture',?,?,?,? FROM launch_current`).run(stage,stage==="S2"?roster:"[]",trc,JSON.stringify(stops));
  const invite=(id,buyer=1,seller=2,amount=500000000)=>db.prepare(`INSERT INTO invitations
    (id,creator,recipient,buyer,seller,submission,terms,principal,payer,created_at)
    VALUES(?1,?2,?3,?2,?3,?1,'{"kind":"app"}',?4,'seller',unixepoch())`).run({1:id,2:buyer,3:seller,4:amount});
  const accept=id=>db.prepare(acceptSql).run(id);
  const count=table=>db.prepare("SELECT count(*) AS n FROM "+table).get().n;
  return {db,path,policy,invite,accept,count};
}
const acceptSql="UPDATE invitations SET accepted_at=unixepoch() WHERE id=? AND accepted_at IS NULL";
const withdrawSql=`INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount)
  VALUES(1,?,'BEP20','token','source','target',500000000) ON CONFLICT(applicant,submission) DO NOTHING`;

test("0027 stages, frozen identities, network switches and atomic reprice rollback",t=>{
  const {db,policy,invite,accept,count}=fixture(t);
  policy("S0");
  assert.throws(()=>db.exec("INSERT INTO users(registration_method,created_at) VALUES('email',1)"),/launch_paused/);
  policy("S1");
  assert.throws(()=>invite(1),/launch_paused/);
  const publish=kind=>db.prepare(`INSERT INTO listings(owner_id,owner_email,owner_name,submission_key,kind,title,channel,contact,details,created_at,updated_at)
    VALUES(1,'demo@example.test','demo','one',?,'demo','test','demo','{}',1,1)`).run(kind);
  assert.throws(()=>publish("buy-account"),/launch_paused/);
  publish("buy-app");
  policy("S2");
  assert.throws(()=>invite(1,1,21),/launch_paused/);
  invite(1);
  db.exec("UPDATE users SET frozen=1 WHERE id=2");
  assert.throws(()=>accept(1),/launch_paused/);
  assert.equal(count("orders"),0);
  db.exec("UPDATE users SET frozen=0 WHERE id=2");
  accept(1);
  assert.equal(count("launch_usage"),1);
  assert.throws(()=>db.exec("UPDATE orders SET original_amount=500000001"),/launch_limit/);
  assert.throws(()=>db.exec("UPDATE orders SET network='TRC20'"),/launch_paused/);
  policy("S2",["BEP20"],1);
  assert.throws(()=>db.exec("UPDATE orders SET network='BEP20'"),/launch_paused/);
  db.exec("UPDATE orders SET network='TRC20',original_amount=450000000");
  assert.equal(db.prepare("SELECT amount FROM launch_usage").get().amount,450000000);
  assert.throws(()=>db.exec("DELETE FROM launch_history"),/launch_locked/);
});

async function contend(path,sql,ids){
  const signal=new SharedArrayBuffer(4),barrier=new Int32Array(signal);
  let ready=0;
  return Promise.all(ids.map(id=>new Promise((resolve,reject)=>{
    const worker=new Worker(`
      const {workerData:d,parentPort}=require("node:worker_threads");
      const db=new (require("node:sqlite").DatabaseSync)(d.path,{timeout:5000});
      const statement=db.prepare(d.sql);
      parentPort.postMessage("ready");
      Atomics.wait(new Int32Array(d.signal),0,0,10000);
      try{parentPort.postMessage(statement.run(d.id).changes);}
      catch(e){parentPort.postMessage(e.message);}
      finally{db.close();}
    `,{eval:true,workerData:{path,sql,id,signal}});
    worker.on("error",reject);
    worker.on("message",value=>{
      if(value!=="ready") return resolve(value);
      if(++ready===ids.length){Atomics.store(barrier,0,1);Atomics.notify(barrier,0);}
    });
  })));
}
test("0027 competing independent connections share buyer and seller limits",async t=>{
  const {path,policy,invite,accept,count,db}=fixture(t);
  policy("S2");
  invite(1);accept(1);
  for(let i=2;i<=7;i++) invite(i,i%2?1:i+1,i%2?i+1:1);
  const results=await contend(path,acceptSql,[2,3,4,5,6,7]);
  assert.deepEqual(results.sort(),[1,...Array(5).fill("launch_limit")]);
  assert.equal(count("orders"),2);
  assert.equal(count("launch_usage"),2);
  assert.equal(db.prepare("SELECT count(*) n FROM invitations WHERE accepted_at IS NULL").get().n,5);
});
test("0027 competing withdrawals, duplicate keys, release and stop keep reservations",async t=>{
  const {path,policy,db,count}=fixture(t);
  policy("S2");
  const apply=id=>db.prepare(withdrawSql).run(id);
  apply("first");
  assert.equal(apply("first").changes,0);
  const results=await contend(path,withdrawSql,["b","c","d","e"]);
  assert.deepEqual(results.sort(),[1,...Array(3).fill("launch_limit")]);
  assert.equal(count("withdrawal_events"),2);
  db.exec("UPDATE withdrawals SET status='released' WHERE id=1");
  assert.throws(()=>apply("again"),/launch_limit/);
  policy("S2",["payout","withdraw"]);
  assert.throws(()=>apply("paused"),/launch_paused/);
  assert.throws(()=>db.exec("UPDATE withdrawals SET status='processing' WHERE id=2"),/launch_paused/);
  assert.equal(count("withdrawals"),2);
});

test("0027 platform exposure survives day rollover, rejected accept can retry after closure",t=>{
  const {policy,invite,accept,db,count}=fixture(t);
  policy("S2");
  for(let day=0;day<2;day++){
    for(let i=1;i<=10;i++){
      const id=i+10*day;
      invite(id,2*i-1,2*i);accept(id);
    }
    if(day===0){
      invite(21,1,2,100000000);
      assert.throws(()=>accept(21),/launch_limit/);
    }
    // Move only the isolated reservations into an earlier UTC bucket.
    db.exec("UPDATE launch_usage SET day=day-1 WHERE day=unixepoch()/86400");
    if(day===1) break;
    db.exec("UPDATE launch_usage SET day=day-1");
  }
  assert.equal(count("orders"),20);
  assert.equal(db.prepare("SELECT total FROM launch_exposure").get().total,10000000000);
  assert.throws(()=>accept(21),/launch_limit/);
  assert.equal(count("launch_usage"),20);
  db.exec("UPDATE orders SET state='closed' WHERE id=1");
  accept(21);
  assert.equal(count("orders"),21);
});
test("0027 paused credit and timeout preserve evidence, manual follow-up remains available",t=>{
  const {policy,invite,accept,db,count}=fixture(t);
  policy("S2");
  invite(1);accept(1);
  db.exec("UPDATE orders SET state='pay',network='BEP20'");
  policy("S2",["credit","settle"]);
  const record=status=>db.prepare(`INSERT INTO chain_events(network,tx,event_index,block_height,block_time,token,address,amount,order_id,status)
    VALUES('BEP20','fixture',0,1,unixepoch(),'token','recipient','500000000',1,?)`).run(status);
  assert.throws(()=>record("credited"),/launch_paused/);
  record("pending");
  const finalize=()=>db.exec("UPDATE chain_events SET status='credited' WHERE status='pending'");
  assert.throws(finalize,/launch_paused/);
  assert.equal(db.prepare("SELECT state FROM orders").get().state,"pending");
  policy("S2",["settle"]);
  finalize();
  assert.equal(db.prepare("SELECT state FROM orders").get().state,"paid");
  const post=reason=>db.prepare("INSERT INTO settlements VALUES(1,?,unixepoch(),2,470000000,30000000)").run(reason);
  post("timeout");
  assert.equal(count("settlements"),0);
  post("confirmed");
  assert.equal(count("settlements"),1);
});

import {inspect} from "../scripts/staging-watchdog.mjs";
import {alertQueue} from "../scripts/staging-alerts.mjs";
import {readFeed} from "../scripts/staging-poller.mjs";

test("0028 stale, expired, revoked, self and duplicate decisions fail closed",t=>{
  const {db,policy}=fixture(t);
  db.exec(`INSERT INTO admins(username,password_hash,totp_ciphertext,last_totp_step,role_id)
    VALUES('reviewer','mock','mock',1,2);
    UPDATE admin_roles SET permissions='["launch.review"]' WHERE id=2;`);
  const propose=age=>db.prepare(`INSERT INTO launch_requests(base,applicant,requested,action,reason,stage,members,trc,stopped)
    SELECT revision,1,unixepoch()-?,'configure','test','S0','[]',0,'[]' FROM launch_current`).run(age).lastInsertRowid;
  const approve=(id,actor=2)=>db.prepare("INSERT INTO launch_decisions(request_id,reviewer,verdict,note) VALUES(?,?,'approve','sample')").run(id,actor);
  assert.throws(()=>approve(propose(1801)),/launch_changed/);
  const stale=propose(0);
  policy("sandbox",["order"]);
  assert.throws(()=>approve(stale),/launch_changed/);
  const id=propose(0);
  assert.throws(()=>approve(id,1),/launch_changed/);
  db.exec("UPDATE admins SET enabled=0 WHERE id=2");
  assert.throws(()=>approve(id),/launch_changed/);
  db.exec("UPDATE admins SET enabled=1 WHERE id=2");
  assert.throws(()=>db.exec("UPDATE launch_requests SET stage='S2'"),/launch_locked/);
  approve(id);
  assert.throws(()=>approve(id),/UNIQUE/);
  assert.equal(db.prepare("SELECT stage FROM launch_current").get().stage,"S0");
});

test("0028 monitor pages only fixed names, persists retry and detects unreviewed changes",async t=>{
  const {db,path,policy}=fixture(t);
  const sql=readFileSync("scripts/staging-launch-monitor.sql","utf8");
  const rows=()=>db.prepare(sql).all();
  let queue=alertQueue(path+".alerts","launch");
  t.after(()=>queue.close());
  assert.equal(queue.observe(rows(),1),true);
  assert.equal(queue.status().pending,0);
  db.exec(`INSERT INTO launch_requests(base,applicant,requested,action,reason,stage,members,trc,stopped)
    VALUES(0,1,unixepoch()-1250,'configure','private reason','S0','[]',0,'[]')`);
  queue.observe(rows(),2);
  policy("sandbox",["payout"]);
  queue.observe(rows(),3);
  policy("sandbox",[]);
  queue.observe(rows(),4);
  assert.equal(queue.status().pending,5);
  const url="https://fixture.invalid";
  await assert.rejects(queue.flush(url,async()=>Response.json({ack:"wrong"})));
  queue.close();
  queue=alertQueue(path+".alerts","launch");
  const events=[];
  await queue.flush(url,async(_,options)=>{
    const event=JSON.parse(options.body);
    events.push(event.name+"/"+event.health);
    assert.ok(!options.body.includes("private reason"));
    return Response.json({ack:event.key});
  });
  assert.equal(queue.status().pending,0);
  assert.deepEqual(events.sort(),["launch_hold/ok","launch_hold/open","launch_integrity/open","launch_review/ok","launch_review/open"]);
  const stale=await readFeed(Response.json(rows()),()=>Math.floor(Date.now()/1000)+181);
  assert.equal(stale[0].health,"heartbeat_stale");
  assert.equal(inspect(path+".alerts",5,"launch").feedUnavailable,false);
  assert.equal(inspect(path+".alerts",5,"ledger").feedUnavailable,true);
  assert.equal(queue.observe(stale.slice(1),5),false);
  assert.equal(inspect(path+".alerts",6,"launch").feedUnavailable,true);
});

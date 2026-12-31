import sharp from "sharp";
import {decodeImage} from "../candidate/s2/local-images.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {taskTag} from "../candidate/s2/operations.js";
import {estimate} from "../candidate/s2/user.js";
import {candidate} from "../scripts/build-s2-candidate.mjs";
import {sessionCookie,uid} from "../apps/worker/auth/http.js";
import {deliver,confirmDelivery} from "../apps/orders/fulfillment.js";
import {apply,handle,reconcile} from "../apps/finance/service.js";
import {depositAction,reconcileRefunds} from "../apps/finance/deposits.js";
import {scan,configurations} from "../apps/orders/chain.js";
import chain from "./fixtures/s2/chain.json" with {type:"json"};
import book from "./fixtures/s2/book.json" with {type:"json"};

const origin="https://s2.invalid", url=new URL("/admin/s2",origin);
const members=Array.from({length:20},(_,i)=>uid(i+1));
import {mockChain,profile,preflight} from "../scripts/s2-mock-chain.mjs";
const word=n=>"0x"+BigInt(n).toString(16).padStart(64,"0");
const token="0x"+"a".repeat(40),address="0x"+"b".repeat(40),customer="0x"+"c".repeat(40);
const payout="0x"+"e".repeat(40);
function threeSources(version,day){
  const data=structuredClone({chain,book,action:"close",version});
  data.chain.day=data.book.day=day;
  Object.assign(data.book.buckets,{available:"32500000",fees:"7500000",unsettled:"0"});
  const {height,chainId,tokenId,network,asset,decimals}=chain;
  data.business={day,height,chainId,tokenId,network,asset,decimals,complete:true,
    opening:{available:"0",frozen:"0",unsettled:"0",fees:"0"},
    orders:[{ref:"O1",event:"a_0",paid:"100000000",credit:"95000000",fee:"5000000",state:"settled",carried:false}],
    withdrawals:[{ref:"W1",event:"c_0",gross:"52500000",fee:"2500000",state:"paid",carried:false},
      {ref:"W2",gross:"10000000",fee:"2500000",state:"held",carried:false}]};
  return data;
}
async function setup(t,decoder=decodeImage,factor=null){
  const script=await candidate();
  const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script,d1Databases:["DB"],
    compatibilityDate:"2026-12-10",compatibilityFlags:["nodejs_compat"],bindings:{MODE:"isolated"},serviceBindings:{...(decoder?{IMAGES:decoder}:{}),...(factor?{FACTOR:factor}:{})},
    outboundService:()=>{throw Error("outbound request");}}));
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database("DB");
  const run=(sql,...args)=>db.prepare(sql).bind(...args).run();
  const one=(sql,...args)=>db.prepare(sql).bind(...args).first();
  for(const f of readdirSync("migrations").filter(f=>f.endsWith(".sql")).sort()){
    const sql=readFileSync("migrations/"+f,"utf8");
    const statements=sql.split(/(CREATE TRIGGER[\s\S]*?^END;)/gm).flatMap(s=>
      s.startsWith("CREATE TRIGGER")?[s]:s.split(";").map(x=>x.trim()).filter(Boolean));
    await db.batch(statements.map(s=>db.prepare(s)));
  }
  await run("INSERT INTO app_metadata VALUES('environment','s2-isolated')");
  await run("UPDATE admin_roles SET permissions='[\"launch.review\",\"finance.read\",\"withdrawals.review\"]' WHERE id=2");
  await run("INSERT INTO admin_roles(id,name,permissions) VALUES(93,'fixture sender','[\"finance.read\",\"withdrawals.manage\"]')");
  await run(`INSERT INTO admins(username,password_hash,totp_ciphertext,last_totp_step,role_id)
    VALUES('maker','mock','mock',1,1),('reviewer','mock','mock',1,2),('sender','mock','mock',1,93)`);
  await run(`WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n<21)
    INSERT INTO users(id,email,registration_method,created_at) SELECT n,n||'@example.test','email',unixepoch() FROM ids`);
  await run("INSERT INTO launch_history(revision,actor,reason,stage,members,trc,stopped) VALUES(1,1,'fixture','S1','[]',0,'[]')");
  const local=new DatabaseSync(":memory:");
  for(const f of readdirSync("migrations").filter(f=>f.endsWith(".sql")).sort())local.exec(readFileSync("migrations/"+f,"utf8"));
  local.exec("INSERT INTO app_metadata VALUES('environment','s2-isolated')");
  local.exec(readFileSync("candidate/s2/guards.sql","utf8"));
  const overlay=local.prepare("SELECT sql FROM sqlite_schema WHERE name GLOB 's2_*' ORDER BY rowid").all();
  local.close();
  // Pre-existing verified simulator bindings from before this overlay was installed.
  const at=overlay.findIndex(x=>x.sql.startsWith("CREATE TRIGGER s2_destination_guard "));
  assert.ok(at>0);
  await db.batch(overlay.slice(0,at).map(x=>db.prepare(x.sql)));
  for(const account of [1,2]){
    await run("INSERT INTO s2_challenges(id,account,session,alias,proof,created,consumed) VALUES(?,?,'','demo-A','',unixepoch()-90000,1)","seed"+account,account);
    await run("INSERT INTO s2_destinations(account,challenge,alias,created) VALUES(?,?,'demo-A',unixepoch()-90000)",account,"seed"+account);
  }
  await db.batch(overlay.slice(at).map(x=>db.prepare(x.sql)));
  await run("INSERT INTO s2_install SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'')");
  await run("INSERT INTO s2_terms(version,zh,en) VALUES(1,'仅限模拟，不得转账','Simulation only. No transfers.')");
  await run("INSERT INTO s2_acceptances(account,version,locale) SELECT id,1,'zh' FROM users");
  await run("INSERT INTO payout_wallets(network,token,address,preferred,creator) VALUES('BEP20',?,?,1,1)",token,payout);
  await run(`INSERT INTO admin_roles(id,name,permissions) VALUES(94,'fixture custody','["finance.read","s2.custody"]')`);
  for(const i of [6,7,8,9])await run("INSERT INTO admins(id,username,password_hash,totp_ciphertext,last_totp_step,role_id) VALUES(?,?,'mock','mock',1,94)",i,"keeper"+i);
  const cookies={};
  for(const i of [1,2,3,4,5])cookies[i]=(await sessionCookie({db,url},i>=4?"user":"admin",i>=4?6-i:i)).split(";")[0];
  for(const i of [6,7,8,9])cookies[i]=(await sessionCookie({db,url},"admin",i)).split(";")[0];
  const send=(i,body,path=url.href,source=origin)=>mf.dispatchFetch(path,{
    method:body?"POST":"GET",headers:{Cookie:cookies[i]||"",Origin:source,"Content-Type":"application/json"},
    body:body?JSON.stringify({expectedAdmin:uid(i,"A"),reason:"fixture",...body}):undefined});
  async function post(i,body,status=200){
    const r=await send(i,body),result=await r.json();
    assert.equal(r.status,status,JSON.stringify([body.action,result]));
    return result;
  }
  const decide=(id,status=200)=>post(2,{action:"decide",id,verdict:"approve"},status);
  const revision=async()=> (await one("SELECT revision FROM launch_current")).revision;
  const proposal=async(patch={},status=200)=>post(1,{action:"configure",stage:"S2",trc:false,members,approved:true,revision:await revision(),...patch},status);
  const change=async patch=>{const {id}=await proposal(patch);if(id)await decide(id);};
  const day=(await one("SELECT date('now','-1 day') AS day")).day;
  function close(version=1){
    const data=threeSources(version,day);
    data.chain.entries.forEach((e,i)=>e.time=Date.parse(day)/1000+i);
    return data;
  }
  const review=(id,status=200,verdict="approve")=>post(2,{action:"review",id,verdict},status);
  const ready=async()=>{await review((await post(1,close())).id);await change();};
  const env={DB:db,BEP20_RPC:"https://rpc.invalid",BEP20_ADDRESS:address,BEP20_TOKEN:token,BEP20_START_BLOCK:"90"};
  const ctx=i=>({env,db,url,request:new Request(url,{headers:{Cookie:cookies[i]}})});
  const epoch=async()=>(await one("SELECT current_epoch n FROM s2_epoch")).n;
  async function rotate(ids=[6,7,8]){
    const base=await epoch();
    const {id}=await post(1,{action:"rotate",epoch:base,members:ids.map(id=>({id,device:"D"+id}))});
    return post(2,{action:"activate",epoch:base,id});
  }
  async function vote(kind="withdrawal",id=1){
    const row=await one("SELECT * FROM s2_tasks WHERE kind=? AND id=?",kind,id);
    return {action:"attest",kind,id,tag:await taskTag(row),epoch:await epoch(),revision:await revision()};
  }
  return {mf,cookies,rotate,vote,db,run,one,send,post,decide,proposal,change,close,review,ready,env,ctx};
}

test("candidate bundle isolates the console, case revisions and independent approvals",async t=>{
  const {run,one,send,post,decide,proposal,change,close,review}=await setup(t);
  for(const path of ["https://jswb3.dev/admin/s2",origin+"/api/withdrawals",origin+"/my/orders"])
    assert.equal((await send(1,null,path)).status,404);
  assert.equal((await send(0)).status,401);
  assert.equal((await send(1,close(),url.href,"https://other.invalid")).status,403);
  await post(1,{...close(),expectedAdmin:"A00002"},409);
  await post(3,close(),403);
  await decide((await proposal()).id,409);
  await post(2,{action:"decide",id:1,verdict:"reject"});
  const dirty=close();dirty.book.buckets.fees="1";dirty.reason="<img src=x>";
  const first=await post(1,dirty);
  await review(first.id,409);
  const page=await (await send(2)).text();
  assert.match(page,/差异待修正/);assert.doesNotMatch(page,/<img src=x>/);
  await post(1,close(),409);
  const second=await post(1,close(2));
  await post(1,{action:"review",id:second.id,verdict:"approve"},403);
  await review(second.id,200,"reject");
  const third=await post(1,close(3));
  await review(second.id,409);
  await review(third.id);await review(third.id,409);
  await assert.rejects(run("DELETE FROM s2_closes"),/locked/);
  assert.match(await (await send(2,null,url.href+"?lang=en")).text(),/Review history/);
  await proposal({members:members.slice(1)},400);
  await proposal({trc:true},400);
  const draft=await proposal();
  await post(1,{action:"decide",id:draft.id,verdict:"approve"},403);
  await run("UPDATE users SET frozen=1 WHERE id=3");
  await decide(draft.id,409);
  await run("UPDATE users SET frozen=0 WHERE id=3");
  await decide(draft.id);await decide(draft.id,409);
  assert.equal((await one("SELECT stage FROM launch_current")).stage,"S2");
  await change({stage:"S1",members:[]});
  await assert.rejects(run("INSERT INTO launch_history(revision,actor,reason,stage,members,trc,stopped) SELECT revision+1,1,'direct','S2',?,0,'[]' FROM launch_current",JSON.stringify(members.map((_,i)=>i+1))),/candidate_denied/);
  await run("UPDATE app_metadata SET value='production' WHERE key='environment'");
  assert.equal((await send(1)).status,403);
});

function network(t,options){
  const adapter=mockChain(options);
  t.mock.method(globalThis,"fetch",adapter.read);
  return adapter.emit;
}
async function order(run,id){
  await run(`INSERT INTO invitations(id,creator,recipient,buyer,seller,submission,terms,principal,payer,created_at)
    VALUES(?,1,2,1,2,?,'{"kind":"app"}',100000000,'seller',unixepoch())`,id,String(id));
  await run("UPDATE invitations SET accepted_at=unixepoch() WHERE id=?",id);
}
test("roster rotation blocks new orders and repricing, preserves pending evidence and fulfillment",async t=>{
  const {run,one,ready,change,env,ctx}=await setup(t);
  await ready();
  const receipt=network(t);
  await order(run,1);await order(run,2);
  await run("UPDATE orders SET state='pay',network='BEP20',token=?,address=?,starts_at=unixepoch(),coupon_discount=0,payable_amount=original_amount WHERE id=1",token,address);
  const rotated=[...members.slice(1),uid(21)];
  await change({members:rotated});
  await assert.rejects(order(run,3),/launch_paused/);
  await assert.rejects(run("UPDATE orders SET original_amount=99000000 WHERE id=2"),/launch_paused/);
  assert.equal((await one("SELECT handling FROM s2_legacy WHERE id=2")).handling,"hold");
  assert.equal((await one("SELECT handling FROM s2_legacy WHERE id=1")).handling,"trace");
  receipt(201,100000000);
  await scan(env.DB,configurations(env)[0]);
  assert.equal((await one("SELECT handling FROM s2_legacy WHERE id=1")).handling,"fulfillment");
  await deliver(ctx(4),{id:"1",proof:"fixture after removal"});
  await confirmDelivery(ctx(5),{id:"1"});
  assert.equal((await one("SELECT count(*) n FROM settlements")).n,1);
  assert.equal((await one("SELECT count(*) n FROM launch_usage")).n,2);
});

test("BEP20 mock receipts, reserved withdrawal, timeout evidence and original-route refund through payout holds",async t=>{
  const {run,one,ready,change,env,ctx,proposal,decide,post,rotate,vote}=await setup(t);
  await ready();
  const receipt=network(t);
  const scanNow=()=>scan(env.DB,configurations(env)[0]);
  await order(run,1);
  await run("UPDATE orders SET state='pay',network='BEP20',token=?,address=?,starts_at=unixepoch(),coupon_discount=0,payable_amount=original_amount WHERE id=1",token,address);
  receipt(301,100000000);
  const wrong=receipt(302,41234567);
  await scanNow();await scanNow();
  assert.equal((await one("SELECT count(*) n FROM chain_events WHERE status='credited'")).n,1);
  assert.equal((await one("SELECT state FROM orders WHERE id=1")).state,"paid");
  await deliver(ctx(4),{id:"1",proof:"fixture delivery"});
  await confirmDelivery(ctx(5),{id:"1"});
  await assert.rejects(confirmDelivery(ctx(5),{id:"1"}),/match_state/);
  const funds=()=>one("SELECT available,reserved,withdrawn FROM funds WHERE id=2");
  assert.equal((await funds()).available,70000000);
  const body={amount:"20",network:"BEP20",recipient:customer,submission:"x".repeat(22)};
  await apply(ctx(4),body);await apply(ctx(4),body);
  assert.equal((await funds()).reserved,20000000);
  const act=(i,action,extra={})=>handle(ctx(i),{expectedAdmin:uid(i,"A"),id:"1",action,...extra});
  await act(2,"approve");
  await rotate();
  const consent=await vote();
  await post(6,consent);
  await assert.rejects(act(3,"claim"),/custody_conflict/);
  await post(7,consent);
  await act(3,"claim");
  const stop=()=>change({action:"stop",operations:["payout"]});
  const resume=()=>proposal({action:"resume",operations:["payout"],reconciled:true});
  await stop();
  await run("UPDATE withdrawals SET started=unixepoch()-1801 WHERE id=1");
  await reconcile(env);
  assert.equal((await one("SELECT state FROM s2_inflight")).state,"checking");
  await post(1,{action:"sample"});
  assert.equal((await one("SELECT active FROM s2_alert_state WHERE code='payout_unknown'")).active,1);
  const restart=await resume();
  await decide(restart.id,409);
  assert.equal((await funds()).reserved,20000000);
  await assert.rejects(act(3,"claim"),/withdraw_conflict/);
  await act(3,"register",{tx:receipt(303,17500000,true)});
  await reconcile(env);await reconcile(env);
  assert.deepEqual(await funds(),{available:50000000,reserved:0,withdrawn:20000000});
  await post(1,{action:"sample"});
  assert.equal((await one("SELECT active FROM s2_alert_state WHERE code='payout_unknown'")).active,0);
  await post(2,{action:"decide",id:restart.id,verdict:"reject"});
  await decide((await resume()).id);
  await run("INSERT INTO payment_reviews VALUES('BEP20',?,1,2,unixepoch(),'fixture')",wrong);
  const ref=String((await one("SELECT rowid AS n FROM chain_events WHERE tx=?",wrong)).n);
  const refund=(i,action,extra={})=>depositAction(ctx(i),{id:"1",action,ref,previous:"0",index:"1",
    tx:wrong,expectedAdmin:uid(i,"A"),reason:"fixture",kind:"refund",verified:"yes",...extra});
  await refund(2,"request");await refund(1,"approve");
  await stop();
  await assert.rejects(refund(3,"claim"),/payout_hold|launch_paused|custody_conflict/);
  await decide((await resume()).id);
  const refundVote=await vote("refund");
  await post(6,refundVote);await post(8,refundVote);
  await refund(3,"claim");await stop();
  await run("UPDATE deposit_actions SET started=unixepoch()-1801");
  await reconcileRefunds(env);
  assert.equal((await one("SELECT state FROM s2_inflight WHERE kind='refund'")).state,"checking");
  await refund(3,"register",{hash:receipt(304,41234567,true)});
  await reconcileRefunds(env);await reconcileRefunds(env);
  assert.equal((await one("SELECT count(*) n FROM deposit_history WHERE state='refunded'")).n,1);
  assert.equal((await one("SELECT count(*) n FROM s2_inflight")).n,0);
  assert.equal((await funds()).available,50000000);
  const paidDay=(await one("SELECT date(occurred,'unixepoch') day FROM withdrawal_events WHERE status='paid'")).day;
  const reported=(await dailyReport(env.DB,paidDay)).metrics;
  assert.equal(reported.grossWithdrawal,"20000000");
  assert.equal(reported.netWithdrawal,"17500000");
  assert.equal(reported.withdrawalFee,"2500000");
  const returnDay=(await one("SELECT date(posted,'unixepoch') day FROM deposit_actions WHERE state='refunded'")).day;
  assert.equal((await dailyReport(env.DB,returnDay)).metrics.chainRefund,"41234567");
  await decide((await resume()).id);
});

test("a late discrepancy locks new spending until corrected, reviewed and resumed",async t=>{
  const {ready,run,one,post,close,review,proposal,decide,change}=await setup(t);
  await ready();
  await order(run,1);
  await change({action:"stop",operations:["payout"]});
  const pending=await proposal({action:"resume",operations:["payout"],reconciled:true});
  await post(1,close(2),409);
  const dirty=close(2);
  dirty.chain.entries[0].raw="1";
  await post(1,dirty);
  await decide(pending.id,409);
  await assert.rejects(order(run,2),/reconciliation_hold/);
  await assert.rejects(run("UPDATE orders SET original_amount=99999999 WHERE id=1"),/reconciliation_hold/);
  await assert.rejects(run("INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount) VALUES(1,'hold','BEP20','t','a',?,5000000)",customer),/reconciliation_hold/);
  const other=close(3);
  other.chain.height=other.book.height=other.business.height="102";
  await post(1,other,409);
  const fixed=await post(1,close(3));
  await decide(pending.id,409);
  await review(fixed.id);
  await decide(pending.id);
  assert.equal((await one("SELECT stopped FROM launch_current")).stopped,"[]");
  await order(run,3);
  const stale=await proposal();
  await change({action:"stop",operations:["order"]});
  await decide(stale.id,409);
  await run(`INSERT INTO launch_requests(base,applicant,requested,action,reason,stage,members,trc,stopped)
    SELECT revision,1,unixepoch()-1801,'configure','expired','S1','[]',0,stopped FROM launch_current`);
  await decide((await one("SELECT max(id) n FROM launch_requests")).n,409);
});

import {checkOverlay} from "../scripts/check-s2-overlay.mjs";
test("production-shaped DB rejects the isolated overlay and transaction rollback retains S1 guards",()=>{
  const result=checkOverlay();
  assert.equal(result.releaseApproved,false);
  assert.equal(result.overlayRollback,true);
  assert.deepEqual(result.publicRoutes,[]);
});

test("S2 personal preview restricts identities, hides destinations and estimates exact fees without writes",async t=>{
  const {send,ready,run,one,change}=await setup(t);
  const path=origin+"/s2/account";
  assert.equal((await send(5,null,path)).status,403);
  await ready();
  await order(run,1);
  await run("UPDATE orders SET state='pay',network='BEP20',token=?,address=?,starts_at=unixepoch(),coupon_discount=0,payable_amount=original_amount WHERE id=1",token,address);
  const html=await (await send(5,null,path)).text();
  assert.match(html,/私底下交易/);
  assert.match(html,/买方/);
  assert.match(html,/100\.000000 USDT/);
  assert.doesNotMatch(html,/0x[a-f0-9]{40}|<form|fetch\(/);
  assert.match(await (await send(4,null,path+"?lang=en")).text(),/Seller/);
  assert.equal((await send(0,null,path)).status,401);
  assert.equal((await send(5,{},path)).status,405);
  assert.equal((await send(5,null,"https://jswb3.dev/s2/account")).status,404);
  assert.equal(estimate("2.500001",2500000,500000000,false),"预计到账 0.000001 USDT");
  for(const n of ["2.50","500.000001","01","1e2","9.0000001","-5"])assert.match(estimate(n,2500000,500000000,true),/Check/);
  await change({members:[...members.slice(1),uid(21)]});
  assert.equal((await send(5,null,path)).status,403);
  assert.equal((await one("SELECT count(*) n FROM withdrawals")).n,0);
});

test("audit pages are ordered, redacted CSV is role restricted and client data cannot inject a cell",async t=>{
  const {post,close,review,send}=await setup(t);
  for(let version=1;version<=21;version++){
    const data=close(version);
    data.reason="=1+123456";
    if(version<=20)data.book.buckets.available="1";
    const {id}=await post(1,data);
    if(version===21)await review(id);
  }
  const page=await send(1,null,url.href+"?history=2&lang=en");
  assert.equal(page.status,200);
  const html=await page.text();
  assert.match(html,/Previous/);assert.match(html,/Audit trail/);
  assert.equal((await send(1,null,url.href+"?audit=-1")).status,400);
  assert.equal((await send(3,null,url.href+"?export=csv")).status,403);
  const response=await send(2,null,url.href+"?export=csv");
  assert.equal(response.status,200);
  assert.match(response.headers.get("content-type"),/csv/);
  const csv=await response.text();
  assert.equal(csv.trim().split("\r\n").length,22);
  assert.doesNotMatch(csv,/123456|custodians|@example|0x[a-f0-9]{40}/);
  assert.match(csv,/classification_difference/);
});

async function approved(run){
  await run("INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount) VALUES(1,'synthetic','BEP20',?,?,?,20000000)",token,address,customer);
  await run("UPDATE withdrawals SET status='approved',operator=2 WHERE id=1");
}
test("custody quorum survives races but not role loss, revocation, rotation, expiry or recipient changes",async t=>{
  const {ready,rotate,run,one,send,post,vote,cookies,db}=await setup(t);
  await ready();await fundBuyer(run,send,post);await approved(run);
  const claim=()=>run("UPDATE withdrawals SET status='processing',handler=3,suggested=?,started=unixepoch() WHERE id=1 AND status='approved'",payout);
  await assert.rejects(claim(),/custody_conflict/);
  await post(1,{action:"rotate",epoch:0,members:[6,7,8].map(id=>({id,device:"D"}))},400);
  await rotate();
  const first=await vote();
  const responses=await Promise.all(Array.from({length:8},()=>send(6,first)));
  assert.equal(responses.filter(r=>r.status===200).length,1);
  assert.equal(responses.filter(r=>r.status===409).length,7);
  await post(3,first,403);
  await post(7,first);
  await run("UPDATE admins SET enabled=0 WHERE id=8");
  await assert.rejects(claim(),/custody_conflict/);
  await run("UPDATE admins SET enabled=1 WHERE id=8");
  assert.equal((await send(8)).status,401);
  cookies[8]=(await sessionCookie({db,url},"admin",8)).split(";")[0];
  await assert.rejects(claim(),/custody_conflict/);
  await post(1,{action:"revoke",epoch:1,id:6});
  await assert.rejects(claim(),/custody_conflict/);
  await post(7,first,409);
  const prior=await post(1,{action:"rotate",epoch:2,members:[6,7,8].map(id=>({id,device:"D"+id}))});
  await post(2,{action:"activate",id:prior.id,epoch:2},409);
  await rotate([7,8,9]);
  await post(6,await vote(),409);
  await post(7,first,409);
  const fresh=await vote();
  await post(7,fresh);
  await run("UPDATE withdrawals SET recipient=? WHERE id=1","0x"+"f".repeat(40));
  await post(8,fresh,409);
  await assert.rejects(claim(),/custody_conflict/);
  await run("UPDATE withdrawals SET recipient=? WHERE id=1",customer);
  await post(8,fresh,409);
  assert.equal((await one("SELECT count(*) n FROM s2_valid_votes")).n,0);
  await run(`INSERT INTO s2_rosters(base,maker,members,reason,created)
    SELECT 3,1,members,'expired',unixepoch()-1801 FROM s2_rosters ORDER BY id DESC LIMIT 1`);
  const expired=(await one("SELECT max(id) id FROM s2_rosters")).id;
  await post(2,{action:"activate",epoch:3,id:expired},409);
  const changed=await vote();
  await post(7,changed);
  await post(8,changed);
  await assert.rejects(claim(),/custody_conflict/);
  const flag=await one("SELECT changed,generation FROM s2_high WHERE id=1");
  assert.equal(flag.changed,1);
  await post(1,{action:"clearRisk",id:1,version:flag.generation});
  await assert.rejects(run("DELETE FROM s2_votes"),/locked/);
  const attempts=await Promise.all(Array.from({length:8},claim));
  assert.equal(attempts.filter(r=>r.meta.changes>0).length,1);
  assert.equal((await one("SELECT count(*) n FROM withdrawal_events WHERE status='processing'")).n,1);
});

test("alert transitions are deduplicated across concurrent polls and retain evidence after recovery",async t=>{
  const {post,send,one,run,ready,rotate}=await setup(t);
  const sample={action:"sample"};
  await post(3,sample,403);
  const polls=await Promise.all([post(1,sample),post(1,sample)]);
  assert.equal(polls[0].changes+polls[1].changes,3);
  await ready();await rotate();
  await run("INSERT INTO scan_progress VALUES('BEP20',?,?,100,unixepoch())",token,address);
  assert.equal((await post(1,sample)).changes,3);
  await run("INSERT INTO chain_events(network,tx,event_index,block_height,block_time,token,address,amount,status) VALUES('BEP20','demo',0,99,unixepoch(),?,?,'7','pending')",token,address);
  await run("UPDATE scan_progress SET covered_at=unixepoch()-901");
  assert.equal((await post(1,sample)).changes,2);
  assert.equal((await post(1,sample)).changes,0);
  await run("UPDATE chain_events SET status='unassigned'");
  await run("UPDATE scan_progress SET covered_at=unixepoch()");
  assert.equal((await post(1,sample)).changes,2);
  assert.equal((await one("SELECT count(*) n FROM s2_alert_state WHERE active=1")).n,0);
  assert.match(await (await send(1)).text(),/scan_gap/);
  await assert.rejects(run("DELETE FROM s2_alerts"),/locked/);
});

test("independent range detects wholly missing logs and holds alert until exact backfill",async t=>{
  const {ready,run,post,one}=await setup(t);
  await ready();
  await run("INSERT INTO scan_progress VALUES('BEP20',?,?,100,unixepoch())",token,address);
  const check={action:"compare",token,destination:address,low:91,high:100,
    expected:[{tx:word(88),height:99,index:1,raw:"1000000000000000000"}]};
  await post(1,{...check,high:101},409);
  await post(1,{...check,expected:[...check.expected,...check.expected]},400);
  await post(1,check);
  await post(1,{action:"sample"});
  const gap=()=>one("SELECT active FROM s2_alert_state WHERE code='scan_gap'");
  assert.equal((await gap()).active,1);
  await run("INSERT INTO chain_events(network,tx,event_index,block_height,block_time,token,address,amount,status) VALUES('BEP20',?,1,99,unixepoch(),?,?,'1','unassigned')",word(88),token,address);
  assert.equal((await post(1,{action:"sample"})).changes,0);
  await run("UPDATE chain_events SET amount=? WHERE tx=?",check.expected[0].raw,word(88));
  await post(1,{action:"sample"});
  assert.equal((await gap()).active,0);
  assert.equal((await one("SELECT count(*) n FROM s2_alerts WHERE code='scan_gap'")).n,2);
});

import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

test("restart retains alert transitions, rolls back partial recovery and avoids duplicate alerts",t=>{
  const dir=mkdtempSync(join(tmpdir(),"jswb3-r3-"));
  const path=join(dir,"isolated.sqlite");
  let db=new DatabaseSync(path);
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  db.exec("PRAGMA journal_mode=WAL");
  for(const file of readdirSync("migrations").filter(n=>n.endsWith(".sql")).sort())
    db.exec(readFileSync("migrations/"+file,"utf8"));
  db.exec("INSERT INTO app_metadata VALUES('environment','s2-isolated')");
  db.exec(readFileSync("candidate/s2/guards.sql","utf8"));
  db.exec("INSERT INTO admins(username,password_hash,totp_ciphertext,last_totp_step,role_id) VALUES('tester','mock','mock',1,1)");
  const poll="INSERT INTO s2_alerts(code,active,actor) SELECT code,active,1 FROM s2_alert_changes";
  db.exec(poll);
  const count=()=>db.prepare("SELECT count(*) n FROM s2_alerts").get().n;
  const first=count();
  db.exec("BEGIN; INSERT INTO scan_progress VALUES('BEP20','t','d',100,unixepoch());"+poll);
  assert.equal(count(),first+1);
  db.close();db=new DatabaseSync(path);
  db.exec(poll);
  assert.equal(count(),first);
  db.exec("INSERT INTO scan_progress VALUES('BEP20','t','d',100,unixepoch());"+poll);
  db.close();db=new DatabaseSync(path);
  db.exec(poll);
  assert.equal(count(),first+1);
  assert.equal(db.prepare("SELECT active FROM s2_alert_state WHERE code='scan_stale'").get().active,0);
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
});

test("listing and demand warnings escape user data, hide contact and reject hidden items",async t=>{
  const {run,ready,send}=await setup(t);
  await ready();
  for(const [i,kind] of ["buy-app","sell-app"].entries()){
    await run(`INSERT INTO listings(owner_id,owner_email,owner_name,submission_key,kind,title,channel,contact,details,created_at,updated_at)
      VALUES(1,'private@example.test','fixture',?,?,'<script>demo</script>','demo','hidden-contact','{}',unixepoch(),unixepoch())`,String(i),kind);
    const link=origin+"/s2/account?listing="+(i+1);
    const html=await (await send(4,null,link)).text();
    assert.ok(html.includes(i?"商品":"需求"));
    assert.equal(html.split("私底下交易").length,3);
    assert.doesNotMatch(html,/<script>demo|private@example|hidden-contact/);
    await run("UPDATE listings SET status='hidden' WHERE id=?",i+1);
    assert.equal((await send(4,null,link)).status,404);
  }
});

import {dailyReport} from "../candidate/s2/report.js";
import {tick,startSampler} from "../candidate/s2/monitor.js";

test("round 4 joint drill: scanned BEP20, delivery, arbitration, fresh cycle, refund and UTC report",async t=>{
  const {db,env,ready,run,one,send,post}=await setup(t);
  await ready();
  const emit=network(t);
  const today=(await one("SELECT date('now') day")).day;
  const api=async(i,action,cycle=0,status=200,more={})=>{
    const res=await send(i,{expectedUser:uid(6-i),id:"1",action,cycle,reason:"<b>fixture</b>",...more},origin+"/s2/aftercare");
    assert.equal(res.status,status,JSON.stringify([action,await res.text()]));
  };
  const arbitrate=(id,decision,status=200,i=1)=>post(i,{action:"arbitrate",decision,id},status);
  await order(run,1);
  await run("UPDATE orders SET state='pay',network='BEP20',token=?,address=?,starts_at=unixepoch()-10,coupon_discount=0,payable_amount=original_amount WHERE id=1",token,address);
  emit(501,100000000);
  await scan(db,configurations(env)[0]);
  await api(5,"deliver",0,409);
  await api(4,"deliver",0,409,{expectedUser:uid(1)});
  await api(4,"deliver");
  const page=await (await send(5,null,origin+"/s2/account")).text();
  assert.match(page,/申请退款/);assert.match(page,/验收截止/);
  assert.doesNotMatch(page,/<b>fixture/);
  await api(5,"refund");
  await api(5,"refund",0,409);
  await api(5,"confirm",0,409);
  await arbitrate(1,"refund",403,2);
  await arbitrate(1,"redeliver");
  await arbitrate(1,"refund",409);
  await api(4,"deliver",0,409);
  await api(4,"deliver",1);
  await api(5,"confirm",0,409);
  assert.equal((await one("SELECT review_until-submitted span FROM deliveries")).span,86400);
  await api(5,"refund",1);
  const race=await Promise.all([1,2].map(()=>send(1,{action:"arbitrate",decision:"refund",id:2})));
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
  await api(5,"confirm",1,409);
  assert.equal((await one("SELECT count(*) n FROM settlements")).n,1);
  assert.equal((await one("SELECT available FROM funds WHERE id=1")).available,100000000);
  const {metrics}=await dailyReport(db,today);
  assert.equal(metrics.buyerRefund,"100000000");
  assert.equal(metrics.refunds,1);
  assert.equal(metrics.revenuePlusFees,"0");
  assert.equal(metrics.casesDecided,2);
  assert.match(await (await send(5,null,origin+"/s2/account")).text(),/已退回买方余额/);
  const csv=await send(1,null,url.href+"?export=daily&day="+today);
  assert.equal(csv.status,200);
  assert.match(await csv.text(),/buyerRefund,USDT,100\.000000/);
  assert.equal((await send(3,null,url.href+"?export=daily")).status,403);
  assert.equal((await send(1,null,url.href+"?day=2026-02-30")).status,400);
});

test("warranty complaint preserves settlement and the fee report respects half-open UTC days",async t=>{
  const {db,ready,run,one,send,post}=await setup(t);
  await ready();await order(run,1);
  await run(`UPDATE orders SET state='paid',terms='{"kind":"app","warrantyDays":7}',paid_at=unixepoch(),
    coupon_discount=100000,payable_amount=original_amount-100000 WHERE id=1`);
  async function act(i,action,status){
    const response=await send(i,{expectedUser:uid(6-i),id:"1",cycle:0,action},origin+"/s2/aftercare");
    assert.equal(response.status,status,await response.text());
  }
  await act(4,"deliver",200);await act(5,"confirm",200);
  await act(5,"refund",409);await act(5,"complaint",200);
  await post(1,{action:"arbitrate",id:1,decision:"refund"},409);
  await post(1,{action:"arbitrate",id:1,decision:"handled"});
  await act(5,"complaint",409);
  const day=(await one("SELECT date(posted,'unixepoch') d FROM settlements")).d;
  const {metrics}=await dailyReport(db,day);
  assert.equal(metrics.netRevenue,"29900000");
  assert.equal(metrics.contractFee,"30000000");
  assert.equal(metrics.sellerCredit,"70000000");
  assert.equal(metrics.refunds,0);
  await run("UPDATE orders SET paid_at=unixepoch('2026-01-02')");
  assert.equal((await dailyReport(db,"2026-01-01")).metrics.payments,0);
  assert.equal((await dailyReport(db,"2026-01-02")).metrics.payments,1);
});

test("automatic sampling, lost ACK, per-signal ordering, retry exhaustion and recovery",async t=>{
  const {db,one,run,post}=await setup(t);
  const start=Math.floor(Date.now()/1000);
  const sent=[];
  const sink=async msg=>{
    sent.push(msg);
    assert.deepEqual(Object.keys(msg).sort(),["code","created","key","status"]);
    return {key:msg.code==="scan_stale"?"lost":msg.key,accepted:true};
  };
  const loop=startSampler(db,sink);
  t.after(()=>loop.stop());
  const first=await loop.first;
  loop.stop();
  assert.equal(first.accepted,2);
  assert.equal(first.retried,1);
  await run("INSERT INTO scan_progress VALUES('BEP20',?,?,100,unixepoch())",token,address);
  for(const delay of [32,94,216,458])await tick(db,sink,start+delay);
  const failed=await one("SELECT alert,attempts FROM s2_outbox WHERE failed IS NOT NULL");
  assert.equal(failed.attempts,5);
  assert.equal(sent.some(s=>s.status==="UP"),false);
  const retry={action:"retry",id:failed.alert};
  await post(3,retry,403);await post(1,retry);await post(1,retry,409);
  const recovered=[];
  const ok=async msg=>{recovered.push(msg);return {key:msg.key,accepted:true};};
  await tick(db,ok,start+460);
  assert.deepEqual(recovered.map(m=>m.status),["DOWN","UP"]);
  assert.equal(recovered[0].key,"s2-local-"+failed.alert);
  assert.equal((await one("SELECT count(*) n FROM s2_outbox WHERE accepted IS NULL")).n,0);
  await run("UPDATE app_metadata SET value='production' WHERE key='environment'");
  await assert.rejects(tick(db,ok),/isolated_only/);
});

test("expired outbox leases can be reclaimed but stale acknowledgements cannot overwrite the new lease",async t=>{
  const {db,run,one,ready,rotate}=await setup(t);
  await ready();await rotate();
  const start=Math.floor(Date.now()/1000);
  const seen=Promise.withResolvers(),late=Promise.withResolvers();
  const old=tick(db,async m=>{seen.resolve(m);return late.promise;},start);
  const msg=await seen.promise;
  const second=await tick(db,async m=>({key:m.key,accepted:true}),start+61);
  assert.equal(second.accepted,1);
  late.resolve({key:msg.key,accepted:false});
  assert.equal((await old).retried,0);
  assert.equal((await one("SELECT attempts FROM s2_outbox")).attempts,2);
  await run("UPDATE scan_progress SET covered_at=unixepoch()");
});

test("receiver timeout does not prevent unrelated delivery and a later tick recovers",async t=>{
  const {db,one}=await setup(t);
  const now=Math.floor(Date.now()/1000);
  const initial=await tick(db,m=>m.code==="scan_stale"?new Promise(()=>{}):{accepted:true,key:m.key},now,10);
  assert.equal(initial.retried,1);
  assert.equal(initial.accepted,2);
  assert.equal((await tick(db,m=>({accepted:true,key:m.key}),now+31)).accepted,1);
  assert.equal((await one("SELECT count(*) n FROM s2_outbox WHERE accepted IS NULL")).n,0);
});

test("overdue claim blocks delivery, refund preserves original buyer and the session cannot replay another account",async t=>{
  const {ready,run,send,one,post}=await setup(t);
  await ready();await order(run,1);
  await run(`UPDATE orders SET terms='{"kind":"app","deliverySeconds":60}',state='paid',
    paid_at=unixepoch()-120,coupon_discount=0,payable_amount=original_amount WHERE id=1`);
  const body={expectedUser:uid(1),action:"refund",id:"1",cycle:0};
  const path=origin+"/s2/aftercare";
  assert.equal((await send(5,body,path,"https://other.invalid")).status,403);
  assert.equal((await send(5,body,path)).status,200);
  assert.equal((await send(4,{...body,action:"deliver",expectedUser:uid(2)},path)).status,409);
  await post(1,{action:"arbitrate",id:1,decision:"redeliver"},409);
  await post(1,{action:"arbitrate",id:1,decision:"refund",reason:"internal-fixture-note"});
  const settlement=await one("SELECT reason,beneficiary,revenue FROM settlements");
  assert.deepEqual(settlement,{reason:"refund",beneficiary:1,revenue:0});
  assert.doesNotMatch(await (await send(5,null,origin+"/s2/account")).text(),/internal-fixture-note/);
});

test("automatic local sampler runs a second poll and stops without a remote scheduler",async t=>{
  const {ready,rotate,db,run}=await setup(t);
  await ready();await rotate();
  const recovered=Promise.withResolvers();
  const loop=startSampler(db,async event=>{
    if(event.status==="UP")recovered.resolve(event.code);
    return {key:event.key,accepted:true};
  },{interval:1000});
  t.after(()=>loop.stop());
  assert.equal((await loop.first).accepted,1);
  await run("INSERT INTO scan_progress VALUES('BEP20',?,?,100,unixepoch())",token,address);
  let timeout;
  try{
    assert.equal(await Promise.race([recovered.promise,new Promise(resolve=>{timeout=setTimeout(()=>resolve("missing"),6000);})]),"scan_stale");
  }finally{clearTimeout(timeout);loop.stop();}
});

test("removed buyer retains paid support and sealed evidence only",async t=>{
  const {mf,cookies,ready,run,send,change,one}=await setup(t);
  await ready();await order(run,1);
  await run(`UPDATE orders SET terms='{"kind":"app","deliverySeconds":60}',state='paid',
    paid_at=unixepoch()-120,coupon_discount=0,payable_amount=original_amount WHERE id=1`);
  await change({members:[...members.slice(1),uid(21)]});
  assert.equal((await send(5,null,origin+"/s2/account")).status,403);
  const page=await (await send(5,null,origin+"/s2/history")).text();
  assert.match(page,/申请退款/);assert.doesNotMatch(page,/提现试算|可用|id="amount"/);
  const batch=crypto.randomUUID(),bytes=new Uint8Array(await sharp({create:{width:500,height:500,channels:3,background:"red"}}).png({compressionLevel:0}).toBuffer());
  const attach=(cycle,i=5,data=bytes)=>mf.dispatchFetch(origin+"/s2/evidence?id=1&slot=0&cycle="+cycle+"&batch="+batch,
    {method:"POST",headers:{Cookie:cookies[i],Origin:origin,"X-User":uid(6-i)},body:data});
  assert.equal((await attach(0,4)).status,409);
  assert.equal((await attach(0,5,new Uint8Array(12))).status,400);
  assert.equal((await attach(0,5,bytes.slice(0,100))).status,422);
  assert.equal((await attach(1)).status,409);
  assert.equal((await one("SELECT count(*) n FROM evidence")).n,0);
  assert.equal((await attach(0)).status,200);
  assert.equal((await attach(0)).status,409);
  const body={expectedUser:uid(1),action:"refund",id:"1",cycle:0,batch,count:1};
  assert.equal((await send(5,{...body,count:2},origin+"/s2/aftercare")).status,409);
  assert.equal((await send(5,body,origin+"/s2/aftercare")).status,200);
  await assert.rejects(run("UPDATE evidence SET data='changed'"),/candidate_denied/);
  await assert.rejects(run("DELETE FROM evidence"),/candidate_denied/);
  const path=origin+"/admin/s2?caseId=1&slot=0";
  assert.equal((await send(2,null,path)).status,403);
  const file=await send(1,null,path);
  assert.equal(file.status,200);
  assert.match(file.headers.get("X-Evidence-SHA256"),/^[a-f0-9]{64}$/);
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()),bytes);
  assert.match(await (await send(1)).text(),/核验附件/);
  assert.deepEqual(await one("SELECT actor,outcome FROM s2_access"),{actor:1,outcome:"verified"});
  await assert.rejects(run("DELETE FROM s2_access"),/locked/);
  assert.equal((await one("SELECT policy FROM s2_retention")).policy,"preserve");
});

test("month export observes leap February and excludes March",async t=>{
  const {ready,run,send}=await setup(t);
  await ready();await order(run,1);await order(run,2);
  await run("UPDATE orders SET state='paid',paid_at=unixepoch('2024-03-01')-2+id,coupon_discount=0,payable_amount=original_amount");
  const path=origin+"/admin/s2?month=";
  assert.equal((await send(1,null,path+"2024-13")).status,400);
  const csv=await send(2,null,path+"2024-02&export=daily");
  assert.match(csv.headers.get("Content-Disposition"),/monthly-2024-02/);
  assert.match(await csv.text(),/2024-02,payments,count,1/);
  assert.match(await (await send(1,null,path+"2024-02")).text(),/资金月报/);
});

test("emergency preserves publishing and blocks unsafe recovery, immutable independent tracking",async t=>{
  const {ready,one,post,proposal,decide,rotate,run,send}=await setup(t);
  await ready();
  const revision=(await one("SELECT revision FROM launch_current")).revision;
  await post(2,{action:"emergency",revision},403);
  await post(1,{action:"emergency",revision});
  assert.equal((await one("SELECT count(*) n FROM launch_stops")).n,9);
  const track=(i,status,version,code=200)=>post(i,{action:"track",ref:"signal/custody_unavailable",status,version},code);
  await track(1,"investigate",1);
  await track(1,"investigate",1,409);
  await track(1,"submit",2,409);
  const resume=await proposal({action:"resume",operations:["order"],reconciled:true});
  await decide(resume.id,409);
  await rotate();
  await track(1,"submit",2);
  await track(1,"approve",3,409);
  await track(2,"reject",3);
  await track(1,"submit",4);
  await track(2,"approve",5);
  await assert.rejects(run("DELETE FROM s2_notes"),/candidate_denied/);
  assert.match(await (await send(2)).text(),/差异处理记录/);
  await decide(resume.id,409);
  await run("INSERT INTO scan_progress VALUES('BEP20',?,?,100,unixepoch())",token,address);
  await decide(resume.id);
  assert.equal((await one("SELECT count(*) n FROM launch_stops")).n,8);
  const second=await proposal({action:"resume",operations:["withdraw"],reconciled:true});
  await run("UPDATE scan_progress SET covered_at=unixepoch()-1000");
  await decide(second.id,409);
});

import {upgradeDrill} from "../scripts/check-s2-upgrade.mjs";
test("round five upgrade and forced rollback preserve round four outbox",()=>assert.ok(upgradeDrill()));

test("evidence batches cannot span orders and expired unclaimed chunks release their seals",async t=>{
  const {ready,run,one,send,mf,cookies}=await setup(t);
  await ready();await order(run,1);await order(run,2);
  await run(`UPDATE orders SET terms='{"kind":"app","deliverySeconds":60}',state='paid',
    paid_at=unixepoch()-120,coupon_discount=0,payable_amount=original_amount`);
  const batch=crypto.randomUUID();
  const jpeg=await sharp({create:{width:2,height:2,channels:3,background:"blue"}}).jpeg().toBuffer();
  const upload=(id,slot)=>mf.dispatchFetch(origin+"/s2/evidence?id="+id+"&slot="+slot+"&cycle=0&batch="+batch,
    {method:"POST",headers:{Cookie:cookies[5],Origin:origin,"X-User":uid(1)},body:jpeg});
  assert.equal((await upload(1,0)).status,200);
  assert.equal((await upload(2,1)).status,409);
  assert.equal((await one("SELECT count(*) n FROM evidence")).n,1);
  const claim=(id,batch)=>send(5,{expectedUser:uid(1),action:"refund",id,cycle:0,batch,count:1},origin+"/s2/aftercare");
  assert.equal((await claim("2",batch)).status,409);
  const expired=crypto.randomUUID();
  await run("INSERT INTO evidence(batch,slot,part,order_id,created,mime,data) VALUES(?,0,0,1,unixepoch()-3601,'image/jpeg','AAAA')",expired);
  await run("INSERT INTO s2_seals(batch,slot,order_id,buyer,cycle,bytes,hash,created) VALUES(?,0,1,1,0,3,?,unixepoch()-3601)",expired,"0".repeat(64));
  assert.equal((await claim("1",expired)).status,409);
  await run("DELETE FROM evidence WHERE case_id IS NULL AND created<unixepoch()-3600");
  assert.deepEqual(await one("SELECT batch FROM s2_seals"),{batch});
  assert.equal((await claim("1",batch)).status,200);
});

async function fundBuyer(run,send,post){
  await order(run,1);
  await run(`UPDATE orders SET terms='{"kind":"app","deliverySeconds":60}',state='paid',
    paid_at=unixepoch()-120,coupon_discount=0,payable_amount=original_amount WHERE id=1`);
  assert.equal((await send(5,{expectedUser:uid(1),action:"refund",id:"1",cycle:0},origin+"/s2/aftercare")).status,200);
  await post(1,{action:"arbitrate",id:1,decision:"refund"});
}

test("ledger reconciles refund, reservation and release, denies other roles and catches missing terminal history",async t=>{
  const {send,post,run,ready,one}=await setup(t);
  await ready();await fundBuyer(run,send,post);await approved(run);
  const path=origin+"/admin/s2?ledger=1&account=1";
  assert.equal((await send(3,null,path)).status,403);
  assert.equal((await send(5,null,path)).status,401);
  assert.equal((await send(1,null,path+"x")).status,400);
  const report=await send(2,null,path);
  assert.equal(report.status,200);
  const text=await report.text();
  assert.match(text,/reserve #1/);assert.match(text,/80000000/);assert.match(text,/refund #1/);
  assert.ok(!text.includes(customer));
  await run("UPDATE withdrawals SET status='released',updated=unixepoch() WHERE id=1");
  assert.deepEqual(await one("SELECT available,reserved,mismatch FROM s2_balances WHERE id=1"),{available:100000000,reserved:0,mismatch:0});
  await run("DELETE FROM withdrawal_events WHERE status='released'");
  assert.equal((await one("SELECT mismatch FROM s2_balances WHERE id=1")).mismatch,1);
});

test("burst and address switch require separate risk signoff plus custody, edits invalidate clearance",async t=>{
  const {send,post,run,ready,one,rotate,vote}=await setup(t);
  await ready();await fundBuyer(run,send,post);
  for(let i=1;i<=3;i++){
    await run("INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount) VALUES(1,?,'BEP20',?,?,?,10000000)","try"+i,token,address,customer);
    await run("UPDATE withdrawals SET status=?,operator=2 WHERE id=?",i===3?"approved":"released",i);
  }
  await run("UPDATE withdrawals SET recipient=? WHERE id=3","0x"+"d".repeat(40));
  await run("UPDATE withdrawals SET recipient=? WHERE id=3",customer);
  await rotate();
  const consent=async()=>{const data=await vote("withdrawal",3);await post(6,data);await post(7,data);};
  await consent();
  const claim=()=>run("UPDATE withdrawals SET status='processing',handler=3,suggested=?,started=unixepoch() WHERE id=3 AND status='approved'",payout);
  const risk={action:"clearRisk",id:3,version:(await one("SELECT generation FROM s2_high WHERE id=3")).generation};
  assert.deepEqual(await one("SELECT rapid,changed,large,cleared FROM s2_high"),{rapid:1,changed:1,large:0,cleared:0});
  await assert.rejects(claim(),/custody_conflict/);
  await post(2,risk,403);
  const races=await Promise.all(Array.from({length:8},()=>send(1,risk)));
  assert.equal(races.filter(r=>r.status===200).length,1);
  assert.equal(races.filter(r=>r.status===409).length,7);
  await run("UPDATE withdrawals SET recipient=? WHERE id=3","0x"+"f".repeat(40));
  await run("UPDATE withdrawals SET recipient=? WHERE id=3",customer);
  await post(1,risk,409);
  await consent();
  await assert.rejects(claim(),/custody_conflict/);
  await post(1,{...risk,version:(await one("SELECT generation FROM s2_high")).generation});
  const claims=await Promise.all(Array.from({length:8},claim));
  assert.equal(claims.filter(r=>r.meta.changes).length,1);
  await assert.rejects(run("UPDATE s2_clearances SET reason='rewrite'"),/locked/);
});

test("large withdrawal review cannot override an account deficit",async t=>{
  const {post,run,send,ready,one,rotate,vote}=await setup(t);
  await ready();await fundBuyer(run,send,post);await approved(run);
  await run("UPDATE withdrawals SET amount=250000000 WHERE id=1");
  const flag=await one("SELECT large,generation FROM s2_high");
  assert.equal(flag.large,1);
  await post(1,{action:"clearRisk",id:1,version:flag.generation});
  await rotate();
  const data=await vote();
  await post(6,data,409);await post(7,data,409);
  assert.equal((await one("SELECT count(*) n FROM s2_valid_votes")).n,0);
  await assert.rejects(run("UPDATE withdrawals SET status='processing',handler=3,suggested=?,started=unixepoch() WHERE id=1",payout),/payout_hold/);
});

test("incorrect deposit, duplicated scan and failed refund proof stay in manual review without a second payout",async t=>{
  const {ready,env,run,one,ctx,post,rotate,vote}=await setup(t);
  await ready();await order(run,1);
  await run("UPDATE orders SET state='pay',network='BEP20',token=?,address=?,starts_at=unixepoch(),coupon_discount=0,payable_amount=original_amount WHERE id=1",token,address);
  const emit=network(t),wrong=emit(710,41000000);
  const scanNow=()=>scan(env.DB,configurations(env)[0]);
  await scanNow();await scanNow();
  assert.equal((await one("SELECT count(*) n FROM chain_events WHERE tx=?",wrong)).n,1);
  assert.equal((await one("SELECT state FROM orders WHERE id=1")).state,"pay");
  await run("INSERT INTO payment_reviews VALUES('BEP20',?,1,2,unixepoch(),'fixture')",wrong);
  const ref=String((await one("SELECT rowid n FROM chain_events WHERE tx=?",wrong)).n);
  const act=(i,action,extra={})=>depositAction(ctx(i),{id:"1",action,ref,previous:"0",index:"1",
    tx:wrong,expectedAdmin:uid(i,"A"),reason:"fixture",kind:"refund",verified:"yes",...extra});
  await act(2,"request");await act(1,"approve");await rotate();
  const data=await vote("refund");
  await post(6,data);await post(7,data);await act(3,"claim");
  await act(3,"register",{hash:emit(711,40000000,true)});
  await Promise.all([reconcileRefunds(env),reconcileRefunds(env)]);
  const row=await one("SELECT state,issue,posted FROM deposit_actions");
  assert.equal(row.state,"checking");assert.ok(row.issue);assert.equal(row.posted,null);
  await assert.rejects(act(3,"claim"));
  await post(1,{action:"track",ref:"refund/1",version:1,status:"investigate"});
  await post(1,{action:"track",ref:"refund/1",version:2,status:"submit"},409);
  assert.equal((await one("SELECT count(*) n FROM s2_entries")).n,0);
});

test("decoder rejects disguised and trailing payloads and accepts static WebP",async()=>{
  const check=async bytes=>(await decodeImage(new Request(origin,{method:"POST",body:bytes}))).status;
  const bytes=await sharp({create:{width:4,height:4,channels:3,background:"red"}}).webp().toBuffer();
  assert.equal(await check(bytes),204);
  assert.equal(await check(Buffer.concat([bytes,Buffer.from("extra")])),422);
  assert.equal(await check(Buffer.from("<svg/>")),422);
});

test("unavailable image decoder aborts the entire multi-part evidence transaction",async t=>{
  const {ready,run,mf,cookies,one}=await setup(t,null);
  await ready();await order(run,1);
  await run(`UPDATE orders SET terms='{"kind":"app","deliverySeconds":60}',state='paid',
    paid_at=unixepoch()-120,coupon_discount=0,payable_amount=original_amount WHERE id=1`);
  const body=await sharp({create:{width:500,height:500,channels:3,background:"red"}}).png({compressionLevel:0}).toBuffer();
  const result=await mf.dispatchFetch(origin+"/s2/evidence?id=1&slot=0&cycle=0&batch="+crypto.randomUUID(),
    {method:"POST",headers:{Cookie:cookies[5],Origin:origin,"X-User":uid(1)},body});
  assert.equal(result.status,503);
  assert.equal((await one("SELECT count(*) n FROM evidence")).n,0);
  assert.equal((await one("SELECT count(*) n FROM s2_seals")).n,0);
});

test("address challenge binds account, session and alias, single use under concurrent verification",async t=>{
  const inbox=[];
  const {ready,send,run,one,change}=await setup(t,decodeImage,async request=>{
    inbox.push(await request.json());return new Response(null,{status:204});
  });
  const path=origin+"/s2/security",body={alias:"demo-A",expectedUser:uid(1)};
  await ready();
  assert.match(await (await send(5,null,path)).text(),/资金安全中心/);
  assert.equal((await send(5,body,path,"https://other.invalid")).status,403);
  assert.equal((await send(5,{...body,alias:customer},path)).status,400);
  const response=await send(5,body,path);
  assert.equal(response.status,200);
  const result=await response.json();
  assert.deepEqual(Object.keys(result),["id"]);
  const verify={...body,id:result.id,code:inbox[0].pin};
  assert.equal((await send(4,{...verify,expectedUser:uid(2)},path)).status,409);
  assert.equal((await send(5,{...verify,alias:"demo-B"},path)).status,409);
  const results=await Promise.all(Array.from({length:16},()=>send(5,verify,path)));
  assert.equal(results.filter(r=>r.status===200).length,1);
  assert.equal(results.filter(r=>r.status===409).length,15);
  assert.equal((await one("SELECT count(*) n FROM s2_destinations WHERE challenge NOT LIKE 'seed%'")).n,1);
  assert.match(await (await send(5,null,path)).text(),/冷静期至/);
  await assert.rejects(approved(run),/candidate_denied/);
  const request=async alias=>{
    const {id}=await (await send(5,{...body,alias},path)).json();
    return {...body,alias,id,code:inbox.at(-1).pin};
  };
  const expired=await request("demo-B");
  await run("UPDATE s2_challenges SET created=unixepoch()-300 WHERE consumed=0");
  assert.equal((await send(5,expired,path)).status,409);
  const locked=await request("demo-B");
  for(let i=0;i<5;i++)assert.equal((await send(5,{...locked,code:locked.code==="000000"?"111111":"000000"},path)).status,409);
  assert.equal((await send(5,locked,path)).status,409);
  assert.equal((await send(5,await request("remove"),path)).status,200);
  assert.match(await (await send(5,null,path)).text(),/未绑定/);
  await change({members:[...members.slice(1),uid(21)]});
  assert.equal((await send(5,null,path)).status,403);
});

test("second factor unavailable fails closed without issuing a challenge",async t=>{
  const {ready,send,one}=await setup(t);
  await ready();
  assert.equal((await send(5,{alias:"demo-A",expectedUser:uid(1)},origin+"/s2/security")).status,503);
  assert.equal((await one("SELECT count(*) n FROM s2_challenges WHERE consumed=0")).n,0);
});

test("independent suspension revokes sessions and custody immediately and rejects replay",async t=>{
  const {ready,send,one,post,rotate,run}=await setup(t);
  await ready();await rotate();
  const propose=id=>({action:"suspend",id});
  const review=id=>({action:"suspendReview",verdict:"approve",id});
  await post(1,propose(1),409);
  await post(2,propose(6),403);
  await post(2,review((await post(1,propose(2))).id),409);
  const {id}=await post(1,propose(6));
  await post(1,review(id),403);
  await post(1,propose(6),409);
  assert.equal((await send(6)).status,200);
  const race=await Promise.all(Array.from({length:8},()=>send(2,review(id))));
  assert.equal(race.filter(r=>r.status===200).length,1);
  assert.equal(race.filter(r=>r.status===409).length,7);
  assert.equal((await send(6)).status,401);
  assert.equal((await one("SELECT count(*) n FROM s2_keepers")).n,0);
  await run("UPDATE admins SET enabled=1 WHERE id=6");
  assert.equal((await send(6)).status,401);
  await assert.rejects(run("DELETE FROM s2_suspension_reviews"),/locked/);
  await run("UPDATE admin_roles SET permissions='[]' WHERE id=2");
  assert.equal((await send(2)).status,401);
});

test("UTC carry separates a next-month release and reconciles opening held funds",async t=>{
  const {ready,run,send,post,one}=await setup(t);
  await ready();await fundBuyer(run,send,post);await approved(run);
  const {period,next}=await one("SELECT strftime('%Y-%m','now') period,strftime('%Y-%m','now','start of month','+1 month') next");
  await run("UPDATE withdrawals SET status='released',updated=unixepoch('now','start of month','+1 month') WHERE id=1");
  const path=origin+"/admin/s2?carry=";
  assert.equal((await send(3,null,path+period)).status,403);
  assert.equal((await send(1,null,path+"2026-13")).status,400);
  const csv=await (await send(2,null,path+period)).text();
  assert.match(csv,/,1,balance,0,0,80000000,20000000,80000000,20000000,20000000,0,,,matched/);
  assert.match(csv,/,open,.*20000000,,1,(prior_day|same_day),approved/);
  const following=await (await send(1,null,path+next)).text();
  assert.match(following,/,balance,80000000,20000000,20000000,-20000000,100000000,0,0,0,,,matched/);
  assert.doesNotMatch(following,/,open,/);
  await run("DELETE FROM withdrawal_events WHERE status='released'");
  assert.match(await (await send(1,null,path+next)).text(),/,event_gap/);
  const page=await (await send(1)).text();
  assert.match(page,/待办中心/);assert.match(page,/风险分布/);
  assert.ok(page.match(/<meter/g).length>=7);
  assert.doesNotMatch(await (await send(3)).text(),/资金概览/);
});

test("stale access requests cannot revive after a role is changed back",async t=>{
  const {post,run,one}=await setup(t);
  const {id}=await post(1,{action:"suspend",id:7});
  await run("UPDATE admins SET role_id=93 WHERE id=7");
  await run("UPDATE admins SET role_id=94 WHERE id=7");
  await post(2,{action:"suspendReview",id,verdict:"approve"},409);
  assert.equal((await one("SELECT enabled FROM admins WHERE id=7")).enabled,1);
  assert.equal((await one("SELECT count(*) n FROM s2_pending_suspensions")).n,0);
});

test("destination hold expires exactly at 24h and still checks the selected alias",t=>{
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  for(const name of readdirSync("migrations").filter(n=>n.endsWith(".sql")).sort())db.exec(readFileSync("migrations/"+name,"utf8"));
  db.exec("INSERT INTO app_metadata VALUES('environment','s2-isolated'); INSERT INTO users(id,email,registration_method,created_at) VALUES(1,'test@example.test','email',unixepoch())");
  db.exec(readFileSync("candidate/s2/guards.sql","utf8"));
  let now=1800000000;
  db.function("unixepoch",()=>now);
  db.exec("INSERT INTO s2_challenges(id,account,session,alias,proof) VALUES('x',1,'demo','demo-A','test'); UPDATE s2_challenges SET consumed=1");
  const insert=db.prepare("INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount) VALUES(1,'test','BEP20','t','s',?,3000000)");
  now+=86399;
  assert.throws(()=>insert.run(customer),/candidate_denied|reconciliation_hold/);
  now++;
  assert.throws(()=>insert.run(payout),/candidate_denied|reconciliation_hold/);
  assert.throws(()=>insert.run(customer),/reconciliation_hold/);
  assert.equal(db.prepare("SELECT until_ts FROM s2_current_destination").get().until_ts,now);
});

test("round 8 requires a mature binding even for a first application and rejects a different alias",async t=>{
  const {ready,run,one}=await setup(t);
  await ready();
  const insert=(account,recipient)=>run("INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount) VALUES(?,'new','BEP20',?,?,?,10000000)",account,token,address,recipient);
  await assert.rejects(insert(3,customer),/candidate_denied/);
  await assert.rejects(insert(1,payout),/candidate_denied/);
  assert.equal((await one("SELECT count(*) n FROM withdrawals")).n,0);
});

test("device change cannot consume the same verification and security notices stay private",async t=>{
  let pin;
  const {mf,ready,cookies,send,one,run}=await setup(t,decodeImage,async req=>{
    pin=(await req.json()).pin;return new Response(null,{status:204});
  });
  await ready();
  const path=origin+"/s2/security";
  const request=(device,more={})=>mf.dispatchFetch(path,{method:"POST",headers:{Origin:origin,Cookie:cookies[5],
    "Content-Type":"application/json","User-Agent":device},body:JSON.stringify({alias:"remove",expectedUser:uid(1),...more})});
  const {id}=await (await request("first")).json();
  assert.equal((await request("second",{id,code:pin})).status,409);
  assert.equal((await request("first",{id,code:pin})).status,200);
  assert.match(await (await send(5,null,path)).text(),/新设备特征/);
  assert.doesNotMatch(await (await send(4,null,path)).text(),/新设备特征/);
  assert.equal((await one("SELECT count(*) n FROM s2_notices WHERE kind='removed'")).n,1);
  await assert.rejects(approved(run),/candidate_denied/);
  await assert.rejects(run("DELETE FROM s2_notices"),/locked/);
});

test("month snapshots withstand late events, independent reopening and stale concurrent decisions",async t=>{
  const {ready,run,post,send,one}=await setup(t);
  await ready();
  const period="2024-02",path=origin+"/admin/s2?month="+period+"&export=daily";
  const act=(decision,version)=>({action:"month",period,decision,version});
  await post(2,act("close",1),403);
  await post(1,{...act("close",1),period:"2999-01"},409);
  const {id}=await post(1,act("close",1));
  const csv=async url=>await (await send(2,null,url)).text();
  const original=await csv(path);
  assert.match(original,/payments,count,0/);
  await order(run,1);
  await run("UPDATE orders SET state='paid',paid_at=unixepoch('2024-02-29'),coupon_discount=0,payable_amount=original_amount");
  assert.equal(await csv(path),original);
  await post(1,act("reopen",2));
  await post(1,act("approve",3),403);
  await post(2,act("reject",3));
  assert.equal(await csv(path),original);
  await post(1,act("reopen",4));
  const decisions=await Promise.all(Array.from({length:6},()=>send(2,act("approve",5))));
  assert.equal(decisions.filter(r=>r.status===200).length,1);
  assert.match(await csv(path),/payments,count,1/);
  assert.equal(await csv(origin+"/admin/s2?snapshot="+id),original);
  await post(1,act("close",6),409);
  const close=threeSources(1,"2024-02-29");
  close.chain.day=close.book.day="2024-02-29";
  close.chain.entries.forEach((e,i)=>e.time=Date.parse(close.chain.day)/1000+i);
  const daily=await post(1,close);
  await post(2,{action:"review",id:daily.id,verdict:"approve"});
  await post(1,act("close",6));
  assert.equal((await one("SELECT count(*) n FROM s2_months")).n,6);
  await assert.rejects(run("UPDATE s2_months SET reason='changed'"),/locked/);
});

test("ticket filters, redacted export and atomic batch rollback on a stale second item",async t=>{
  const {ready,post,send,run,one}=await setup(t);
  await ready();
  for(const i of [1,2])await run("INSERT INTO chain_events(network,tx,event_index,block_height,block_time,token,address,amount,status) VALUES('BEP20',?,1,99,unixepoch(),?,?,'12','unassigned')",word(i),token,address);
  const url=origin+"/admin/s2?kind=deposit&state=new&export=tickets";
  assert.equal((await send(3,null,url)).status,403);
  assert.equal((await send(1,null,url+"&tickets=-1")).status,400);
  const csv=await (await send(2,null,url)).text();
  assert.match(csv,/deposit\/2,unassigned,new,0/);
  assert.doesNotMatch(csv,/0x|signal|fixture/);
  const refs=["deposit/1","deposit/2"];
  for(const ref of refs)await post(1,{action:"track",ref,status:"investigate",version:1,reason:"private-note"});
  await run("UPDATE chain_events SET status='credited'");
  for(const ref of refs)await post(1,{action:"track",ref,status:"submit",version:2});
  const items=refs.map(ref=>({ref,version:2}));
  const batch={action:"batchReview",items,verdict:"approve"};
  await post(1,batch,403);
  await post(2,{...batch,items:[items[0],items[0]]},400);
  await post(2,{...batch,items:[items[0],{...items[1],version:1}]},409);
  assert.equal((await one("SELECT count(*) n FROM s2_notes WHERE status='approve'")).n,0);
  assert.equal((await post(2,batch)).reviewed,2);
  await post(2,batch,409);
  assert.equal((await one("SELECT count(*) n FROM s2_tickets WHERE ref LIKE 'deposit/%'")).n,0);
});

test("round 9 paid order to redelivery, settlement and payout matches both private statements and operations lookup",async t=>{
  const {ready,env,db,ctx,run,post,send,rotate,vote,one,change}=await setup(t);
  await ready();await order(run,1);
  const emit=network(t);
  await run("UPDATE orders SET state='pay',network='BEP20',token=?,address=?,starts_at=unixepoch()-5,coupon_discount=0,payable_amount=original_amount WHERE id=1",token,address);
  emit(901,100000000);
  await scan(db,configurations(env)[0]);
  const act=async(i,action,cycle)=>{
    const r=await send(i,{action,cycle,id:"1",expectedUser:uid(6-i),reason:"private-details"},origin+"/s2/aftercare");
    assert.equal(r.status,200);
  };
  await act(4,"deliver",0);await act(5,"refund",0);
  await post(1,{action:"arbitrate",id:1,decision:"redeliver"});
  await act(4,"deliver",1);await act(5,"confirm",1);
  await apply(ctx(4),{amount:"20",network:"BEP20",recipient:customer,submission:"z".repeat(22)});
  const op=(i,action,extra={})=>handle(ctx(i),{expectedAdmin:uid(i,"A"),id:"1",action,...extra});
  await op(2,"approve");await rotate();
  const consent=await vote();await post(6,consent);await post(7,consent);
  await op(3,"claim");
  const path=origin+"/s2/statement",find=url.href+"?find=";
  assert.match(await (await send(1,null,find+"W1")).text(),/禁止重复出款/);
  assert.match(await (await send(4,null,path)).text(),/处理中/);
  await op(3,"register",{tx:emit(902,17500000,true)});
  await reconcile(env);await reconcile(env);
  const seller=await (await send(4,null,path)).text(),buyer=await (await send(5,null,path)).text();
  for(const s of ["销售结算入账","50.000000","净出款 17.500000","手续费 2.500000"])assert.ok(seller.includes(s),s);
  assert.doesNotMatch(seller,/重新交付|0x[a-f0-9]{40}|private-details/);
  assert.match(buyer,/重新交付/);assert.doesNotMatch(buyer,/净出款|销售结算入账|private-details/);
  assert.equal((await send(0,null,path)).status,401);
  assert.equal((await send(5,{},path)).status,405);
  assert.equal((await send(5,null,path+"?page=0")).status,400);
  assert.equal((await send(3,null,find+"O1")).status,403);
  assert.equal((await send(2,null,find+"bad")).status,400);
  assert.match(await (await send(2,null,find+"D1")).text(),/O1/);
  assert.match(await (await send(2,null,find+"U00002")).text(),/W1/);
  assert.doesNotMatch(await (await send(2,null,find+"1")).text(),/private-details|0x[a-f0-9]{40}/);
  assert.equal((await one("SELECT sum(mismatch) n FROM s2_balances")).n,0);
  await change({members:[...members.slice(1),uid(21)]});
  assert.equal((await send(5,null,path)).status,403);
});

test("refund statement and private security history are scoped to the beneficiary",async t=>{
  const {ready,run,post,send}=await setup(t);
  await ready();await fundBuyer(run,send,post);
  await run("INSERT INTO s2_notices(account,kind) VALUES(1,'locked')");
  const path=origin+"/s2/statement";
  const buyer=await (await send(5,null,path)).text();
  assert.match(buyer,/已退至账户余额 100.000000/);assert.match(buyer,/验证已锁定/);
  assert.doesNotMatch(await (await send(4,null,path+"?account=1")).text(),/验证已锁定|已退至账户余额/);
});

test("automated inspection detects drift, stuck tasks, conflicting permissions and notification backlog without fund writes",async t=>{
  const {ready,run,db,one,send,post}=await setup(t);
  await ready();await fundBuyer(run,send,post);await approved(run);
  await run("UPDATE withdrawals SET status='released' WHERE id=1");
  await run("DELETE FROM withdrawal_events WHERE status='released'");
  await run("UPDATE admin_roles SET permissions='[\"finance.read\",\"launch.review\",\"withdrawals.manage\"]' WHERE id=93");
  await run("INSERT INTO s2_alerts(code,active,created) VALUES('scan_stale',1,unixepoch()-400)");
  await run("INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount) VALUES(2,'other','BEP20',?,?,?,10000000)",token,address,customer);
  await run("UPDATE withdrawals SET status='checking',started=unixepoch()-1801 WHERE id=2");
  assert.match(await (await send(1,null,url.href+"?find=withdrawal/2")).text(),/禁止重复出款/);
  const before=await one("SELECT * FROM funds WHERE id=1");
  await tick(db,m=>({accepted:true,key:m.key}));
  const first=await one("SELECT * FROM s2_inspections");
  assert.equal(first.overdue,1);assert.equal(first.balances,2);assert.equal(first.conflicts,1);assert.equal(first.backlog,1);
  assert.deepEqual(await one("SELECT * FROM funds WHERE id=1"),before);
  assert.match(await (await send(1)).text(),/岗位冲突 1/);
  await assert.rejects(run("DELETE FROM s2_inspections"),/locked/);
  await run("UPDATE app_metadata SET value='production' WHERE key='environment'");
  await assert.rejects(tick(db,()=>{}),/isolated_only/);
  assert.equal((await one("SELECT count(*) n FROM s2_inspections")).n,1);
});

test("offline acceptance rejects wrong chain, precision, remote endpoints, writable RPC and live manifests",async()=>{
  const manifest={isolatedOnly:true,releaseApproved:false,upgradeDrill:true,overlayRollback:true,publicRoutes:[],schedules:[]};
  const adapter=mockChain();
  assert.equal((await preflight(profile,manifest,adapter)).offline,true);
  for(const patch of [{chain:56},{precision:6}])await assert.rejects(preflight(profile,manifest,mockChain(patch)),/chain mismatch/);
  for(const patch of [{releaseApproved:true},{schedules:["minute"]},{publicRoutes:["*"]},{overlayRollback:false}])
    await assert.rejects(preflight(profile,{...manifest,...patch},adapter),/isolation/);
  await assert.rejects(preflight({...profile,rpc:"https://other.invalid"},manifest,adapter),/isolation/);
  await assert.rejects(adapter.read(profile.rpc,{method:"POST",body:JSON.stringify({method:"eth_sendTransaction",params:[],jsonrpc:"2.0"})}),/isolation/);
});

test("round 10 incompatible review and execution roles cannot read or approve, and operational roles cannot read private notes",async t=>{
  const {post,send,close,run,db,cookies,one}=await setup(t);
  const {id}=await post(1,{...close(),reason:"private-close-marker"});
  for(const i of [3,6]){
    const response=await send(i);
    assert.equal(response.status,200);
    assert.doesNotMatch(await response.text(),/private-close-marker|复核历史|操作审计/);
  }
  assert.match(await (await send(2)).text(),/private-close-marker/);
  await run(`UPDATE admin_roles SET permissions='["finance.read","launch.review","withdrawals.manage"]' WHERE id=93`);
  cookies[3]=(await sessionCookie({db,url},"admin",3)).split(";")[0];
  assert.equal((await send(3)).status,403);
  await post(3,{action:"review",verdict:"approve",id},403);
  assert.equal((await one("SELECT count(*) n FROM s2_reviews")).n,0);
});

test("round 10 concurrent duplicate reservations, changed requests and competing balances conserve funds",async t=>{
  const {ready,run,send,post,ctx,one}=await setup(t);
  await ready();await fundBuyer(run,send,post);
  const request={network:"BEP20",recipient:customer,amount:"60.000001",submission:"a".repeat(22)};
  const copies=await Promise.all(Array.from({length:12},()=>apply(ctx(5),request)));
  assert.ok(copies.every(r=>r.ok));
  await assert.rejects(apply(ctx(5),{...request,amount:"3"}),/balance_low/);
  const attempts=await Promise.allSettled(Array.from({length:10},(_,i)=>apply(ctx(5),{
    ...request,amount:"39.999999",submission:String(i).repeat(22)})));
  assert.equal(attempts.filter(a=>a.status==="fulfilled").length,1);
  assert.equal((await one("SELECT count(*) n FROM withdrawals")).n,2);
  assert.deepEqual(await one("SELECT available,reserved,mismatch FROM s2_balances WHERE id=1"),{available:0,reserved:100000000,mismatch:0});
});

test("round 10 exact single and daily ceilings including released reservations",async t=>{
  const {ready,run,one}=await setup(t);
  await ready();
  const reserve=(key,amount)=>run("INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount) VALUES(1,?,'BEP20',?,?,?,?)",key,token,address,customer,amount);
  await assert.rejects(reserve("over",500000001),/launch_limit/);
  await reserve("max1",500000000);
  await run("UPDATE withdrawals SET status='released' WHERE id=1");
  await reserve("max2",500000000);
  // This direct SQL fixture deliberately has no income. Separate drift from daily caps.
  await assert.rejects(reserve("negative",2500001),/launch_paused/);
  await run("UPDATE withdrawals SET status='released' WHERE id=2");
  assert.equal((await one("SELECT mismatch FROM s2_balances WHERE id=1")).mismatch,0);
  await assert.rejects(reserve("overDay",2500001),/launch_limit/);
  assert.equal((await one("SELECT sum(amount) total FROM withdrawals")).total,1000000000);
});

test("round 10 failed scans never advance the cursor and delayed payout proof never frees funds twice",async t=>{
  const {ready,run,db,env,ctx,one,rotate,vote,post}=await setup(t);
  await ready();await order(run,1);
  await run("UPDATE orders SET state='pay',network='BEP20',token=?,address=?,starts_at=unixepoch()-5,coupon_discount=0,payable_amount=original_amount",token,address);
  const adapter=mockChain();
  t.mock.method(globalThis,"fetch",adapter.read);
  adapter.emit(1001,100000000);
  const scanNow=()=>scan(db,configurations(env)[0]);
  for(const [method,fault] of [["eth_chainId","disconnect"],["eth_getLogs","busy"],["eth_getLogs","malformed"],["eth_getTransactionReceipt","timeout"],["eth_getTransactionReceipt","missing"]]){
    adapter.failOnce(method,fault);
    await assert.rejects(scanNow());
    assert.equal((await one("SELECT count(*) n FROM scan_progress")).n,0);
    assert.equal((await one("SELECT state FROM orders WHERE id=1")).state,"pay");
  }
  await scanNow();await scanNow();
  assert.equal((await one("SELECT count(*) n FROM chain_events WHERE status='credited'")).n,1);
  await deliver(ctx(4),{id:"1",proof:"fixture"});await confirmDelivery(ctx(5),{id:"1"});
  await apply(ctx(4),{network:"BEP20",recipient:customer,amount:"20",submission:"n".repeat(22)});
  const action=(i,action,extra={})=>handle(ctx(i),{expectedAdmin:uid(i,"A"),id:"1",action,...extra});
  await action(2,"approve");await rotate();
  const consent=await vote();await post(6,consent);await post(7,consent);
  await action(3,"claim");await action(3,"register",{tx:adapter.emit(1002,17500000,true)});
  for(const fault of ["missing","timeout","busy"]){
    adapter.failOnce("eth_getTransactionReceipt",fault);
    await reconcile(env);
    assert.equal((await one("SELECT status FROM withdrawals")).status,"checking");
    assert.equal((await one("SELECT reserved FROM funds WHERE id=2")).reserved,20000000);
    await assert.rejects(action(3,"claim"),/withdraw_conflict/);
  }
  await Promise.all([reconcile(env),reconcile(env)]);await reconcile(env);
  assert.equal((await one("SELECT count(*) n FROM withdrawal_events WHERE status='paid'")).n,1);
  assert.deepEqual(await one("SELECT available,reserved,withdrawn,mismatch FROM s2_balances WHERE id=2"),
    {available:50000000,reserved:0,withdrawn:20000000,mismatch:0});
});

test("round 10 cross-year payment and settlement are counted only in their own UTC periods",async t=>{
  const {ready,db,run,ctx}=await setup(t);
  await ready();await order(run,1);
  await run("UPDATE orders SET state='paid',paid_at=unixepoch('2024-12-31 23:59:59'),coupon_discount=0,payable_amount=original_amount");
  await deliver(ctx(4),{id:"1",proof:"fixture"});await confirmDelivery(ctx(5),{id:"1"});
  await run("UPDATE settlements SET posted=unixepoch('2025-01-01 00:00:00')");
  const dec=(await dailyReport(db,"2024-12")).metrics,jan=(await dailyReport(db,"2025-01")).metrics;
  assert.deepEqual([dec.payments,dec.settlements,jan.payments,jan.settlements],[1,0,0,1]);
  assert.equal(BigInt(jan.sellerCredit)+BigInt(jan.netRevenue),BigInt(dec.received));
});

test("round 11 profile uses the S1 identity and rechecks membership at the balance route",async t=>{
  const {send,run,ready,change}=await setup(t);
  const get=path=>send(5,null,origin+path);
  assert.equal((await send(0,null,origin+"/my")).status,401);
  assert.equal((await send(5,{},origin+"/my/balance")).status,405);
  assert.equal((await send(5,null,"https://example.invalid/my")).status,404);
  await run("UPDATE users SET username=? WHERE id=1","<script>bad</script>");
  const page=await get("/my");
  assert.equal(page.headers.get("cache-control"),"no-store");
  const html=await page.text();
  assert.match(html,/UID U00001/);
  assert.doesNotMatch(html,/<script|<form|my\/balance|s2\/history/);
  assert.equal((await get("/my/balance")).status,403);
  await ready();
  assert.match(await (await get("/my?lang=en")).text(),/my\/balance\?lang=en">Balance/);
  assert.equal((await get("/my/balance")).status,200);
  await change({members:[...members.slice(1),uid(21)]});
  const revoked=await (await get("/my")).text();
  assert.match(revoked,/s2\/history/);
  assert.doesNotMatch(revoked,/my\/balance/);
  assert.equal((await get("/my/balance")).status,403);
  await run("UPDATE app_metadata SET value='wrong' WHERE key='environment'");
  assert.equal((await get("/my")).status,403);
});

test("round 11 finance landing requires independent admin permissions and rejects alias writes",async t=>{
  const {send,run,mf,cookies,db}=await setup(t);
  const entry=origin+"/admin";
  assert.notEqual((await send(5,null,entry)).status,200);
  assert.match(await (await send(2,null,entry)).text(),/admin\/finance/);
  const dest=await mf.dispatchFetch(entry+"/finance?lang=en&export=csv",{redirect:"manual",headers:{Cookie:cookies[2]}});
  assert.equal(dest.status,303);
  assert.equal(dest.headers.get("location"),"/admin/s2?lang=en");
  assert.equal((await send(2,null,origin+dest.headers.get("location"))).status,200);
  assert.equal((await send(1,{},entry+"/finance")).status,405);
  for(const permissions of [["launch.review"],["finance.read","withdrawals.manage","launch.review"]]){
    await run("UPDATE admin_roles SET permissions=? WHERE id=2",JSON.stringify(permissions));
    assert.equal((await send(2,null,entry)).status,401);
    cookies[2]=(await sessionCookie({db,url},"admin",2)).split(";")[0];
    for(const path of ["","/finance","/s2"])assert.equal((await send(2,null,entry+path)).status,403);
  }
});

import {invite,accept,reserve} from "../apps/orders/service.js";
import {matchListing,submitQuote,confirmQuote} from "../apps/matching/store.js";
for(const [kind,label,net] of [["sell-app","商品",90000000],["buy-app","需求",90000000],["escrow","担保",70000000]]){
  test("round 12 "+kind+" to simulated payment, fulfillment, settlement and statement",async t=>{
    const {ready,run,one,db,send,env,ctx,post,rotate,vote}=await setup(t);
    await ready();
    if(kind==="escrow"){
      const invitation={buyer:"1@example.test",seller:"2@example.test",role:"buyer",payer:"seller",
        submission:"i".repeat(22),kind:"app",platform:"apple",amount:"100",buyerContact:"fixture-buyer",
        sellerContact:"fixture-seller",delivery:"24h",conditions:"fixture",warranty:"no"};
      await invite(ctx(5),invitation);
      await invite(ctx(5),invitation);
      await accept(ctx(4),{id:"1"});
      assert.equal((await one("SELECT count(*) n FROM invitations")).n,1);
    }
    else{
      const demand=kind==="buy-app",now=Math.floor(Date.now()/1000);
      await run(`INSERT INTO listings(owner_id,owner_email,owner_name,submission_key,kind,title,channel,contact,details,created_at,updated_at)
        VALUES(?,'demo@example.test','demo','unique',?,'fixture','test','private','{"price":"100","payer":"seller","hours":24}',unixepoch(),unixepoch())`,demand?1:2,kind);
      const {revision}=await one("SELECT revision FROM system_parameters");
      const match=await matchListing(db,1,demand?2:1,now,"fixture",revision);
      if(demand){
        const q=await submitQuote(db,match.id,1,10000,now);
        assert.equal(await confirmQuote(db,match.id,2,q.quote_revision-1,now),null);
        assert.ok(await confirmQuote(db,match.id,2,q.quote_revision,now));
      }
      assert.equal(await matchListing(db,1,demand?2:1,now,"fixture",revision),null);
    }
    const row=await one("SELECT buyer,seller,original_amount,fee FROM orders WHERE id=1");
    assert.deepEqual([row.buyer,row.seller,row.original_amount,row.fee],[1,2,100000000,100000000-net]);
    const emit=network(t);
    await run("INSERT INTO scan_progress VALUES('BEP20',?,?,100,unixepoch())",token,address);
    await reserve(ctx(5),{id:"1",network:"BEP20"});
    const payment=await one("SELECT payable_amount,coupon_discount FROM orders WHERE id=1");
    assert.equal(payment.payable_amount+payment.coupon_discount,row.original_amount);
    assert.equal((await one("SELECT amount FROM launch_usage")).amount,row.original_amount);
    emit(1201,payment.payable_amount);
    await scan(db,configurations(env)[0]);await scan(db,configurations(env)[0]);
    const path=origin+"/s2/aftercare";
    for(const [id,action] of [[4,"deliver"],[5,"confirm"]]){
      assert.equal((await send(id,{id:"1",cycle:0,expectedUser:uid(6-id),action,reason:"fixture"},path)).status,200);
    }
    assert.equal((await one("SELECT count(*) n FROM settlements")).n,1);
    assert.equal((await one("SELECT available FROM funds WHERE id=2")).available,net);
    assert.match(await (await send(5,null,origin+"/my/balance")).text(),new RegExp("买方 · "+label));
    assert.match(await (await send(4,null,origin+"/s2/statement")).text(),/销售结算入账/);
    await apply(ctx(4),{amount:"20",network:"BEP20",recipient:customer,submission:"q".repeat(22)});
    assert.equal((await one("SELECT reserved FROM funds WHERE id=2")).reserved,20000000);
    const op=(i,action,extra={})=>handle(ctx(i),{expectedAdmin:uid(i,"A"),id:"1",action,...extra});
    await op(2,"approve");await rotate();
    const consent=await vote();await post(6,consent);await post(7,consent);
    await op(3,"claim");await op(3,"register",{tx:emit(1202,17500000,true)});
    await reconcile(env);await reconcile(env);
    const funds=await one("SELECT reserved,available FROM funds WHERE id=2");
    assert.deepEqual([funds.reserved,funds.available],[0,net-20000000]);
    assert.match(await (await send(4,null,origin+"/s2/statement")).text(),/净出款 17.500000/);
    assert.equal((await one("SELECT sum(mismatch) n FROM s2_balances")).n,0);
  });
}

test("round 12 rollback retains scoped case intake and statements without reopening payments",async t=>{
  const {ready,send,run,change,one,post,ctx,mf,cookies}=await setup(t);
  const get=path=>send(5,null,origin+path);
  assert.equal((await get("/s2/history")).status,403);
  await ready();await fundBuyer(run,send,post);
  await order(run,2);
  await run("UPDATE orders SET state='paid',paid_at=unixepoch(),coupon_discount=0,payable_amount=original_amount WHERE id=2");
  await deliver(ctx(4),{id:"2",proof:"fixture"});
  await change({stage:"S1",members:[]});
  const page=await (await get("/my")).text();
  assert.match(page,/仅保留历史查询/);assert.doesNotMatch(page,/my\/balance|s2\/security/);
  for(const path of ["/my/balance","/s2/account"])assert.equal((await get(path)).status,403);
  assert.match(await (await get("/s2/statement")).text(),/已退至账户余额 100.000000/);
  const history=await (await get("/s2/history")).text();
  assert.match(history,/申请退款/);assert.doesNotMatch(history,/value="confirm"|value="deliver"|提现试算/);
  const act=action=>send(5,{id:"2",expectedUser:uid(1),cycle:0,action,reason:"fixture"},origin+"/s2/aftercare");
  assert.equal((await act("confirm")).status,403);
  await assert.rejects(confirmDelivery(ctx(5),{id:"2",cycle:0}),/candidate_denied/);
  const batch=crypto.randomUUID();
  const bytes=await sharp({create:{width:40,height:40,channels:3,background:"red"}}).png().toBuffer();
  const upload=await mf.dispatchFetch(origin+"/s2/evidence?id=2&slot=0&cycle=0&batch="+batch,
    {method:"POST",headers:{Cookie:cookies[5],Origin:origin,"X-User":uid(1)},body:bytes});
  assert.equal(upload.status,200);
  const claim=await send(5,{expectedUser:uid(1),id:"2",action:"refund",reason:"fixture",cycle:0,batch,count:1},origin+"/s2/aftercare");
  assert.equal(claim.status,200);
  await post(1,{action:"arbitrate",id:2,decision:"refund"},409);
  assert.equal((await one("SELECT count(*) n FROM settlements")).n,1);
  assert.equal((await one("SELECT count(*) n FROM disputes WHERE order_id=2 AND decision IS NULL")).n,1);
  await assert.rejects(order(run,3),/launch_paused/);
  await run("UPDATE users SET frozen=1 WHERE id=1");
  for(const path of ["/s2/history","/s2/statement"])assert.ok([401,403].includes((await get(path)).status));
});

test("round 12 operator identity and grants match the authenticated finance role",async t=>{
  const {send}=await setup(t);
  const page=async i=>(await send(i,null,origin+"/admin?lang=en")).text();
  assert.match(await page(2),/Current permissions/);
  assert.match(await page(2),/Reconciliation and review/);
  assert.match(await page(3),/Process payouts/);
  assert.doesNotMatch(await page(3),/Reconciliation and review|<form/);
  assert.equal((await send(3,null,url.href+"?export=csv")).status,403);
});

test("round 12 rollback does not reinstate removed statement access or grant history to an unrelated user",async t=>{
  const {ready,send,run,change,db,mf}=await setup(t);
  await ready();await order(run,1);
  await change({members:[...members.slice(1),uid(21)]});
  await change({stage:"S1",members:[]});
  assert.equal((await send(5,null,origin+"/s2/history")).status,200);
  assert.equal((await send(5,null,origin+"/s2/statement")).status,403);
  const Cookie=(await sessionCookie({db,url},"user",3)).split(";")[0];
  for(const path of ["/s2/history","/s2/statement","/my/balance"]){
    const response=await mf.dispatchFetch(origin+path+"?account=1",{headers:{Cookie}});
    assert.equal(response.status,403);
  }
});

import {cycle,previewMail} from "../scripts/s2-cycle.mjs";
function localRunner(t,db,options){
  const mock=mockChain(options);
  const read=t.mock.method(globalThis,"fetch",mock.read);
  const inbox=new Map();
  return {...mock,inbox,tick:opts=>cycle(db,{read},inbox,opts)};
}
async function waitingOrder(run){
  await order(run,1);
  await run("UPDATE orders SET state='pay',network='BEP20',token=?,address=?,starts_at=unixepoch()-5,coupon_discount=0,payable_amount=original_amount WHERE id=1",token,address);
}

test("round 13 rollback scans without credit, then dual approval replays once and settles overdue delivery",async t=>{
  const {ready,run,db,change,one}=await setup(t);
  const {emit,tick,inbox,failOnce}=localRunner(t,db);
  assert.deepEqual(await tick(),{idle:true});
  await ready();await waitingOrder(run);
  await change({stage:"S1",members:[]});
  emit(1301,100000000);
  failOnce("eth_getLogs","disconnect");
  await assert.rejects(tick());
  for(let i=0;i<2;i++){
    const result=await tick();
    assert.equal(result.observe,true);assert.equal(result.unreplayed,1);
  }
  assert.equal((await one("SELECT state FROM orders")).state,"pay");
  assert.equal((await one("SELECT count(*) n FROM scan_progress")).n,0);
  assert.equal(inbox.size,0);
  await change({stage:"S2",members});
  assert.equal((await tick()).unreplayed,0);
  assert.equal((await one("SELECT state FROM orders")).state,"paid");
  assert.equal(inbox.size,2);
  await run("INSERT INTO deliveries VALUES(1,'private fixture',unixepoch()-86401,unixepoch()-1)");
  await order(run,2);
  await run("UPDATE orders SET deadline=unixepoch()-1 WHERE id=2");
  await tick();await tick();
  assert.equal((await one("SELECT state FROM orders WHERE id=2")).state,"closed");
  assert.equal((await one("SELECT reason FROM settlements")).reason,"timeout");
  assert.equal((await one("SELECT count(*) n FROM s2_receipts")).n,5);
  for(const mail of inbox.values()){
    assert.match(mail.subject,/JSwb3.*[一-龥].* [A-Z]/);
    assert.doesNotMatch(mail.text,/private|0x|@/);
  }
});

test("round 13 unmatched underpayment, excess and duplicate deposits remain separate exceptions",async t=>{
  const {ready,run,db,one}=await setup(t);
  const {emit,tick}=localRunner(t,db);
  await ready();await waitingOrder(run);
  emit(1302,99999999);emit(1303,100000001);
  assert.equal((await tick()).exceptions,2);
  assert.equal((await one("SELECT state FROM orders")).state,"pay");
  emit(1304,100000000);emit(1305,100000000);
  await tick();
  const report=await tick();
  assert.equal(report.exceptions,3);
  for(const [status,count] of [["unassigned",2],["credited",1],["duplicate",1]])
    assert.equal((await one("SELECT count(*) n FROM chain_events WHERE status=?",status)).n,count);
  assert.equal((await one("SELECT count(*) n FROM s2_entries")).n,0);
});

for(const issue of ["short","external","failed"])
test("round 13 "+issue+" payout keeps reservation and review mail, no second claim",async t=>{
  const {ready,send,post,run,db,one,rotate,vote,ctx}=await setup(t);
  const {emit,tick,inbox}=localRunner(t,db);
  await ready();await fundBuyer(run,send,post);await approved(run);await rotate();
  const consent=await vote();await post(6,consent);await post(7,consent);
  const op=(action,extra={})=>handle(ctx(3),{expectedAdmin:uid(3,"A"),id:"1",action,...extra});
  await op("claim");await op("register",{tx:emit(1306,issue==="short"?17000000:17500000,true,issue)});
  await tick();await tick();
  assert.equal((await one("SELECT status FROM withdrawals")).status,"checking");
  assert.equal((await one("SELECT reserved FROM funds WHERE id=1")).reserved,20000000);
  await assert.rejects(op("claim"));
  assert.equal((await one("SELECT note FROM withdrawals")).note,issue);
  assert.ok([...inbox.values()].some(m=>m.subject.includes("退款已计入")));
  assert.ok([...inbox.values()].some(m=>m.subject.includes("提现异常")&&m.account===1));
  assert.ok(![...inbox.values()].some(m=>m.subject.includes("提现已核销")));
});

test("round 13 isolated lease, interrupted receipt recovery and environment checks",async t=>{
  const {ready,run,db,one}=await setup(t);
  const {tick,inbox}=localRunner(t,db);
  await ready();
  await run("INSERT INTO s2_runner VALUES(1,'fixture',unixepoch()+30)");
  assert.deepEqual(await tick(),{busy:true});
  await run("UPDATE s2_runner SET expires=0");
  await run("INSERT INTO s2_mail(account,kind,ref) VALUES(1,'withdraw_released',9)");
  const message=previewMail(await one("SELECT * FROM s2_mail"));
  inbox.set(message.key,message);
  await tick();await tick();
  assert.equal(inbox.size,1);
  assert.equal((await one("SELECT count(*) n FROM s2_receipts")).n,1);
  await run("UPDATE app_metadata SET value='wrong' WHERE key='environment'");
  await assert.rejects(tick(),/isolated_only/);
});

test("round 13 incomplete replay blocks original cursor, payment and expiry until the event returns",async t=>{
  const {ready,run,db,change,one}=await setup(t);
  const {emit,tick}=localRunner(t,db);
  await ready();await waitingOrder(run);
  await change({stage:"S1",members:[]});
  emit(1307,100000000);
  await tick();
  await change({stage:"S2",members});
  const previous=globalThis.fetch;
  const blank=t.mock.method(globalThis,"fetch",mockChain().read);
  try{
    await assert.rejects(cycle(db,{read:blank},new Map()),/replay_gap/);
    assert.equal((await one("SELECT state FROM orders")).state,"pay");
    assert.equal((await one("SELECT count(*) n FROM scan_progress")).n,0);
    assert.equal((await one("SELECT count(*) n FROM s2_unreplayed")).n,1);
  }finally{globalThis.fetch=previous;}
  assert.equal((await tick()).unreplayed,0);
  assert.equal((await one("SELECT state FROM orders")).state,"paid");
});

test("round 13 stopping payout leaves existing transfer verification running without reopening claims",async t=>{
  const {ready,db,change,one,run,send,post,rotate,vote,ctx}=await setup(t);
  const {emit,tick,inbox}=localRunner(t,db);
  await ready();await fundBuyer(run,send,post);await approved(run);await rotate();
  const consent=await vote();await post(6,consent);await post(7,consent);
  const op=(action,extra={})=>handle(ctx(3),{expectedAdmin:uid(3,"A"),id:"1",action,...extra});
  await op("claim");await op("register",{tx:emit(1308,17500000,true)});
  await change({action:"stop",operations:["payout"]});
  assert.equal((await tick()).inflight,0);
  await tick();
  assert.equal((await one("SELECT status FROM withdrawals")).status,"paid");
  assert.equal((await one("SELECT count(*) n FROM launch_stops WHERE operation='payout'")).n,1);
  assert.equal([...inbox.values()].filter(m=>m.subject.includes("提现已核销")).length,1);
  await assert.rejects(op("claim"));
});

test("round 14 four pages survive outage, independent observation and interrupted approved replay",async t=>{
  const {ready,db,run,change,one}=await setup(t);
  const {tick,emit,failOnce}=localRunner(t,db,{tip:7000});
  await ready();await waitingOrder(run);await change({stage:"S1",members:[]});
  for(const height of [101,2088,3500,5000,6999])emit(height,height===6999?100000000:height,false,"normal",height);
  const first=await tick({pages:1});
  assert.deepEqual([first.height,first.more,first.unreplayed],[2089,true,2]);
  failOnce("eth_getLogs","disconnect");
  await assert.rejects(tick());
  assert.equal((await one("SELECT height FROM s2_watch_cursor")).height,2089);
  const rest=await tick();
  assert.deepEqual([rest.processed,rest.height,rest.more,rest.unreplayed],[3,7000,false,5]);
  assert.equal((await one("SELECT count(*) n FROM scan_progress")).n,0);
  await change({stage:"S2",members});
  const partial=await tick({pages:2});
  assert.deepEqual([partial.height,partial.more,partial.unreplayed],[4056,true,2]);
  failOnce("eth_getTransactionReceipt","missing");
  await assert.rejects(tick());
  assert.equal((await one("SELECT height FROM scan_progress")).height,4056);
  const end=await tick();
  assert.deepEqual([end.height,end.more,end.unreplayed],[7000,false,0]);
  await tick();
  assert.equal((await one("SELECT count(*) n FROM chain_events")).n,5);
  assert.equal((await one("SELECT count(*) n FROM chain_events WHERE status='credited'")).n,1);
});

test("round 14 bounce, lost ack, transient retries and exhausted mail remain isolated",async t=>{
  const {ready,run,one,db}=await setup(t);
  const {tick,inbox}=localRunner(t,db);
  await ready();
  await run("INSERT INTO s2_mail(account,kind,ref) VALUES(1,'paid',1),(1,'paid',2),(1,'paid',3),(2,'paid',4)");
  const mailFaults=new Map([[1,"timeout"],[2,"bounce"],[3,"temporary"]]);
  const a=await tick({mailFaults});
  assert.deepEqual([inbox.size,a.pendingMail,a.reviewMail],[2,2,1]);
  await tick({mailFaults});
  assert.equal((await one("SELECT count(*) n FROM s2_mail_attempts")).n,4);
  for(const delay of [30,60,120]){
    assert.equal((await one("SELECT next_try-created delay FROM s2_mail_attempts WHERE mail=3 ORDER BY attempt DESC LIMIT 1")).delay,delay);
    await run("UPDATE s2_mail_attempts SET next_try=0 WHERE next_try IS NOT NULL");
    await tick({mailFaults});
  }
  const b=await tick();
  assert.deepEqual([inbox.size,b.pendingMail,b.reviewMail],[2,0,2]);
  assert.equal((await one("SELECT attempts FROM s2_delivery_state WHERE id=3")).attempts,4);
  assert.equal((await one("SELECT count(*) n FROM s2_receipts")).n,2);
});

import {recover} from "../apps/finance/recovery.js";
for(const resolution of ["retry","replace"])
test("round 14 external loss file and separated review for "+resolution,async t=>{
  const {ready,db,run,one,send,post,rotate,vote,ctx}=await setup(t);
  const {tick,emit}=localRunner(t,db);
  await ready();await fundBuyer(run,send,post);await approved(run);await rotate();
  const consent=await vote();await post(6,consent);await post(7,consent);
  const op=(action,extra={})=>handle(ctx(3),{expectedAdmin:uid(3,"A"),id:"1",action,...extra});
  const tx=emit(1401,17500000,true,"external");
  await op("claim");await op("register",{tx});await tick();
  const replacement=resolution==="replace"?emit(1402,17500000,true):undefined;
  const act=(i,action)=>recover(ctx(i),{expectedAdmin:uid(i,"A"),action,reason:"fixture reviewed",
    verified:"yes",id:"1",caseId:"1",attempt:"1",kind:"external",tx,resolution,replacement});
  await act(2,"request");
  await assert.rejects(act(2,"approve"));
  await assert.rejects(act(1,"approve"),/candidate_denied/);
  const file={action:"recoveryFile",id:1,reference:"CASE-1401",loss:resolution==="retry"?17500000:0,
    recovered:0,pursuit:resolution==="retry"?"open":"not_applicable",otherPayment:resolution==="replace"};
  await post(2,{...file,otherPayment:!file.otherPayment},409);
  await post(2,{...file,loss:file.loss+1},409);
  await post(3,file,403);await post(2,file);await post(2,file,409);
  await act(1,"approve");await assert.rejects(act(1,"approve"));
  const row=await one("SELECT status,attempt FROM withdrawals");
  assert.deepEqual([row.status,row.attempt],[resolution==="retry"?"approved":"broadcast",2]);
  assert.equal((await one("SELECT reserved FROM funds WHERE id=1")).reserved,20000000);
  assert.equal((await one("SELECT tx FROM payout_cases WHERE decision='approve'")).tx,tx);
  assert.equal((await one("SELECT coalesce(sum(outstanding),0) n FROM s2_open_losses")).n,file.loss);
  if(resolution==="retry"){
    await assert.rejects(op("claim"));
    const adjustment=(kind,amount,reference,status=200)=>post(1,{action:"adjust",target:1,kind,amount,reference},status);
    const sign=(id,status=200)=>post(2,{action:"adjustReview",id,verdict:"approve"},status);
    const attach=(id,kind,amount,reference,event,status=200)=>post(1,{action:"proof",id,proof:{target:1,kind,amount,reference,event}},status);
    const stale=await adjustment("writeoff",17500000,"REF-LOSS");
    await attach(stale.id,"writeoff",17500000,"REF-LOSS",null);
    let idx=1450,previousEvent;
    for(const ref of ["REF-ONE1","REF-TWO2"]){
      const {id}=await adjustment("recover",5000000,ref);
      await sign(id,409);
      const tx=emit(++idx,5000000);
      await tick();
      const event=(await one("SELECT id FROM s2_event_ids WHERE tx=?",tx)).id;
      if(previousEvent)await attach(id,"recover",5000000,ref,previousEvent,409);
      previousEvent=event;
      await attach(id,"recover",4999999,ref,event,409);
      await attach(id,"recover",5000000,ref,event);
      await assert.rejects(run("UPDATE s2_proofs SET payload='{}' WHERE adjustment=?",id),/candidate_denied/);
      const page=await (await send(2,null,url.href)).text();
      assert.match(page,/SHA-256/);
      await post(1,{action:"adjustReview",id,verdict:"approve"},403);
      await sign(id);await sign(id,409);
    }
    await sign(stale.id,409);
    await adjustment("recover",7500001,"REF-OVER",409);
    const final=await adjustment("writeoff",7500000,"REF-REST");
    await attach(final.id,"writeoff",7500000,"REF-REST",null);
    await sign(final.id);
    const exported=await (await send(2,null,url.href+"?export=recovery")).text();
    assert.match(exported,/writeoff/);assert.doesNotMatch(exported,/REF-REST|0x[a-f0-9]{40}/);
    assert.equal((await send(3,null,url.href+"?export=recovery")).status,403);
    const loss=await one("SELECT * FROM s2_loss_ledger");
    assert.deepEqual([loss.remaining,loss.recovered_later,loss.written_off],[0,10000000,7500000]);
    assert.equal((await one("SELECT reserved FROM funds WHERE id=1")).reserved,20000000);
  }
  else{
    await tick();await tick();
    assert.equal((await one("SELECT count(*) n FROM withdrawal_events WHERE status='paid'")).n,1);
  }
});

test("round 14 bilingual notification previews use local links with no private coordinates",()=>{
  for(const kind of ["paid","delivery","refund","settled","withdraw_pending","withdraw_checking","withdraw_paid","withdraw_released"]){
    const {html,text,fromName}=previewMail({id:1,ref:14,account:1,kind});
    assert.equal(fromName,"JSwb3");
    assert.match(html,kind.startsWith("withdraw_")?/href="\/s2\/statement"/:/href="\/s2\/history#order-14"/);
    for(const body of [html,text]){
      assert.match(body,/#14/);assert.match(body,/仅限模拟资金/);assert.match(body,/Test funds only/);
      assert.doesNotMatch(body,/@|https?:|<script|0x[a-f0-9]{40}/);
    }
  }
});

import {pairedNodes} from "../scripts/s2-mock-chain.mjs";
test("round 15 node switch, missing log compensation and finalized fork protection",async t=>{
  const {ready,db,run,one}=await setup(t);
  await ready();await waitingOrder(run);
  const a=mockChain({tip:201}),b=mockChain({tip:201});
  const nodes=pairedNodes(a,b);
  const read=t.mock.method(globalThis,"fetch",nodes.read);
  const tick=()=>cycle(db,{...nodes,read},new Map());
  a.emit(1501,100000000);
  await assert.rejects(tick(),/node_gap/);
  assert.equal((await one("SELECT count(*) n FROM scan_progress")).n,0);
  b.emit(1501,100000000);
  a.failOnce("eth_chainId","disconnect");
  await tick();assert.ok(nodes.switched());
  const fork=pairedNodes(mockChain({tip:301,forkAt:201}),mockChain({tip:301,forkAt:201}));
  const switched=t.mock.method(globalThis,"fetch",fork.read);
  await assert.rejects(cycle(db,{...fork,read:switched},new Map()),/fork_conflict/);
  assert.equal((await one("SELECT height FROM scan_progress")).height,201);
  assert.equal((await one("SELECT count(*) n FROM chain_events WHERE status='credited'")).n,1);
});

test("round 15 missing third snapshot denied and offsetting mismatch cannot be approved",async t=>{
  const {post,close,review}=await setup(t);
  await post(1,{...close(),business:null},400);
  const dirty=close();
  dirty.book.buckets.available="32500001";dirty.book.buckets.fees="7499999";
  await review((await post(1,dirty)).id,409);
  await review((await post(1,close(2))).id);
});

test("round 15 durable simulated acceptance survives fresh inbox and bounce needs independent review",async t=>{
  const {db,ready,run,one,post}=await setup(t);
  await ready();
  const read=t.mock.method(globalThis,"fetch",mockChain().read);
  await run("INSERT INTO s2_mail(account,kind,ref) VALUES(1,'paid',1),(2,'paid',2)");
  await cycle(db,{read},new Map(),{mailFaults:new Map([[1,"timeout"],[2,"bounce"]])});
  await run("UPDATE s2_mail_attempts SET next_try=0 WHERE mail=1");
  const inbox=new Map();
  await cycle(db,{read},inbox);assert.equal(inbox.size,0);
  const {id}=await post(1,{action:"adjust",target:2,kind:"redeliver",amount:0,reference:"REF-MAIL"});
  await cycle(db,{read},inbox);assert.equal(inbox.size,0);
  await post(2,{action:"adjustReview",id,verdict:"approve"});
  await cycle(db,{read},inbox);await cycle(db,{read},inbox);
  assert.equal(inbox.size,1);
  assert.equal((await one("SELECT count(*) n FROM s2_receipts")).n,2);
});

test("round 15 queued mail drains in bounded batches after lease recovery",async t=>{
  const {db,ready,run,one}=await setup(t);
  await ready();
  await run(`WITH RECURSIVE q(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM q WHERE n<125)
    INSERT INTO s2_mail(account,kind,ref) SELECT 1,'paid',n FROM q`);
  await run("INSERT INTO s2_runner VALUES(1,'stale',0)");
  const {tick,inbox}=localRunner(t,db);
  for(const remaining of [75,25,0,0])assert.equal((await tick()).pendingMail,remaining);
  assert.equal(inbox.size,125);
  assert.equal((await one("SELECT count(*) n FROM s2_receipts")).n,125);
});

test("round 16 fork stays paused until two actors approve and original checkpoint is restored",async t=>{
  const {db,ready,post,one,send,run}=await setup(t);
  await ready();
  const normal=mockChain({tip:201}),fork=mockChain({tip:201,forkAt:201});
  let active=normal;
  const nodes=pairedNodes({read:(...args)=>active.read(...args)},{read:(...args)=>active.read(...args)});
  const read=t.mock.method(globalThis,"fetch",nodes.read);
  const tick=()=>cycle(db,{...nodes,read},new Map());
  await tick();active=fork;
  await assert.rejects(tick(),/fork_conflict/);
  const page=await (await send(1,null,url.href)).text();
  assert.match(page,/区块冲突/);
  await assert.rejects(order(run,1),/candidate_denied/);
  const {id}=await post(1,{action:"forkRequest",id:1});
  const approve={action:"forkReview",id,verdict:"approve"};
  await post(1,approve,403);
  await assert.rejects(tick(),/review_required/);
  await post(2,approve);
  await assert.rejects(tick(),/fork_conflict/);
  active=normal;await tick();
  assert.ok((await one("SELECT cleared FROM s2_forks")).cleared);
  await post(2,approve,409);
  await order(run,2);
});

test("round 16 dual RPC outage and interrupted DB write retain backlog through concurrent restart",async t=>{
  const {db,ready,run,one,send,post}=await setup(t);
  await ready();await waitingOrder(run);
  const a=mockChain({tip:201}),b=mockChain({tip:201});
  for(const node of [a,b]){node.emit(1601,100000000);node.failOnce("eth_chainId","disconnect");}
  const nodes=pairedNodes(a,b);
  const read=t.mock.method(globalThis,"fetch",nodes.read),inbox=new Map();
  const tick=()=>cycle(db,{...nodes,read},inbox);
  await run("INSERT INTO s2_mail(account,kind,ref) VALUES(1,'withdraw_pending',9)");
  await assert.rejects(tick(),/eth_chainId transport type error/);
  assert.equal(inbox.size,0);
  let interrupted=false;
  const faulty=new Proxy(db,{get(target,key){
    if(key==="batch")return async rows=>{interrupted=true;throw Error("database_unavailable");};
    const method=target[key];return typeof method==="function"?method.bind(target):method;
  }});
  await assert.rejects(cycle(faulty,{...nodes,read},inbox),/database_unavailable/);
  assert.ok(interrupted);
  assert.equal((await one("SELECT count(*) n FROM scan_progress")).n,0);
  const results=await Promise.all([tick(),tick(),tick()]);
  assert.ok(results.some(x=>x.busy));
  await tick();
  assert.equal((await one("SELECT count(*) n FROM chain_events WHERE status='credited'")).n,1);
  assert.equal((await one("SELECT count(*) n FROM s2_receipts")).n,3);
  assert.equal(inbox.size,3);
  assert.equal((await one("SELECT sum(mismatch) n FROM s2_balances")).n,0);
  await run("INSERT INTO s2_mail(account,kind,ref) VALUES(1,'withdraw_pending',10)");
  await cycle(db,{...nodes,read},inbox,{mailFaults:new Map([[4,"bounce"]])});
  assert.match(await (await send(1,null,url.href)).text(),/申请补投/);
  assert.doesNotMatch(await (await send(3,null,url.href)).text(),/申请补投|导出脱敏调整记录/);
  const {id}=await post(1,{action:"adjust",target:4,kind:"redeliver",amount:0,reference:"REF-TEST"});
  assert.match(await (await send(2,null,url.href)).text(),/adjustReview/);
  await post(2,{action:"adjustReview",id,verdict:"approve"});
  await tick();assert.equal(inbox.size,4);
});

test("round 17 version change requires both users, preserves existing history and rejects stale sessions",async t=>{
  const {ready,run,one,send,post}=await setup(t);
  await ready();await order(run,1);
  const update={action:"termsVersion",version:2,zh:"模拟条款第二版",en:"Simulation revision two"};
  await post(2,update,403);await post(1,update);await post(1,update,409);
  assert.equal((await send(5,null,origin+"/s2/security")).status,403);
  const accept=(i,version,expectedUser=uid(6-i))=>send(i,{version,expectedUser,accept:"yes"},origin+"/s2/terms?lang=en");
  assert.equal((await send(5,null,origin+"/my/balance")).status,403);
  assert.match(await (await send(5,null,origin+"/s2/history")).text(),/order-1/);
  assert.match(await (await send(5,null,origin+"/s2/terms")).text(),/模拟条款第二版/);
  assert.equal((await accept(5,1)).status,409);
  assert.equal((await accept(5,2,uid(2))).status,409);
  assert.equal((await accept(5,2)).status,200);
  assert.equal((await accept(5,2)).status,409);
  await assert.rejects(order(run,2),/launch_paused/);
  assert.equal((await accept(4,2)).status,200);
  await order(run,2);
  assert.equal((await one("SELECT count(*) n FROM s2_acceptances WHERE account=1")).n,2);
  await assert.rejects(run("DELETE FROM s2_terms WHERE version=1"),/candidate_denied/);
});

test("round 17 zero-impact permanent fork needs explicit case approval and leaves original immutable",async t=>{
  const {ready,db,post,one}=await setup(t);
  await ready();
  const normal=mockChain({tip:201}),fork=mockChain({tip:201,forkAt:201});
  let active=normal;
  const nodes=pairedNodes({read:(...args)=>active.read(...args)},{read:(...args)=>active.read(...args)});
  const read=t.mock.method(globalThis,"fetch",nodes.read);
  const poll=()=>cycle(db,{...nodes,read},new Map());
  await poll();active=fork;
  await assert.rejects(poll(),/fork_conflict/);
  const {id}=await post(1,{action:"forkRequest",id:1});
  const reference="FORK-1701";
  await post(1,{action:"investigate",id,reference});
  const approval={action:"forkReview",id,verdict:"approve"};
  await post(2,approval,409);
  await post(2,{...approval,reference});
  assert.equal((await poll()).reanchored,201);
  await poll();
  assert.equal((await one("SELECT hash FROM s2_anchors")).hash,word(201));
  assert.equal((await one("SELECT hash FROM s2_checkpoints")).hash,word(100201));
});

test("round 17 S1 rollback checks prior withdrawal with both nodes and preserves reserve on disagreement",async t=>{
  const {ready,db,ctx,run,send,post,change,rotate,vote,one}=await setup(t);
  await ready();await fundBuyer(run,send,post);await approved(run);await rotate();
  const consent=await vote();await post(6,consent);await post(7,consent);
  const a=mockChain(),b=mockChain(),nodes=pairedNodes(a,b);
  const read=t.mock.method(globalThis,"fetch",nodes.read);
  const poll=()=>cycle(db,{...nodes,read},new Map());
  const op=(action,extra={})=>handle(ctx(3),{expectedAdmin:uid(3,"A"),id:"1",action,...extra});
  await op("claim");await op("register",{tx:a.emit(1702,17500000,true)});
  await change({stage:"S1",members:[]});
  await poll();
  assert.equal((await one("SELECT reserved FROM funds WHERE id=1")).reserved,20000000);
  b.emit(1702,17500000,true);
  await poll();await poll();
  assert.equal((await one("SELECT count(*) n FROM withdrawal_events WHERE status='paid'")).n,1);
  assert.equal((await one("SELECT stage FROM launch_current")).stage,"S1");
});

test("round 17 warranty after redelivery and acceptance does not settle twice",async t=>{
  const {ready,run,post,send,one}=await setup(t);
  await ready();await order(run,1);
  await run(`UPDATE orders SET state='paid',terms='{"kind":"app","warrantyDays":7}',paid_at=unixepoch(),
    coupon_discount=0,payable_amount=original_amount WHERE id=1`);
  const act=async(i,action,cycle,status=200)=>{
    const reply=await send(i,{action,id:"1",cycle,expectedUser:uid(6-i),reason:"fixture"},origin+"/s2/aftercare");
    assert.equal(reply.status,status);
  };
  await act(4,"deliver",0);await act(5,"complaint",0);
  await post(1,{action:"arbitrate",id:1,decision:"redeliver"});
  await act(4,"deliver",1);await act(5,"confirm",0,409);await act(5,"confirm",1);
  await act(5,"complaint",1);
  assert.equal((await one("SELECT phase FROM disputes WHERE id=2")).phase,"warranty");
  await post(1,{action:"arbitrate",id:2,decision:"refund"},409);
  await post(1,{action:"arbitrate",id:2,decision:"handled"});
  await act(5,"complaint",1,409);
  assert.equal((await one("SELECT count(*) n FROM settlements")).n,1);
  assert.equal((await one("SELECT sum(mismatch) n FROM s2_balances")).n,0);
});

test("round 17 overdue duty escalates once, requires recovery receipt and independent closure",async t=>{
  const {ready,run,db,one,post}=await setup(t);
  await ready();
  const now=Math.floor(Date.now()/1000);
  const receive=m=>({key:m.key,accepted:true});
  await tick(db,receive,now);
  const {id}=await one("SELECT id FROM s2_alert_state WHERE active=1 AND code='scan_stale'");
  await tick(db,receive,now+900);await tick(db,receive,now+901);
  assert.equal((await one("SELECT count(*) n FROM s2_duty WHERE step='escalate' AND alert=?",id)).n,1);
  await post(1,{action:"duty",id,step:"ack"});
  await post(2,{action:"duty",id,step:"resolve"},409);
  await run("INSERT INTO scan_progress VALUES('BEP20','t','a',100,unixepoch())");
  await tick(db,receive,now+905);
  await post(1,{action:"duty",id,step:"resolve"},409);
  await post(2,{action:"duty",id,step:"resolve"});
  assert.equal((await one("SELECT count(*) n FROM s2_duty WHERE alert=?",id)).n,3);
});

test("round 17 rollback verifies a pending original-route refund exactly once",async t=>{
  const {ready,env,db,one,ctx,post,rotate,vote,run,change,send}=await setup(t);
  await ready();await waitingOrder(run);
  const a=mockChain(),b=mockChain(),nodes=pairedNodes(a,b);
  const read=t.mock.method(globalThis,"fetch",nodes.read);
  const poll=()=>cycle(db,{...nodes,read},new Map());
  const wrong=a.emit(1710,41000000);b.emit(1710,41000000);
  await scan(env.DB,configurations(env)[0]);
  await run("INSERT INTO payment_reviews VALUES('BEP20',?,1,2,unixepoch(),'fixture')",wrong);
  const ref=String((await one("SELECT rowid n FROM chain_events WHERE tx=?",wrong)).n);
  const act=(i,action,extra={})=>depositAction(ctx(i),{id:"1",action,ref,previous:"0",index:"1",
    tx:wrong,expectedAdmin:uid(i,"A"),reason:"fixture",kind:"refund",verified:"yes",...extra});
  await act(2,"request");await act(1,"approve");await rotate();
  const data=await vote("refund");await post(6,data);await post(7,data);await act(3,"claim");
  const [flight]=await auditRows(send,"exceptions");
  assert.deepEqual([flight.kind,flight.missing,flight.micros],["refund",1,41000000]);
  await act(3,"register",{hash:a.emit(1711,41000000,true)});
  await change({stage:"S1",members:[]});
  await poll();
  assert.equal((await one("SELECT state FROM deposit_actions")).state,"checking");
  b.emit(1711,41000000,true);
  await poll();await poll();
  assert.equal((await one("SELECT count(*) n FROM deposit_history WHERE state='refunded'")).n,1);
  assert.equal((await one("SELECT count(*) n FROM s2_entries")).n,0);
});

test("round 17 affected historical payment blocks even approved checkpoint changes",async t=>{
  const {ready,db,post,one,run}=await setup(t);
  await ready();await waitingOrder(run);
  const old=mockChain({tip:201}),fork=mockChain({tip:201,forkAt:201});
  old.emit(1712,100000000,false,"normal",201);
  let active=old;
  const nodes=pairedNodes({read:(...args)=>active.read(...args)},{read:(...args)=>active.read(...args)});
  const read=t.mock.method(globalThis,"fetch",nodes.read);
  const poll=()=>cycle(db,{...nodes,read},new Map());
  await poll();active=fork;await assert.rejects(poll(),/fork_conflict/);
  const {id}=await post(1,{action:"forkRequest",id:1});
  const reference="FORK-1712";
  await post(1,{action:"investigate",id,reference});
  await post(2,{action:"forkReview",id,verdict:"approve",reference});
  await assert.rejects(poll(),/candidate_denied|impact_review/);
  assert.equal((await one("SELECT cleared FROM s2_forks")).cleared,null);
  assert.equal((await one("SELECT count(*) n FROM s2_reanchors")).n,0);
  assert.equal((await one("SELECT state FROM orders")).state,"paid");
});

async function auditRows(send,name,i=2){
  const r=await send(i,null,url.href+"?export="+name);
  assert.equal(r.status,200);
  assert.equal(r.headers.get("cache-control"),"no-store");
  return (await r.json()).rows;
}

test("round 18 revoked consent survives version changes and requires current independent review",async t=>{
  const {ready,send,post,run,one}=await setup(t);
  await ready();await order(run,1);
  const consent=(step,revision,version=1)=>send(5,{step,revision,version,expectedUser:uid(1),accept:"yes"},origin+"/s2/terms");
  assert.equal((await consent("withdraw",0)).status,200);
  assert.equal((await consent("withdraw",0)).status,409);
  await assert.rejects(order(run,2),/launch_paused/);
  assert.equal((await send(5,null,origin+"/s2/history")).status,200);
  assert.equal((await consent("apply",1)).status,200);
  const review={action:"consentReview",id:2,verdict:"approve"};
  await post(1,review,403);
  await post(1,{action:"termsVersion",version:2,zh:"模拟",en:"demo"});
  await post(2,review,409);
  assert.equal((await consent("accept",2,2)).status,409);
  assert.equal((await consent("apply",2,2)).status,200);
  await post(2,{...review,id:3,verdict:"reject"});
  assert.equal((await consent("apply",4,2)).status,200);
  await post(2,{...review,id:5});await post(2,{...review,id:5},409);
  assert.ok(await one("SELECT 1 FROM s2_eligible WHERE id=1"));
  assert.equal((await send(3,null,url.href+"?export=consent")).status,403);
  assert.deepEqual((await auditRows(send,"consent")).filter(x=>x.account===1).map(x=>x.step),
    ["accept","withdraw","apply","apply","reject","apply","approve"]);
  await assert.rejects(run("DELETE FROM s2_consent_log"),/candidate_denied/);
});

test("round 18 affected payment reconciles a signed difference without clearing the fork",async t=>{
  const {ready,run,db,one,send,post}=await setup(t);
  await ready();await waitingOrder(run);
  const a=mockChain({tip:201}),b=mockChain({tip:201});
  for(const node of [a,b])node.emit(1801,100000000,false,"normal",201);
  const nodes=pairedNodes(a,b),read=t.mock.method(globalThis,"fetch",nodes.read);
  await cycle(db,{...nodes,read},new Map());
  await run("INSERT INTO s2_forks(height,expected,observed) VALUES(201,?,?)",word(201),word(100201));
  const [q]=await auditRows(send,"exceptions");
  assert.equal(q.kind,"deposit");
  const item={action:"finding",snapshot:q.snapshot,observed:0,reference:"CASE-1801"};
  await post(2,item,403);await post(1,{...item,snapshot:q.snapshot+"x"},409);
  const {id}=await post(1,item);
  const review={action:"findingReview",id,verdict:"approve"};
  await post(1,review,403);await post(2,review);await post(2,review,409);
  assert.equal((await auditRows(send,"findings"))[0].difference,-100000000);
  assert.equal((await one("SELECT state FROM orders")).state,"paid");
  assert.equal((await one("SELECT cleared FROM s2_forks")).cleared,null);
});

test("round 18 missing hash escalates and late registration invalidates the investigation snapshot",async t=>{
  const {ready,run,one,send,post,rotate,vote,ctx}=await setup(t);
  await ready();await fundBuyer(run,send,post);await approved(run);await rotate();
  const consent=await vote();await post(6,consent);await post(7,consent);
  await run("UPDATE withdrawals SET status='processing',handler=3,suggested=?,started=unixepoch()-1801 WHERE id=1",payout);
  const [q]=await auditRows(send,"exceptions");
  assert.equal(q.missing,1);assert.equal(q.overdue,1);
  assert.ok(await one("SELECT 1 FROM s2_signals WHERE code='payout_unknown'"));
  const {id}=await post(1,{action:"finding",snapshot:q.snapshot,observed:0,reference:"CASE-1802"});
  await handle(ctx(3),{expectedAdmin:uid(3,"A"),id:"1",action:"register",tx:word(1802)});
  await post(2,{action:"findingReview",id,verdict:"approve"},409);
  assert.equal((await one("SELECT reserved FROM funds WHERE id=1")).reserved,20000000);
});

test("round 18 assigned duty survives escalation, failed delivery and authorized replay",async t=>{
  const {db,one,post,send,run}=await setup(t);
  const now=Math.floor(Date.now()/1000);
  const fail=()=>{throw Error("simulated");};
  await tick(db,fail,now);
  const {id}=await one("SELECT id FROM s2_alert_state WHERE code='scan_stale'");
  const assignment={action:"assignDuty",id,assignee:2};
  await post(1,{...assignment,assignee:3},409);await post(1,assignment);await post(1,assignment,409);
  for(const dt of [30,90,210,450,900])await tick(db,fail,now+dt);
  await post(1,{action:"duty",id,step:"ack"},409);
  await post(2,{action:"duty",id,step:"ack"});
  await post(1,{action:"retry",id});
  await tick(db,m=>({key:m.key,accepted:true}),now+901);
  const attempts=(await auditRows(send,"attempts")).filter(a=>a.alert===id);
  assert.deepEqual(attempts.map(a=>a.outcome),["retry","retry","retry","retry","failed","accepted"]);
  assert.equal(attempts.at(-1).replay,(await auditRows(send,"replays"))[0].id);
  assert.ok(await one("SELECT 1 FROM s2_duty WHERE alert=? AND step='escalate'",id));
  await assert.rejects(run("DELETE FROM s2_attempt_log"),/candidate_denied/);
});

test("round 18 multi-day warranty preserves evidence metadata and rejects an expired complaint",async t=>{
  const {ready,run,send,post,mf,cookies}=await setup(t);
  await ready();await order(run,1);await order(run,2);
  await run(`UPDATE orders SET state='paid',terms='{"kind":"app","warrantyDays":7}',paid_at=unixepoch()-691200,
    coupon_discount=0,payable_amount=original_amount`);
  const act=async(i,id,action,extra={},status=200)=>{
    const r=await send(i,{expectedUser:uid(6-i),id,cycle:0,action,...extra},origin+"/s2/aftercare");
    assert.equal(r.status,status,await r.text());
  };
  for(const id of ["1","2"]){await act(4,id,"deliver");await act(5,id,"confirm");}
  await run("UPDATE settlements SET posted=unixepoch()-CASE order_id WHEN 1 THEN 518400 ELSE 604800 END");
  await act(5,"2","complaint",{},409);
  const batch=crypto.randomUUID();
  const jpeg=await sharp({create:{width:2,height:2,channels:3,background:"blue"}}).jpeg().toBuffer();
  const response=await mf.dispatchFetch(origin+"/s2/evidence?id=1&slot=0&cycle=0&batch="+batch,
    {method:"POST",headers:{Cookie:cookies[5],Origin:origin,"X-User":uid(1)},body:jpeg});
  assert.equal(response.status,200);
  await act(5,"1","complaint",{batch,count:1});
  await post(1,{action:"arbitrate",id:1,decision:"handled"});
  const [row]=await auditRows(send,"warranty");
  assert.equal(row.expires-row.posted,604800);
  assert.ok(row.sealed<=row.opened&&row.opened<=row.decided&&row.opened<row.expires);
  const archive=await post(1,{action:"sealReport",report:"warranty"});
  assert.equal((await send(2,null,url.href+"?export=warranty&archive="+archive.id)).status,200);
  assert.equal(row.bytes,jpeg.length);
  assert.equal(row.hash,Buffer.from(await crypto.subtle.digest("SHA-256",jpeg)).toString("hex"));
  const page=await (await send(5,null,origin+"/s2/history")).text();
  assert.match(page,/证据件数 1/);assert.match(page,/质保已到期/);
});

test("round 18 audit pages enforce report permissions, page bounds and stable ordering",async t=>{
  const {ready,send,run}=await setup(t);
  await ready();
  for(let n=2;n<=6;n++){
    await run("INSERT INTO s2_terms(version,zh,en) VALUES(?,'模拟','demo')",n);
    await run("INSERT INTO s2_acceptances(account,version,locale) SELECT id,?,'en' FROM users",n);
  }
  const get=(i,page)=>send(i,null,url.href+"?export=consent&page="+page);
  assert.equal((await get(3,1)).status,403);
  assert.equal((await get(1,0)).status,400);
  const a=await (await get(2,1)).json(),b=await (await get(2,2)).json();
  assert.equal(a.more,true);assert.equal(b.more,false);
  assert.equal(new Set([...a.rows,...b.rows].map(r=>r.account+"/"+r.version)).size,126);
});

import {digest as auditDigest} from "../apps/worker/auth/crypto.js";
async function exceptionFixture(t){
  const s=await setup(t);
  await s.ready();await waitingOrder(s.run);
  const a=mockChain({tip:201}),b=mockChain({tip:201});
  for(const node of [a,b])node.emit(1901,100000000,false,"normal",201);
  const nodes=pairedNodes(a,b),read=t.mock.method(globalThis,"fetch",nodes.read);
  await cycle(s.db,{...nodes,read},new Map());
  await s.run("INSERT INTO s2_forks(height,expected,observed) VALUES(201,?,?)",word(201),word(100201));
  return {...s,q:(await auditRows(s.send,"exceptions"))[0]};
}

test("round 19 independent mock import validates checksum and compares both directions",async t=>{
  const {post,q,one}=await exceptionFixture(t);
  const data={source:"fixture-BEP20-97",batch:"SIM-1901",entries:[
    {kind:q.kind,target:q.target,tx:q.tx,micros:90000000},{kind:"refund",target:7,tx:word(8),micros:88}]};
  const item={action:"importStatement",...data,checksum:await auditDigest(JSON.stringify(data))};
  await post(2,item,403);await post(1,{...item,source:"unknown"},400);
  await post(1,{...item,checksum:"changed"},409);
  await post(1,{...item,entries:[data.entries[0],data.entries[0]]},400);
  const rows=JSON.parse((await post(1,item)).comparison);
  assert.equal(rows.find(x=>x.result==="amount").difference,-10000000);
  assert.ok(rows.some(x=>x.result==="external_only"));
  await post(1,item,409);
  data.batch="SIM-1902";data.entries.shift();
  const next=await post(1,{action:"importStatement",...data,checksum:await auditDigest(JSON.stringify(data))});
  assert.ok(JSON.parse(next.comparison).some(x=>x.result==="local_only"));
  assert.equal((await one("SELECT state FROM orders")).state,"paid");
});

test("round 19 returned investigation retains original age across handover and escalates only once",async t=>{
  const {db,post,q,one,run}=await exceptionFixture(t);
  const item={action:"finding",snapshot:q.snapshot,observed:0,reference:"CASE-1901"};
  await post(1,item);
  await post(2,{action:"findingReview",id:1,verdict:"reject"});
  const {id}=await post(1,{...item,reference:"CASE-1902"});
  const assign={action:"handover",id,revision:0,assignee:2};
  await post(1,{...assign,assignee:3},409);
  await post(1,assign);await post(1,assign,409);
  const {opened}=await one("SELECT opened FROM s2_case_queue");
  const ok=m=>({key:m.key,accepted:true});
  for(const dt of [86399,86400,86401])await tick(db,ok,opened+dt);
  assert.deepEqual(await one("SELECT count(*) n,min(first_finding) first FROM s2_case_escalations"),{n:1,first:1});
  assert.ok(await one("SELECT 1 FROM s2_alert_state WHERE code='case_overdue' AND active=1"));
  await post(2,{action:"findingReview",id,verdict:"approve"});
  await tick(db,ok,opened+86402);
  assert.equal((await one("SELECT active FROM s2_alert_state WHERE code='case_overdue'")).active,0);
  await assert.rejects(run("DELETE FROM s2_handovers"),/candidate_denied/);
});

test("round 19 paused and expired access blocks trades, rechecks permissions and preserves history",async t=>{
  const {ready,post,one,run,send,db,cookies}=await setup(t);
  await ready();await order(run,1);
  const act=(i,step,revision,status)=>post(i,{action:"access",id:1,step,revision},status);
  await act(1,"pause",0);await act(1,"pause",0,409);
  await assert.rejects(order(run,2),/launch_paused/);
  assert.equal((await send(5,null,origin+"/s2/history")).status,200);
  await act(1,"request",1);await act(1,"restore",2,403);
  await run("UPDATE admin_roles SET permissions='[\"finance.read\"]' WHERE id=2");
  await act(2,"restore",2,401);
  cookies[2]=(await sessionCookie({db,url},"admin",2)).split(";")[0];
  await act(2,"restore",2,403);
  await run("UPDATE admin_roles SET permissions='[\"finance.read\",\"launch.review\"]' WHERE id=2");
  cookies[2]=(await sessionCookie({db,url},"admin",2)).split(";")[0];
  await act(2,"restore",2);await order(run,2);
  await run("INSERT INTO s2_access_events(account,step,actor,version,expires,note) VALUES(1,'restore',2,1,unixepoch(),'expiry fixture')");
  assert.equal((await one("SELECT state FROM s2_access_state WHERE id=1")).state,"expired");
  await assert.rejects(order(run,3),/launch_paused/);
  await act(1,"request",4);await act(2,"reject",5);
  assert.equal(await one("SELECT id FROM s2_eligible WHERE id=1"),null);
});

test("round 19 sealed report retains consistent pages after source changes",async t=>{
  const {ready,post,run,send}=await setup(t);
  await ready();
  for(let v=2;v<=5;v++){
    await run("INSERT INTO s2_terms(version,zh,en) VALUES(?,'模拟','demo')",v);
    await run("INSERT INTO s2_acceptances(account,version,locale) SELECT id,?,'zh' FROM users",v);
  }
  const seal={action:"sealReport",report:"consent"};
  await post(2,seal,403);
  const {id,checksum}=await post(1,seal);
  const get=(page,i=2)=>send(i,null,url.href+"?export=consent&archive="+id+"&page="+page);
  const a=await (await get(1)).json();
  await run("INSERT INTO s2_terms(version,zh,en) VALUES(6,'模拟','demo')");
  await run("INSERT INTO s2_acceptances(account,version,locale) VALUES(1,6,'zh')");
  const b=await (await get(2)).json();
  assert.deepEqual(a.manifest,b.manifest);
  assert.equal(b.rows.length,5);
  assert.equal(await auditDigest(JSON.stringify({report:"consent",rows:[...a.rows,...b.rows]})),checksum);
  assert.equal((await get(3)).status,400);assert.equal((await get(1,3)).status,403);
  await assert.rejects(run("DELETE FROM s2_archives"),/candidate_denied/);
});

test("round 19 offline node, fork freeze, failed alert and ordered recovery",async t=>{
  const {db,ready,post,one,run}=await setup(t);
  await ready();
  const normal=mockChain({tip:201}),fork=mockChain({tip:201,forkAt:201});
  let active=normal;
  const endpoint={read:(...args)=>active.read(...args)};
  const nodes=pairedNodes(endpoint,endpoint),read=t.mock.method(globalThis,"fetch",nodes.read);
  const poll=()=>cycle(db,{...nodes,read},new Map());
  await poll();
  active={read:async()=>{throw Error("offline");}};
  await assert.rejects(poll());
  active=fork;await assert.rejects(poll(),/fork_conflict/);
  await assert.rejects(order(run,1),/candidate_denied/);
  const now=Math.floor(Date.now()/1000),events=[];
  const notify=m=>{if(m.code==="fork_open")events.push(m.status);return {key:m.key,accepted:true};};
  await tick(db,()=>{throw Error("lost");},now);
  const {id}=await post(1,{action:"forkRequest",id:1});
  await post(2,{action:"forkReview",id,verdict:"approve"});
  await assert.rejects(poll(),/fork_conflict/);
  active=normal;await poll();
  await tick(db,notify,now+31);await tick(db,notify,now+32);
  assert.deepEqual(events,["DOWN","UP"]);
  assert.ok((await one("SELECT cleared FROM s2_forks")).cleared);
  await order(run,2);
});

import {readArchive} from "../candidate/s2/assurance.js";
test("round 19 simulated incomplete restore fails on missing evidence or mismatched digest",async()=>{
  const payload=JSON.stringify({report:"warranty",rows:[{id:1,slot:0,bytes:1,hash:"0".repeat(64)}]});
  const archive={report:"warranty",payload,checksum:await auditDigest(payload)};
  const files=[];
  const db={prepare:()=>({bind:()=>({first:()=>archive,all:()=>({results:files})})})};
  const read=()=>readArchive(db,new URL(url.href+"?archive=1&export=warranty"),1);
  await assert.rejects(read(),e=>e.status===409);
  files.push({part:0,data:"AA=="});
  await assert.rejects(read(),e=>e.status===409);
  archive.payload+=" ";
  await assert.rejects(read(),e=>e.status===409);
});

test("round 20 first expiry, reminder deduplication and atomic concurrent requalification",async t=>{
  const {ready,db,one,send,post}=await setup(t);
  await ready();
  const {expires}=await one("SELECT expires FROM s2_access_state WHERE id=1");
  const {created}=await one("SELECT created FROM s2_acceptances WHERE account=1");
  assert.equal(expires-created,2592000);
  const receive=m=>({key:m.key,accepted:true});
  await tick(db,receive,expires-259201);
  assert.equal(await one("SELECT 1 FROM s2_expiry_notices WHERE account=1"),null);
  await tick(db,receive,expires-259200);await tick(db,receive,expires-1);
  assert.equal((await one("SELECT count(*) n FROM s2_expiry_notices WHERE account=1")).n,1);
  const items=[];
  for(const id of [1,2,3]){
    const pause=await post(1,{action:"access",id,step:"pause",revision:0});
    const request=await post(1,{action:"access",id,step:"request",revision:pause.id});
    items.push({id,revision:request.id});
  }
  const batch={action:"accessBatch",step:"restore",items};
  await post(1,batch,403);
  await post(2,{...batch,items:[items[0],items[0]]},400);
  await post(2,{...batch,items:[items[0],{id:2,revision:0}]},409);
  assert.equal((await one("SELECT count(*) n FROM s2_access_state WHERE state='pending'")).n,3);
  assert.match(await (await send(2,null,url.href)).text(),/批量恢复/);
  const responses=await Promise.all(Array.from({length:12},()=>send(2,batch)));
  assert.equal(responses.filter(r=>r.status===200).length,1);
  assert.equal(responses.filter(r=>r.status===409).length,11);
  assert.equal((await one("SELECT count(*) n FROM s2_access_events WHERE step='restore'")).n,3);
});

test("round 20 balance drift blocks new eligibility without losing aftercare",async t=>{
  const {ready,run,send,post,one}=await setup(t);
  await ready();await fundBuyer(run,send,post);await approved(run);
  await run("UPDATE withdrawals SET status='released',updated=unixepoch() WHERE id=1");
  await run("DELETE FROM withdrawal_events WHERE status='released'");
  assert.equal((await one("SELECT state FROM s2_access_state WHERE id=1")).state,"frozen");
  await assert.rejects(order(run,2),/launch_paused/);
  assert.equal((await send(5,null,origin+"/s2/history")).status,200);
  await post(1,{action:"access",id:1,step:"request",revision:0},409);
});

test("round 20 withdrawal burst and duplicate approvals conserve reserves after interrupted client",async t=>{
  const {ready,run,send,post,one,ctx}=await setup(t);
  await ready();await fundBuyer(run,send,post);
  const submit=n=>apply(ctx(5),{network:"BEP20",recipient:customer,amount:"25",submission:String(n).padStart(22,"0")});
  await Promise.allSettled(Array.from({length:64},(_,i)=>submit(i%16)));
  const check=()=>one("SELECT available,reserved,mismatch FROM s2_balances WHERE id=1");
  assert.deepEqual(await check(),{available:0,reserved:100000000,mismatch:0});
  assert.equal((await one("SELECT count(*) n FROM withdrawals")).n,4);
  const first=await one("SELECT submission FROM withdrawals WHERE id=1");
  assert.ok((await submit(Number(first.submission))).ok);
  const approve=()=>handle(ctx(2),{expectedAdmin:uid(2,"A"),id:"1",action:"approve",reason:"fixture"});
  const approvals=await Promise.allSettled(Array.from({length:16},approve));
  assert.equal(approvals.filter(r=>r.status==="fulfilled").length,1);
  assert.equal((await one("SELECT count(*) n FROM withdrawal_events WHERE status='approved'")).n,1);
  assert.deepEqual(await check(),{available:0,reserved:100000000,mismatch:0});
});

import {createListing} from "../apps/listings/service.js";
import {parallelProbe,recompute} from "../scripts/s2-review.mjs";

for(const kind of ["sell-app","buy-app","escrow"]){
  test("round 21 "+kind+" publication through warranty evidence, receipts and fee review",async t=>{
    const {db,ready,run,one,ctx,send,post,mf,cookies,rotate,vote}=await setup(t);
    await ready();
    const common={kind,submission:"z".repeat(22),platform:"apple",payer:"seller",warranty:"yes",warrantyDays:"7"};
    if(kind==="escrow"){
      await invite(ctx(5),{...common,kind:"app",buyer:"1@example.test",seller:"2@example.test",role:"buyer",
        amount:"100",buyerContact:"fixture",sellerContact:"fixture",delivery:"1d",conditions:"fixture"});
      await accept(ctx(4),{id:"1"});
    }else{
      const demand=kind==="buy-app",now=Math.floor(Date.now()/1000);
      const listing={...common,title:"fixture",channel:"email",contact:"test@example.test",regions:["CN"],
        category:"tools",package:"white",features:[],tracking:"none",price:"100",min:"99",max:"101",days:"1",hours:"24"};
      assert.equal((await createListing(ctx(demand?5:4),listing)).status,201);
      const {revision}=await one("SELECT revision FROM system_parameters");
      const m=await matchListing(db,1,demand?2:1,now,"fixture",revision);
      if(demand){
        const q=await submitQuote(db,m.id,1,10000,now);
        await confirmQuote(db,m.id,2,q.quote_revision,now);
      }
    }
    await run("INSERT INTO scan_progress VALUES('BEP20',?,?,100,unixepoch())",token,address);
    await reserve(ctx(5),{id:"1",network:"BEP20"});
    const {payable_amount}=await one("SELECT payable_amount FROM orders");
    const runner=localRunner(t,db,{tip:121,secondsPerBlock:1,timestamp:Math.floor(Date.now()/1000)});
    runner.emit(2101,payable_amount);
    await runner.tick();
    const act=async(i,action,extra={})=>{
      const r=await send(i,{id:"1",cycle:0,expectedUser:uid(6-i),action,...extra},origin+"/s2/aftercare");
      assert.equal(r.status,200,await r.text());
    };
    await act(4,"deliver");await act(5,"confirm");
    const batch=crypto.randomUUID(),jpeg=await sharp({create:{width:2,height:2,channels:3,background:"blue"}}).jpeg().toBuffer();
    const evidence=await mf.dispatchFetch(origin+"/s2/evidence?id=1&slot=0&cycle=0&batch="+batch,
      {method:"POST",headers:{Cookie:cookies[5],Origin:origin,"X-User":uid(1)},body:jpeg});
    assert.equal(evidence.status,200);
    await act(5,"complaint",{batch,count:1});
    await post(1,{action:"arbitrate",id:1,decision:"refund"},409);
    await post(1,{action:"arbitrate",id:1,decision:"handled"});
    await runner.tick();await runner.tick();
    assert.equal(runner.inbox.size,9);
    for(const account of [1,2]){
      const mails=[...runner.inbox.values()].filter(x=>x.account===account&&x.subject.includes("Warranty"));
      assert.equal(mails.length,2);
      assert.ok(mails.every(x=>x.html.includes("/s2/history#order-1")&&!x.html.includes(batch)));
    }
    assert.equal((await one("SELECT count(*) n FROM s2_receipts")).n,9);
    assert.equal((await auditRows(send,"warranty"))[0].bytes,jpeg.length);
    assert.equal((await one("SELECT count(*) n FROM settlements")).n,1);
    await apply(ctx(4),{amount:"20",network:"BEP20",recipient:customer,submission:"w".repeat(22)});
    const op=(i,action,extra={})=>handle(ctx(i),{expectedAdmin:uid(i,"A"),id:"1",action,...extra});
    await op(2,"approve");await rotate();
    const consent=await vote();await post(6,consent);await post(7,consent);
    await op(3,"claim");await op(3,"register",{tx:runner.emit(2103,17500000,true,"normal",116)});
    await runner.tick();await runner.tick();
    assert.equal((await one("SELECT status FROM withdrawals")).status,"paid");
    assert.equal((await one("SELECT count(*) n FROM s2_receipts")).n,11);
    const report=await recompute(db);
    assert.deepEqual(report.issues,[]);
    assert.equal(report.daily.reduce((n,r)=>n+r.platformRevenue,0),payable_amount-(kind==="escrow"?70000000:90000000)+2500000);
  });
}

test("round 21 concurrent isolated whitelist, outsider and S1 baseline probes detect drift",async t=>{
  const a=await setup(t),b=await setup(t);
  await a.ready();
  async function surface(s){
    const cookie=(await sessionCookie({db:s.db,url},"user",21)).split(";")[0];
    return {db:s.db,get:(role,path)=>role==="outsider"?s.mf.dispatchFetch(origin+path,{headers:{Cookie:cookie}}):
      s.send(role==="sender"?3:5,null,origin+path)};
  }
  const [candidate,baseline]=await Promise.all([surface(a),surface(b)]);
  const samples=await Promise.all([parallelProbe(candidate,baseline),parallelProbe(candidate,baseline)]);
  for(const result of samples)assert.equal(result.ok,true,JSON.stringify(result.codes));
  assert.equal((await parallelProbe(candidate,{...baseline,get:candidate.get})).ok,false);
  await assert.rejects(parallelProbe(candidate,candidate),/isolated_stages/);
  assert.equal((await b.one("SELECT stage FROM launch_current")).stage,"S1");
});

test("round 21 consecutive missing headers stop failover cursor, later fork preserves affected payment",async t=>{
  const {db,ready,run,one,send,post}=await setup(t);
  await ready();await waitingOrder(run);
  const options={tip:121,timestamp:Math.floor(Date.now()/1000)+5};
  const missingBlocks=new Set([97,98,99]);
  const a=mockChain({...options,missingBlocks}),b=mockChain(options);
  for(const node of [a,b])node.emit(2102,100000000,false,"normal",121);
  a.failOnce("eth_chainId","disconnect");
  const nodes=pairedNodes(a,b),read=t.mock.method(globalThis,"fetch",nodes.read);
  const poll=()=>cycle(db,{...nodes,read},new Map(),{continuous:true});
  for(const height of [97,98,99]){
    await assert.rejects(poll(),/header_gap/);
    assert.equal((await one("SELECT count(*) n FROM scan_progress")).n,0);
    assert.equal((await one("SELECT count(*) n FROM chain_events")).n,0);
    missingBlocks.delete(height);
  }
  assert.ok(nodes.switched());await poll();await poll();
  const fork=pairedNodes(mockChain({...options,forkAt:121}),mockChain({...options,forkAt:121}));
  const next=t.mock.method(globalThis,"fetch",fork.read);
  await assert.rejects(cycle(db,{...fork,read:next},new Map(),{continuous:true}),/fork_conflict/);
  const [q]=await auditRows(send,"exceptions");
  const {id}=await post(1,{action:"finding",snapshot:q.snapshot,observed:0,reference:"CASE-2102"});
  await post(2,{action:"findingReview",id,verdict:"approve"});
  assert.equal((await auditRows(send,"findings"))[0].difference,-100000000);
  assert.equal((await one("SELECT forks FROM s2_rollback_audit")).forks,1);
  assert.equal((await one("SELECT count(*) n FROM chain_events WHERE status='credited'")).n,1);
});

test("round 21 cross-day recomputation separates unresolved receipts, contract fees and settlement drift",async t=>{
  const {ready,run,one,db,ctx}=await setup(t);
  await ready();await waitingOrder(run);
  const runner=localRunner(t,db,{tip:201});
  runner.emit(2104,100000000);runner.emit(2105,4500000);
  await runner.tick();
  await deliver(ctx(4),{id:"1",cycle:0,proof:"fixture"});
  await confirmDelivery(ctx(5),{id:"1",cycle:0});
  const {posted}=await one("SELECT posted FROM settlements");
  await run("UPDATE chain_events SET block_time=? WHERE status='credited'",posted-86400);
  assert.ok((await recompute(db)).issues.includes("fee_snapshot/1"));
  await run(`UPDATE orders SET terms=json_set(terms,'$.agreedFee',30000000) WHERE id=1`);
  const r=await recompute(db);
  assert.equal(r.matched,false);
  assert.equal(r.issues.length,1);assert.match(r.issues[0],/^unresolved/);
  assert.equal(r.daily[0].closeOrders,100000000);
  assert.equal(r.daily[1].openOrders,100000000);
  assert.equal(r.daily[1].closeOrders,0);
  assert.equal(r.daily.at(-1).closeExceptions,4500000);
  assert.equal(r.daily[1].contractFee,30000000);
  await run("UPDATE settlements SET revenue=revenue+1");
  assert.ok((await recompute(db)).issues.includes("settlement/1"));
});

test("round 21 competing rollback workers drain mail, verify existing payout and preserve pending support",async t=>{
  const {ready,db,one,run,change,ctx,send,post,rotate,vote}=await setup(t);
  await ready();await waitingOrder(run);
  await run(`UPDATE orders SET terms=json_set(terms,'$.warrantyDays',7,'$.agreedFee',fee) WHERE id=1`);
  const options={tip:121,secondsPerBlock:1,timestamp:Math.floor(Date.now()/1000)};
  const a=mockChain(options),b=mockChain(options),nodes=pairedNodes(a,b);
  for(const node of [a,b])node.emit(2106,100000000);
  const read=t.mock.method(globalThis,"fetch",nodes.read);
  const boxes=[new Map(),new Map(),new Map()];
  const worker=i=>cycle(db,{...nodes,read},boxes[i]);
  await worker(0);
  await deliver(ctx(4),{id:"1",cycle:0,proof:"fixture"});
  await confirmDelivery(ctx(5),{id:"1",cycle:0});
  await apply(ctx(4),{amount:"20",network:"BEP20",recipient:customer,submission:"k".repeat(22)});
  const op=(i,action,extra={})=>handle(ctx(i),{expectedAdmin:uid(i,"A"),id:"1",action,...extra});
  await op(2,"approve");await rotate();
  const consent=await vote();await post(6,consent);await post(7,consent);
  await op(3,"claim");await op(3,"register",{tx:a.emit(2107,17500000,true,"normal",116)});
  await change({stage:"S1",members:[]});
  await run(`WITH RECURSIVE q(n) AS (VALUES(100) UNION ALL SELECT n+1 FROM q WHERE n<209)
    INSERT INTO s2_mail(account,kind,ref) SELECT 1,'paid',n FROM q`);
  const support=await send(5,{expectedUser:uid(1),id:"1",cycle:0,action:"complaint",reason:"fixture"},origin+"/s2/aftercare");
  assert.equal(support.status,200);
  await post(1,{action:"arbitrate",id:1,decision:"handled"},409);
  await assert.rejects(order(run,2),/launch_paused/);
  const first=await Promise.all([worker(0),worker(1),worker(2)]);
  assert.ok(first.some(x=>x.busy));
  assert.equal((await one("SELECT reserved FROM funds WHERE id=2")).reserved,20000000);
  b.emit(2107,17500000,true,"normal",116);
  for(const node of [a,b])node.emit(2108,15000000,false,"normal",120);
  for(let i=0;i<3;i++)await worker(i);
  const [audit]=await auditRows(send,"rollback");
  assert.deepEqual([audit.stage,audit.mail,audit.drift,audit.inflight,audit.unposted,audit.disputes],["S1",0,0,0,1,1]);
  assert.equal((await one("SELECT count(*) n FROM withdrawal_events WHERE status='paid'")).n,1);
  assert.equal((await one("SELECT count(*) n FROM chain_events")).n,1);
  assert.equal((await send(5,null,origin+"/my/balance")).status,403);
  assert.equal((await send(5,null,origin+"/s2/history")).status,200);
  const keys=boxes.flatMap(box=>[...box.keys()]);
  assert.equal(new Set(keys).size,keys.length);
  assert.equal(keys.length,(await one("SELECT count(*) n FROM s2_receipts")).n);
  const report=await recompute(db);
  assert.deepEqual(report.issues,[]);
  assert.deepEqual(report.pending.sort(),["disputes","unposted"]);
  assert.equal(report.control.unposted,1);
});

import {releasePreflight} from "../scripts/s2-review.mjs";
test("round 22 origin, stale admin session and S1 rollback preflight stay isolated",async t=>{
  const {ready,mf,db,cookies,run,change,send}=await setup(t);
  const check=async stage=>{
    const report=await releasePreflight(mf,db,cookies,stage);
    assert.equal(report.ok,true,JSON.stringify(report.results.filter(r=>!r.pass)));
    assert.equal(report.releaseApproved,false);
  };
  await check("S1");await ready();await check("S2");
  const old=cookies[2];
  await run(`UPDATE admin_roles SET permissions='["finance.read"]' WHERE id=2`);
  assert.equal((await send(2)).status,401);
  cookies[2]=(await sessionCookie({db,url},"admin",2)).split(";")[0];
  assert.equal((await send(2,null,url.href+"?export=rollback")).status,403);
  await run(`UPDATE admin_roles SET permissions='["finance.read","launch.review","withdrawals.review"]' WHERE id=2`);
  assert.equal((await mf.dispatchFetch(url.href,{headers:{Cookie:old}})).status,401);
  cookies[2]=(await sessionCookie({db,url},"admin",2)).split(";")[0];
  await change({stage:"S1",members:[]});
  await check("S1");
  await run("UPDATE app_metadata SET value='production' WHERE key='environment'");
  await assert.rejects(check("S1"),/isolated_stage/);
});

test("round 22 lost keeper device invalidates session and quorum and cannot be reassigned",async t=>{
  const {ready,post,run,one,send,rotate,vote}=await setup(t);
  await ready();await fundBuyer(run,send,post);await approved(run);await rotate();
  const data=await vote();await post(6,data);await post(7,data);
  const loss={action:"lostDevice",id:6,epoch:1,device:"D6"};
  await post(2,loss,403);await post(1,{...loss,device:"D7"},409);
  await post(1,loss);await post(1,loss,409);
  assert.equal((await send(6)).status,401);
  assert.equal((await one("SELECT count(*) n FROM s2_valid_votes")).n,0);
  const {id}=await post(1,{action:"rotate",epoch:2,members:[7,8,9].map(id=>({id,device:id===9?"D6":"D"+id}))});
  await post(2,{action:"activate",epoch:2,id},409);
  await rotate([7,8,9]);
  await post(7,data,409);
  const fresh=await vote();await post(7,fresh);await post(9,fresh);
  assert.equal((await one("SELECT count(*) n FROM s2_valid_votes")).n,2);
  await assert.rejects(run("DELETE FROM s2_device_losses"),/candidate_denied/);
});

test("round 22 affected fork plan requires correct impact, independent review and no automatic release",async t=>{
  const {post,q,one,send,run}=await exceptionFixture(t);
  const {id}=await post(1,{action:"finding",snapshot:q.snapshot,observed:0,reference:"CASE-2201"});
  await post(2,{action:"findingReview",id,verdict:"approve"});
  const {revision}=await one("SELECT revision FROM launch_current");
  const plan={action:"impactPlan",id,revision,reference:"PLAN-2201",remedy:"recover"};
  await post(2,plan,403);await post(1,{...plan,remedy:"trace"},409);
  const p=await post(1,plan);
  const sign={action:"evidenceReview",kind:"impact",id:p.id,verdict:"approve"};
  await post(1,sign,403);await post(2,sign);await post(2,sign,409);
  const [row]=await auditRows(send,"plans");
  assert.deepEqual([row.impact,row.difference,row.forks,row.automatic_release],["shortfall",-100000000,1,0]);
  assert.equal((await one("SELECT state FROM orders")).state,"paid");
  await assert.rejects(order(run,2),/candidate_denied/);
  await assert.rejects(run("UPDATE s2_impact_plans SET remedy='verify'"),/candidate_denied/);
});

async function addSources(s){
  const {db,run,cookies,post,close}=s;
  const inputs=close();
  for(const [i,kind] of ["chain","book","business"].entries()){
    const actor=i+10,role=i+100;
    await run("INSERT INTO admin_roles(id,name,permissions) VALUES(?,?,?)",role,"fixture "+kind,JSON.stringify(["finance.read","s2.source."+kind]));
    await run("INSERT INTO admins(id,username,password_hash,totp_ciphertext,last_totp_step,role_id) VALUES(?,?,'mock','mock',1,?)",actor,"fixture"+kind,role);
    cookies[actor]=(await sessionCookie({db,url},"admin",actor)).split(";")[0];
    const data=inputs[kind];
    const request={action:"sourceReceipt",kind,data,version:1,checksum:await auditDigest(JSON.stringify(data))};
    await post(1,request,403);
    await post(actor,{...request,checksum:"wrong"},409);
    await post(actor,request);await post(actor,request,409);
  }
  return inputs;
}

test("round 22 three source digests bind a closed day to distinct contributors and immutable signoff",async t=>{
  const s=await setup(t);
  const {ready,post,send,run}=s;
  await ready();
  const data=await addSources(s);
  assert.equal((await send(10)).status,403);
  const bind={...data,action:"bindDaily",id:1};
  await post(1,{...bind,version:2},409);
  const changed=structuredClone(bind);changed.business.orders[0].credit="94999999";
  await post(1,changed,409);
  const {id}=await post(1,bind);
  const sign={action:"evidenceReview",kind:"daily",id,verdict:"approve"};
  await post(1,sign,403);await post(10,sign,403);await post(2,sign);await post(2,sign,409);
  assert.equal((await auditRows(send,"sources")).length,3);
  assert.equal((await auditRows(send,"signoffs"))[0].reviewer,2);
  await assert.rejects(run("DELETE FROM s2_evidence_votes"),/candidate_denied/);
  await assert.rejects(run("UPDATE s2_sources SET checksum='wrong'"),/candidate_denied/);
});

test("round 22 disabling an independent source blocks pending signoff",async t=>{
  const s=await setup(t);
  await s.ready();
  const data=await addSources(s);
  const {id}=await s.post(1,{...data,action:"bindDaily",id:1});
  await s.run("UPDATE admins SET enabled=0 WHERE id=11");
  const sign={action:"evidenceReview",kind:"daily",id,verdict:"approve"};
  await s.post(2,sign,409);
  await s.run("UPDATE admins SET enabled=1 WHERE id=11");
  await s.post(2,sign,409);
});

test("round 22 fork plan becomes stale after new chain evidence even if amount is unchanged",async t=>{
  const {post,q,one,run,send}=await exceptionFixture(t);
  const {id}=await post(1,{action:"finding",snapshot:q.snapshot,observed:q.micros+1,reference:"CASE-2202"});
  await post(2,{action:"findingReview",id,verdict:"approve"});
  const {revision}=await one("SELECT revision FROM launch_current");
  const plan=await post(1,{action:"impactPlan",id,revision,reference:"PLAN-2202",remedy:"trace"});
  assert.match(await (await send(2)).text(),/PLAN-2202/);
  await run("UPDATE chain_events SET block_time=block_time+1");
  await post(2,{action:"evidenceReview",kind:"impact",id:plan.id,verdict:"approve"},409);
  assert.equal((await auditRows(send,"plans"))[0].stale,1);
  assert.equal((await one("SELECT cleared FROM s2_forks")).cleared,null);
});

import {reportCatalog} from "../candidate/s2/report-catalog.js";
test("round 23 bilingual navigation covers every report and enforces export scope",async t=>{
  const {send,ready}=await setup(t);
  await ready();
  assert.equal(new Set(reportCatalog.map(r=>r[0])).size,19);
  for(const lang of ["zh","en"]){
    const page=await (await send(1,null,url.href+"?lang="+lang)).text();
    for(const [,anchor] of page.matchAll(/href="#([\w-]+)"/g))assert.ok(page.includes('id="'+anchor+'"'),anchor);
    for(const [key,zh,en] of reportCatalog)assert.ok(page.includes('?export='+key+'&amp;page=1">'+(lang==="en"?en:zh)+" JSON"),key);
    const user=await (await send(5,null,origin+"/my?lang="+lang)).text();
    for(const path of ["/s2/terms","/my/balance","/s2/history","/s2/security","/s2/statement"]){
      assert.ok(user.includes(path+"?lang="+lang),path);
      const r=await send(5,null,origin+path+"?lang="+lang);
      assert.equal(r.status,200,path);
      assert.match(r.headers.get("cache-control"),/no-store/);
    }
  }
  for(const [key] of reportCatalog){
    const path=url.href+"?export="+key;
    assert.equal((await send(3,null,path)).status,403,key);
    assert.equal((await send(5,null,path)).status,401,key);
    const r=await send(2,null,path);
    assert.equal(r.status,200,key);
    assert.equal((await r.json()).page,1);
  }
  for(const query of ["export=missing","archive=1","export=csv&archive=1","export=plans&export=proofs","export=plans&page=1&page=2"])
    assert.equal((await send(1,null,url.href+"?"+query)).status,400,query);
});

test("round 23 denied pages preserve language and never loop back to unavailable history",async t=>{
  const {send,ready,change,run}=await setup(t);
  const read=async path=>{
    const r=await send(5,null,origin+path);
    assert.equal(r.status,403);
    assert.match(r.headers.get("cache-control"),/no-store/);
    const html=await r.text(),en=path.endsWith("=en");
    const title=en?"Page unavailable":"页面暂不可用";
    assert.ok(html.includes('<html lang="'+(en?"en":"zh-CN")+'">'));
    assert.ok(html.includes(`<title>${title}</title><main><h1>${title}</h1>`));
    return html;
  };
  assert.match(await read("/s2/history?lang=en"),/href="\/my\?lang=en"/);
  assert.match(await read("/my/balance?lang=zh"),/href="\/my\?lang=zh"/);
  await ready();await order(run,1);await change({stage:"S1",members:[]});
  assert.match(await read("/my/balance?lang=en"),/href="\/s2\/history\?lang=en"/);
  assert.equal((await send(5,null,origin+"/s2/history?lang=en")).status,200);
});

test("round 23 assigned reviewer only, duplicate votes and stale source visibility",async t=>{
  const s=await setup(t);
  const {ready,send,db,run,post,cookies}=s;
  await ready();
  const data=await addSources(s);
  const {id}=await post(1,{...data,action:"bindDaily",id:1});
  await run("INSERT INTO admins(id,username,password_hash,totp_ciphertext,last_totp_step,role_id) VALUES(20,'alternate','mock','mock',1,2)");
  cookies[20]=(await sessionCookie({db,url},"admin",20)).split(";")[0];
  const alternate=await (await send(20,null,url.href+"?lang=en")).text();
  assert.match(alternate,/Assigned reviewer #2/);
  assert.doesNotMatch(alternate,/value="evidenceReview"/);
  const sign={action:"evidenceReview",kind:"daily",id,verdict:"approve"};
  await post(20,sign,409);
  const results=await Promise.all(Array.from({length:12},()=>send(2,sign)));
  assert.equal(results.filter(r=>r.status===200).length,1);
  assert.equal(results.filter(r=>r.status===409).length,11);
  assert.equal((await auditRows(send,"proofs"))[0].state,"approve");
  await run("UPDATE admins SET enabled=0 WHERE id=11");
  const [proof]=await auditRows(send,"proofs");
  assert.deepEqual([proof.state,proof.verdict],["stale","approve"]);
});

test("round 23 eligibility loss blocks approval and claim and discards old custody votes",async t=>{
  const {ready,run,send,post,ctx,one,rotate,vote}=await setup(t);
  await ready();await fundBuyer(run,send,post);
  await apply(ctx(5),{network:"BEP20",recipient:customer,amount:"20",submission:"s".repeat(22)});
  const op=(i,action)=>handle(ctx(i),{expectedAdmin:uid(i,"A"),id:"1",action,reason:"fixture"});
  const access=(i,step,revision)=>post(i,{action:"access",id:1,step,revision});
  await access(1,"pause",0);
  await assert.rejects(op(2,"approve"),/payout_hold/);
  await access(1,"request",1);await access(2,"restore",2);
  await op(2,"approve");await rotate();
  const first=await vote();await post(6,first);await post(7,first);
  await access(1,"pause",3);
  await assert.rejects(op(3,"claim"),/payout_hold/);
  await post(6,await vote(),409);
  await access(1,"request",4);await access(2,"restore",5);
  assert.equal((await one("SELECT count(*) n FROM s2_valid_votes")).n,0);
  await post(6,first,409);
  await assert.rejects(op(3,"claim"),/custody_conflict/);
  const fresh=await vote();await post(6,fresh);await post(7,fresh);
  await op(3,"claim");
  assert.equal((await one("SELECT reserved FROM funds WHERE id=1")).reserved,20000000);
});

test("round 23 new terms invalidate votes but existing broadcasts still reconcile during a pause",async t=>{
  const {ready,run,send,post,ctx,one,rotate,vote,env}=await setup(t);
  await ready();await fundBuyer(run,send,post);await approved(run);await rotate();
  const stale=await vote();await post(6,stale);await post(7,stale);
  await post(1,{action:"termsVersion",version:2,zh:"演练",en:"test"});
  const op=(action,extra={})=>handle(ctx(3),{expectedAdmin:uid(3,"A"),id:"1",action,...extra});
  await assert.rejects(op("claim"),/payout_hold/);
  assert.equal((await send(5,{expectedUser:uid(1),version:2,accept:"yes"},origin+"/s2/terms")).status,200);
  await post(6,stale,409);
  const fresh=await vote();await post(6,fresh);await post(7,fresh);
  const emit=network(t);
  await op("claim");await op("register",{tx:emit(2301,17500000,true)});
  await post(1,{action:"access",id:1,step:"pause",revision:0});
  await reconcile(env);await reconcile(env);
  assert.equal((await one("SELECT count(*) n FROM withdrawal_events WHERE status='paid'")).n,1);
  assert.equal((await one("SELECT mismatch FROM s2_balances WHERE id=1")).mismatch,0);
});

for(const resolution of ["retry","supplement"])
test("round 24 consent and separation for "+resolution,async t=>{
  const {ready,db,run,one,send,post,rotate,vote,ctx}=await setup(t);
  const {tick,emit}=localRunner(t,db);
  await ready();await fundBuyer(run,send,post);await approved(run);await rotate();
  const consent=await vote();await post(6,consent);await post(7,consent);
  const op=(action,extra={})=>handle(ctx(3),{expectedAdmin:uid(3,"A"),id:"1",action,...extra});
  const kind=resolution==="retry"?"external":"short";
  const tx=emit(1401,kind==="short"?17000000:17500000,true,kind);
  await op("claim");await op("register",{tx});await tick();
  const act=(i,action)=>recover(ctx(i),{expectedAdmin:uid(i,"A"),action,reason:"fixture reviewed",
    verified:"yes",id:"1",caseId:"1",attempt:"1",kind,tx,resolution});
  await act(2,"request");
  await assert.rejects(act(2,"approve"));
  await assert.rejects(act(1,"approve"),/candidate_denied/);
  const file={action:"recoveryFile",id:1,reference:"CASE-1401",loss:resolution==="retry"?17500000:0,
    recovered:0,pursuit:resolution==="retry"?"open":"not_applicable",otherPayment:false};
  await post(2,{...file,otherPayment:!file.otherPayment},409);
  await post(2,{...file,loss:file.loss+1},409);
  await post(3,file,403);await post(2,file);await post(2,file,409);
  await post(1,{action:"termsVersion",version:2,zh:"演练",en:"test"});
  await assert.rejects(act(1,"approve"),/candidate_denied|payout_hold/);
  assert.equal((await one("SELECT decision FROM payout_cases")).decision,null);
  assert.equal((await one("SELECT reserved FROM funds WHERE id=1")).reserved,20000000);
  assert.equal((await send(5,{expectedUser:uid(1),version:2,accept:"yes"},origin+"/s2/terms")).status,200);
  await assert.rejects(act(2,"approve"));
  await act(1,"approve");
  await assert.rejects(act(1,"approve"));
  assert.equal((await one("SELECT attempt FROM withdrawals")).attempt,2);
});

test("round 24 consent archive at 500 rows stays intact on overflow",async t=>{
  const {ready,post,run,send,one}=await setup(t);
  await ready();
  for(let v=2;v<=24;v++){
    await run("INSERT INTO s2_terms(version,zh,en) VALUES(?,'模拟','demo')",v);
    await run("INSERT INTO s2_acceptances(account,version,locale) SELECT id,?,'zh' FROM users ORDER BY id LIMIT ?",v,v===24?17:21);
  }
  assert.equal((await one("SELECT count(*) n FROM s2_consent_audit")).n,500);
  const seal={action:"sealReport",report:"consent"};
  const {id,checksum}=await post(1,seal);
  await run("INSERT INTO s2_acceptances(account,version,locale) SELECT id,24,'zh' FROM users ORDER BY id LIMIT 1 OFFSET 17");
  await post(1,seal,413);
  const rows=[];
  for(let page=1;page<=5;page++){
    const r=await (await send(2,null,url.href+"?export=consent&archive="+id+"&page="+page)).json();
    assert.equal(r.rows.length,100);
    assert.equal(r.pageDigest,await auditDigest(JSON.stringify(r.rows)));
    rows.push(...r.rows);
  }
  assert.equal(new Set(rows.map(r=>r.account+":"+r.version)).size,500);
  assert.equal(await auditDigest(JSON.stringify({report:"consent",rows})),checksum);
});

test("XUSDT archived testnet transfer credits and settles once in a fresh isolated database",async t=>{
  const {header,event}=JSON.parse(readFileSync("test/fixtures/s2-xusdt-148781086.json","utf8"));
  const {ready,db,run,one,ctx}=await setup(t);
  await ready();
  const recipient="0x"+event.topics[2].slice(-40),start=Number(header.timestamp)-182;
  const config={rpc:"https://rpc.invalid",network:"BEP20",token:event.address,address:recipient,start:Number(header.number)};
  // Synthetic agreement only. No live order, production address binding or outgoing mail.
  await run(`INSERT INTO invitations(id,creator,recipient,buyer,seller,submission,terms,principal,payer,created_at)
    VALUES(1,1,2,1,2,'archive','{"kind":"app","agreedFee":26700}',890000,'seller',?)`,start);
  await run("UPDATE invitations SET accepted_at=? WHERE id=1",start);
  await run("UPDATE orders SET state='pay',network='BEP20',token=?,address=?,starts_at=?,coupon_discount=0,payable_amount=original_amount WHERE id=1",event.address,recipient,start);
  let fault;
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    assert.equal(url,config.rpc);
    const {id,method,params}=JSON.parse(options.body);
    if(method==="eth_getLogs"){
      assert.equal(params[0].address,event.address);
      assert.equal(params[0].topics[2],event.topics[2]);
      assert.equal(params[0].fromBlock,header.number);
      assert.equal(params[0].toBlock,header.number);
    }
    const result={eth_chainId:"0x61",eth_call:"0x12",eth_blockNumber:header.number,
      eth_getBlockByNumber:header,eth_getLogs:[event],eth_getTransactionReceipt:{
        transactionHash:event.transactionHash,status:"0x1",blockHash:header.hash,
        blockNumber:fault==="height"?"0x1":header.number,logs:[{...event,...(fault==="height"?{}:fault)}]}}[method];
    return Response.json({jsonrpc:"2.0",id,result});
  });
  for(fault of ["height",{blockHash:null},{removed:true},{transactionHash:null}]){
    await assert.rejects(scan(db,config),/Unverified transfer/);
    assert.equal(await one("SELECT height FROM scan_progress"),null);
    assert.equal(await one("SELECT status FROM chain_events"),null);
  }
  fault=null;
  await scan(db,config);
  await scan(db,config);
  assert.deepEqual(await one("SELECT count(*) n,min(final_micros) amount FROM chain_events WHERE status='credited'"),{n:1,amount:890000});
  assert.equal((await one("SELECT paid_at FROM orders")).paid_at,Number(header.timestamp));
  assert.equal((await one("SELECT count(*) n FROM order_mail WHERE event='delivery'")).n,1);
  await deliver(ctx(4),{id:"1",proof:"isolated archive delivery"});
  await confirmDelivery(ctx(5),{id:"1"});
  await scan(db,config);
  assert.deepEqual(await one("SELECT count(*) n,sum(credit) credit,sum(revenue) revenue FROM settlements"),{n:1,credit:863300,revenue:26700});
});

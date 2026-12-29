import test from "node:test";
import assert from "node:assert/strict";
import {supervise} from "../scripts/staging-supervisor.mjs";

test("poller supervisor backs off, caps retry and respects shutdown",async()=>{
  const stop=new AbortController(),delays=[];
  await supervise(async()=>null,stop.signal,async ms=>{
    delays.push(ms);
    if(delays.length===8)stop.abort();
  },()=>{});
  assert.deepEqual(delays,[1000,2000,4000,8000,16000,32000,60000,60000]);
  await assert.rejects(supervise(async()=>2,new AbortController().signal),/review/);
});

test("a fresh poll with a drained alert queue can still have an unavailable feed",async()=>{
  const {evaluate}=await import("../scripts/staging-watchdog.mjs");
  const sample={last:300001,health:"unavailable",pending:0,oldest:null};
  assert.deepEqual(evaluate(sample,300002),
    {pollStale:false,feedUnavailable:true,overdue:false,pending:0});
  assert.equal(evaluate({...sample,health:"ok"},300002).feedUnavailable,false);
  assert.equal(evaluate({...sample,health:null},300002).feedUnavailable,true);
  assert.equal(evaluate(sample,480001).pollStale,true);
  assert.equal(evaluate(sample,300000).pollStale,true);
  assert.equal(evaluate({...sample,pending:1,oldest:1},300001).overdue,true);
});

test("poller bounds feed bytes and matches SQL freshness in whole seconds",async()=>{
  const {readFeed}=await import("../scripts/staging-poller.mjs");
  const check=(name,scheduled,health="ok")=>({name,scheduled,health});
  const rows=await readFeed(Response.json([
    check("TRC20",9100),check("BEP20",9099),check("negative_balance",5500),
    check("duplicate_payout",5499),check("TRC20",10001),check("TRC20",null),
    check("BEP20",1,"open")
  ]),()=>10000);
  assert.deepEqual(rows.map(x=>x.health),["ok","heartbeat_stale","ok","heartbeat_stale",
    "heartbeat_stale","heartbeat_stale","open"]);
  await assert.rejects(readFeed(new Response("[]",{status:503})));
  await assert.rejects(readFeed(new Response("[]",{headers:{"Content-Length":"16385"}})));
  await assert.rejects(readFeed(new Response(" ".repeat(16384)+"[]")),/too large/);
  await assert.rejects(readFeed(new Response("{")));
  assert.equal(await readFeed(Response.json({})),null);
});

test("only a complete bounded acknowledgement for the same alert confirms delivery",async()=>{
  const {confirmDelivery}=await import("../scripts/staging-response.mjs");
  const key="fixture-1";
  await confirmDelivery(Response.json({ack:key}),key);
  for(const status of [202,206,429,503])
    await assert.rejects(confirmDelivery(Response.json({ack:key},{status}),key));
  for(const body of [{ack:"fixture-2"},null,{ack:[key]},{ack:key,note:"x".repeat(16384)}])
    await assert.rejects(confirmDelivery(Response.json(body),key));
  await assert.rejects(confirmDelivery(new Response(null,{status:204}),key));
  await assert.rejects(confirmDelivery(new Response(Uint8Array.of(255)),key));
});

test("incomplete monitor snapshots cannot clear active checks or forward incident details",async()=>{
  const {observations}=await import("../scripts/staging-alerts.mjs");
  const {readFeed}=await import("../scripts/staging-poller.mjs");
  const rows=["BEP20","TRC20","settlement_mismatch","negative_balance","payout_audit_missing",
    "payout_audit_orphan","payout_role_overlap","deposit_role_overlap","duplicate_payout"]
    .map(name=>({name,health:"ok",scheduled:1000,incident:"private fixture"}));
  const valid=observations(await readFeed(Response.json(rows),()=>1000));
  assert.equal(valid.items.length,10);
  assert.ok(valid.valid);
  assert.ok(valid.items.every(item=>Object.keys(item).sort().join()==="health,name"));
  for(const input of [null,rows.slice(1),[rows[1],...rows.slice(1)],
    [{...rows[0],health:"unknown"},...rows.slice(1)],[...rows,rows[0]]])
    assert.deepEqual(observations(input),{valid:false,items:[{name:"monitor_feed",health:"unavailable"}]});
  for(const status of [202,206])await assert.rejects(readFeed(Response.json(rows,{status})));
});

test("watchdog detects a future queue timestamp even behind a recent pending event",async()=>{
  const {evaluate}=await import("../scripts/staging-watchdog.mjs");
  const sample={last:9999,health:"ok",pending:2,oldest:9500,newest:9900};
  assert.equal(evaluate(sample,10000).overdue,false);
  for(const patch of [{newest:10001},{newest:null},{newest:9000},{pending:-1},{pending:null}])
    assert.equal(evaluate({...sample,...patch},10000).overdue,true);
});

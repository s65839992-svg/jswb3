import test from "node:test";
import assert from "node:assert/strict";
import {budget,policy,queryAt,readUsage,report,sample} from "../scripts/d1-budget.mjs";
import {renderDrill} from "../scripts/isolated/remote-wrapper.mjs";
import * as mixed from "../scripts/isolated/mixed.mjs";

const at=Date.parse("2026-12-27T14:00:00Z");
const response=rowsWritten=>({data:{viewer:{accounts:[{d1AnalyticsAdaptiveGroups:[{sum:{rowsWritten}}]}]}}});
const use=(used,time=at)=>({at:time,used});

test("analytics query covers the UTC account day, including temporary or deleted DB activity",async()=>{
  const body=queryAt(at);
  assert.match(body.query,/2026-12-27T00:00:00.000Z/);
  assert.doesNotMatch(body.query,/databaseId|databaseName|mutation/i);
  const result=await readUsage("fixture",async(url,options)=>{
    assert.equal(url,"https://api.cloudflare.com/client/v4/graphql");
    assert.equal(options.redirect,"error");
    assert.deepEqual(JSON.parse(options.body),body);
    return Response.json(response(301340));
  },()=>at);
  assert.deepEqual(report(result,at),{used:301340,reset:"2026-12-28T00:00:00.000Z",
    level:"stop",reason:"quota_exhausted",charged:0,remoteAllowed:false});
});

test("missing analytics, partial data and failed access never mean zero",async()=>{
  for(const value of [null,{},response(null),response("0"),response(-1),response(1.1),
    {...response(0),errors:[{message:"partial"}]},response(Number.MAX_SAFE_INTEGER+1)])
    assert.throws(()=>sample(value,at));
  await assert.rejects(readUsage("",assert.fail));
  await assert.rejects(readUsage("fixture",async()=>new Response(null,{status:403})));
  assert.equal(report(null,at).level,"stop");
});

test("account warning and business reserve include the entire next wave",()=>{
  assert.equal(report(use(49999),at).level,"ok");
  assert.equal(report(use(50000),at).level,"warn");
  assert.equal(budget(at).check(use(49900),at,100).level,"warn");
  assert.equal(budget(at).check(use(69750),at,250).reason,"business_reserve");
  assert.equal(report(use(70000),at).level,"stop");
  assert.equal(report(use(100000),at).reason,"quota_exhausted");
  assert.equal(budget(at).check(use(0),at,230153).reason,"unbounded_wave");
});

test("reservations survive delayed analytics and stop before exceeding the run cap",()=>{
  const guard=budget(at);
  for(let i=0;i<20;i++){
    const result=guard.check(use(10,at+i),at+i,250);
    assert.equal(result.charged,(i+1)*250);
    assert.equal(result.level,i>=15?"warn":"ok");
    assert.equal(result.remoteAllowed,false);
  }
  assert.equal(guard.check(use(10,at+21),at+21,1).reason,"drill_cap");
  assert.equal(guard.check(use(20,at+22),at+22).level,"stop");
  assert.equal(budget(at,5000).check(use(0),at,1).reason,"drill_cap");
});

test("clock anomalies, stale data, reuse and day rollover latch stop",()=>{
  for(const stamp of [at+1,at-60001,at-86400000])
    assert.equal(budget(at).check(use(1,stamp),at,1).reason,"invalid_usage");
  const g=budget(at);
  g.check(use(12),at,10);
  assert.equal(g.check(use(12),at,10).reason,"fresh_sample_required");
  const h=budget(at);
  h.check(use(123),at);
  assert.equal(h.check(use(122,at+1),at+1).reason,"usage_regressed");
  const next=Date.parse("2026-12-28T00:00:00Z");
  const end=budget(at);
  assert.equal(end.check(use(0,next),next,1).reason,"new_day");
  assert.equal(end.check(use(1,next+1),next+1,1).level,"stop");
});

test("no remote write entry even with healthy quota and valid legacy arguments",()=>{
  assert.equal(policy.remotePaused,true);
  assert.throws(()=>renderDrill("a".repeat(48),Date.now()+60000),/paused/);
  assert.deepEqual(Object.keys(mixed),["localFixture"]);
  assert.equal(budget(at).check(use(0),at,1).remoteAllowed,false);
});

test("watch emits a warning, then stops polling without another request",async()=>{
  const {monitor}=await import("../scripts/d1-budget.mjs");
  const states=[],values=[49000,50000,70000,0];
  const code=await monitor({watch:true,clock:()=>at,read:async()=>use(values.shift()),
    emit:state=>states.push(state.level),sleep:async()=>{}});
  assert.equal(code,2);
  assert.deepEqual(states,["ok","warn","stop"]);
  assert.deepEqual(values,[0]);
});

test("failed telemetry stops immediately without exposing provider diagnostics",async()=>{
  const {monitor}=await import("../scripts/d1-budget.mjs");
  const code=await monitor({watch:true,clock:()=>at,read:async()=>{throw Error("private fixture");},
    sleep:assert.fail,emit:state=>assert.deepEqual(state,{level:"stop",reason:"analytics_unavailable",remoteAllowed:false})});
  assert.equal(code,2);
});

test("a clock rollback stops even with a sample inside the age window",()=>{
  const guard=budget(at);
  guard.check(use(1),at+100);
  assert.equal(guard.check(use(1),at+50).reason,"clock_regressed");
});

test("quota warning retries use the same key, stop escalates once, payload is redacted",async()=>{
  const {quotaNotice}=await import("../scripts/d1-notice.mjs");
  const attempts=[];
  const emit=quotaNotice("https://fixture.invalid",async(url,options)=>{
    assert.equal(options.redirect,"error");
    const data=JSON.parse(options.body);
    assert.equal(options.headers["Idempotency-Key"],data.key);
    assert.deepEqual(Object.keys(data).sort(),["day","environment","key","level","name"]);
    attempts.push(data);
    if(attempts.length===1)throw Error("lost ack");
    return Response.json({ack:data.key});
  },()=>at);
  for(const level of ["ok","warn","warn","stop","stop"])await emit({level,token:"never include"});
  assert.deepEqual(attempts.map(x=>x.level),["warn","warn","stop"]);
  assert.deepEqual(attempts[0],attempts[1]);
  assert.notEqual(attempts[1].key,attempts[2].key);
});

test("unacknowledged quota notices stop the monitor and coordinator",async()=>{
  const {quotaNotice}=await import("../scripts/d1-notice.mjs");
  const {coordinator}=await import("../scripts/d1-coordinator.mjs");
  const {monitor}=await import("../scripts/d1-budget.mjs");
  assert.throws(()=>quotaNotice("http://fixture.invalid"));
  let calls=0;
  const emit=quotaNotice("https://fixture.invalid",async()=>{
    calls++;
    return Response.json({ack:"wrong"});
  },()=>at);
  const read=async()=>use(51000),clock=()=>at;
  assert.equal(await monitor({watch:true,clock,read,emit,sleep:assert.fail}),2);
  const guard=coordinator({baseline:{day:Math.floor(at/86400000),charged:0},clock,read,onState:emit});
  const result=await guard.submit({id:"one",rows:40});
  assert.equal(result.level,"stop");
  assert.equal(result.charged,40);
  assert.equal(calls,4);
});

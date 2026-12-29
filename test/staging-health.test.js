import {status,gapEvidence} from "../scripts/staging-health-status.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {DatabaseSync} from "node:sqlite";
import {monitor,inbox,probe,diagnose} from "../scripts/staging-health.mjs";
test("staging-only probe persists transitions across receipt loss and process restart",async t=>{
 const dir=mkdtempSync(tmpdir()+"/staging-health-");
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const health=environment=>probe(async(url,init)=>{
   assert.equal(url,"https://jswb3-staging.bitmorgan.workers.dev/api/health");
   assert.equal(init.redirect,"manual");
   return Response.json({status:"ok",environment,schemaVersion:"1",accountsSchemaVersion:"2"});
 });
 let queue=monitor(dir),target=inbox(dir);
 queue.observe(1,await health("staging"));
 queue.observe(2,await health("other"));
 queue.observe(3,await health("other"));
 assert.throws(()=>queue.flush(e=>{target.receive(e);return "lost";}));
 queue.close();target.close();
 queue=monitor(dir);target=inbox(dir);
 queue.observe(4,await probe(async()=>Response.error()));
 queue.observe(5,await health("staging"));
 queue.observe(180005,"ok");
 queue.flush(target.receive);
 queue.close();target.close();
 assert.equal(status(dir,180006).pending,0);
 assert.equal(status(dir,360005).stale,true);
 assert.equal(status(dir,1).stale,true);
 assert.equal(status(dir,180006).recent.length,5);
 const db=new DatabaseSync(dir+"/inbox.sqlite",{readOnly:true});
 assert.deepEqual(db.prepare("SELECT state FROM alerts ORDER BY rowid").all().map(x=>x.state),["invalid","unavailable","ok","gap","ok"]);
 db.close();
});

import {relay} from "../scripts/staging-health-relay.mjs";
test("remote queue survives local acknowledgements, lost replies, gaps and rollback",async t=>{
 const dir=mkdtempSync(tmpdir()+"/relay-b17-");
 const source=monitor(dir),local=inbox(dir);
 const start=()=>relay(dir+"/watch.sqlite",dir+"/relay.sqlite");
 let bridge=start();
 t.after(()=>{bridge.close();local.close();source.close();rmSync(dir,{recursive:true,force:true});});
 source.observe(1000,"invalid");source.flush(local.receive);
 const url="https://fixture.invalid",received=new Map();
 const send=async(_,opts)=>{
   const event=JSON.parse(opts.body);
   assert.equal(opts.redirect,"error");
   assert.equal(opts.headers["Idempotency-Key"],event.key);
   received.set(event.key,event.health);
   return Response.json({ack:event.key});
 };
 bridge.collect(1001);
 await assert.rejects(bridge.flush(url,async(...args)=>{await send(...args);return Response.json({ack:"wrong"});}));
 bridge.close();bridge=start();
 assert.equal(bridge.collect(181000).stale,1);
 bridge.collect(181001);
 source.observe(181002,"ok");bridge.collect(181003);
 assert.equal(await bridge.flush(url,send),0);
 assert.deepEqual([...received.values()],["invalid","stale","gap","ok","resumed"]);
 const altered=new DatabaseSync(dir+"/watch.sqlite");
 altered.exec("DELETE FROM event");altered.close();
 assert.throws(()=>bridge.collect(181004),/history/);
});

test("desktop samples bound retention and omit error text, bodies and headers",async t=>{
 const dir=mkdtempSync(tmpdir()+"/monitor-diagnostic-");
 const q=monitor(dir);
 t.after(()=>{q.close();rmSync(dir,{recursive:true,force:true});});
 let at=100;
 for(const [code,category] of [["EAI_AGAIN","dns"],["ETIMEDOUT","timeout"],["ECONNRESET","connection"],["CERT_BAD","tls"],["x","network"]]){
   const sample=await diagnose(async()=>{throw new Error("secret",{cause:{code}});});
   assert.equal(sample.category,category);
   q.observe(at++,sample.state,sample);
 }
 for(const [http,category] of [[302,"redirect"],[500,"http"],[200,"body"]]){
   const sample=await diagnose(async()=>new Response("secret",{status:http,headers:{location:"https://fixture.invalid"}}));
   assert.equal(sample.category,category);
   q.observe(at++,sample.state,sample);
 }
 assert.ok(!JSON.stringify(status(dir,at)).includes("secret"));
 assert.equal(status(dir,at).incident.reasons.reduce((sum,r)=>sum+r.samples,0),8);
 const good=await diagnose(async()=>Response.json({status:"ok",environment:"staging",schemaVersion:"1",accountsSchemaVersion:"2"}));
 q.observe(at,good.state,good);
 assert.equal(status(dir,at).incident.recovered,at);
 const later=at+15*86400000;
 const sample=await diagnose(async()=>Response.json({environment:"other"}));
 q.observe(later,sample.state,sample);
 assert.deepEqual(status(dir,later).diagnostics.map(d=>d.category),["schema"]);
});

test("resume after sleep preserves more than eight transitions and separates remote evidence",t=>{
  const dir=mkdtempSync(tmpdir()+"/s1-replay-");
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const q=monitor(dir);
  const sample=at=>q.observe(at,"ok",{state:"ok",category:"healthy",status:200,elapsed:1});
  for(let i=0;i<7;i++)sample(60001+300000*i);
  q.close();
  const view=status(dir,1860002,60001);
  assert.equal(view.recent.length,12);
  assert.deepEqual(view.recent.map(x=>x.state),Array(6).fill(["gap","ok"]).flat());
  assert.equal(status(dir,1860002,360001).recent.length,10);
  assert.throws(()=>status(dir,1860002,1860003));
  const tick={dimensions:{datetimeMinute:new Date(120000).toISOString(),status:"success"},sum:{requests:1,errors:0}};
  const [first,second]=gapEvidence(view.gaps,[tick]);
  assert.ok(first.serviceBinding.ok);
  assert.equal(second.serviceBinding.missing,1);
  assert.equal(gapEvidence(view.gaps,[tick,tick])[0].serviceBinding.ok,false);
  assert.equal(gapEvidence(view.gaps,[{...tick,sum:{requests:1,errors:1}}])[0].serviceBinding.ok,false);
  assert.throws(()=>gapEvidence([{from:null,at:360001}],[]));
});

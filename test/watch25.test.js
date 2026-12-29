import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import watch,{watchSchema,observe} from "../scripts/isolated/watch25.mjs";
test("remote staging watch is read-only on the app and bounded on the clone",async t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(watchSchema);
 let up=true,requests=0;
 const env={START:"1000",TARGET:{async fetch(req){
   requests++;
   assert.equal(req.method,"GET");
   assert.equal(req.redirect,"manual");
   assert.equal(req.url,"https://jswb3-staging.bitmorgan.workers.dev/api/health");
   return up?Response.json({status:"ok",environment:"staging",schemaVersion:"1",accountsSchemaVersion:"2"}):Response.error();
 }},DRILL:{prepare:sql=>({bind:(at,state)=>({first:()=>db.prepare(sql).get({1:at,2:state})})})}};
 const run=at=>watch.scheduled({scheduledTime:at*1000},env);
 const count=()=>db.prepare("SELECT count(*) n FROM b17_watch25").get().n;
 await run(999);await run(605800);
 assert.equal(requests,0);
 await run(1000);await run(1000);await run(1600);assert.equal(count(),1);
 up=false;await assert.rejects(run(2200),/health/);await assert.rejects(run(2800));
 up=true;await run(3400);await run(25000);assert.equal(count(),4);
 assert.equal(await observe({fetch:async()=>new Response(null,{status:302})}),"unavailable");
 assert.equal(await observe({fetch:async()=>Response.json({environment:"other"})}),"invalid");
 for(let i=1;i<=70;i++){up=!up;if(up)await run(25000+i*600);else await assert.rejects(run(25000+i*600));}
 assert.equal(count(),64);
});

import {report} from "../scripts/isolated/watch-report.mjs";
test("watch report distinguishes startup, intermittent gaps, incidents, expiry and full log",()=>{
 const start=1000,ok=at=>({at,state:"ok"}),bad=at=>({at,state:"unavailable"});
 assert.equal(report([],start,1200).status,"waiting");
 assert.equal(report([],start,1901).status,"stale");
 assert.equal(report([ok(1200)],start,1400).status,"observed");
 assert.equal(report([bad(1200)],start,1400).status,"incident");
 const audit=report([bad(1200),bad(22800),ok(46000)],start,46100);
 assert.deepEqual([audit.openings,audit.closed,audit.gaps],[1,1,1]);
 assert.equal(report([ok(1200)],start,605800).status,"expired");
 assert.equal(report(Array.from({length:64},(_,i)=>ok(start+i*300)),start,25000).status,"capacity");
 for(const rows of [[bad(1200),ok(1199)],[ok(999)],[ok(1300)],[{at:1200,state:"unexpected"}]])
   assert.throws(()=>report(rows,start,1200));
});

import {compareInterval} from "../scripts/isolated/watch-report.mjs";
test("binding successes never dismiss an independent desktop outage",()=>{
 const compare=(requests,errors=0)=>compareInterval({state:"unavailable",at:1798439037910},
   {state:"ok",at:1798442234251},[{sum:{requests,errors},dimensions:{status:"success"}}]);
 assert.deepEqual(compare(11),{durationMs:3196341,expected:11,success:11,errors:0,result:"paths_disagree"});
 assert.equal(compare(10).result,"insufficient_evidence");
 assert.equal(compare(12).result,"insufficient_evidence");
 assert.equal(compare(11,1).result,"remote_errors");
 assert.throws(()=>compare(1,2));
});

import {alertQueue} from "../scripts/staging-alerts.mjs";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
test("watch25 replays transitions once and keeps feed failures separate across restart",async t=>{
 const dir=mkdtempSync(tmpdir()+"/watch25-"),file=dir+"/queue";
 const endpoint="https://receiver.invalid";
 let q=alertQueue(file,"watch25");
 t.after(()=>{q.close();rmSync(dir,{recursive:true,force:true});});
 const rows=[{at:1798428120,state:"unavailable"},{at:1798428420,state:"ok"}];
 let now=1798448600000;
 assert.ok(q.observe(rows,now));
 assert.equal(q.status().pending,2);
 let key;
 await assert.rejects(q.flush(endpoint,async(_,opts)=>{
   key=JSON.parse(opts.body).key;
   return Response.json({ack:"wrong"});
 }));
 assert.deepEqual(q.receipts(),[]);
 assert.throws(()=>alertQueue(file,"ledger"),/profile/);
 q.close();q=alertQueue(file,"watch25");
 assert.ok(q.observe(rows,++now));
 await assert.rejects(q.flush("https://other.invalid",assert.fail),/receiver changed/);
 assert.equal(q.status().pending,2);
 assert.equal(q.observe(rows.slice(1),++now),false);
 assert.equal(q.observe([{...rows[0],state:"ok"},rows[1]],++now),false);
 assert.throws(()=>q.observe(rows,now),/clock/);
 q.observe(rows,++now);
 now+=3000000;
 q.observe(rows,now);
 rows.push({at:Math.floor(now/1000),state:"ok"});
 q.observe(rows,++now);
 q.observe(rows,1799032195000);
 const events=[];
 assert.equal(await q.flush(endpoint,async(_,opts)=>{
   const event=JSON.parse(opts.body);
   events.push(event);
   return Response.json({ack:event.key});
 }),0);
 assert.equal(events[0].key,key);
 q.close();q=alertQueue(file,"watch25");
 const delivered=q.receipts().filter(r=>r.name==="watch_target");
 assert.equal(delivered[0].key,key);
 assert.deepEqual(delivered.map(r=>r.health),["unavailable","ok"]);
 assert.equal(q.status().pending,0);
 const states=name=>events.filter(e=>e.name===name).map(e=>e.health);
 assert.deepEqual(states("watch_target"),["unavailable","ok"]);
 assert.deepEqual(states("watch_feed"),["unavailable","ok","heartbeat_stale","ok","unavailable"]);
});

test("missed heartbeat and recovery between exports survive delayed collection",async t=>{
 const q=alertQueue(":memory:","watch25");
 t.after(()=>q.close());
 const first=1798428120,last=first+23500;
 const rows=[first,last].map(at=>({at,state:"ok"}));
 q.observe(rows,last*1000);
 q.observe(rows,last*1000+1);
 const events=[];
 await q.flush("https://receiver.invalid",async(_,options)=>{
   const event=JSON.parse(options.body);
   events.push([event.name,event.health,event.seen]);
   return Response.json({ack:event.key});
 });
 assert.deepEqual(events,[["watch_feed","heartbeat_stale",(first+22501)*1000],["watch_feed","ok",last*1000]]);
});

test("overlapping watch consumers cannot dispatch the same alert concurrently",async t=>{
 const dir=mkdtempSync(tmpdir()+"/watch-lock-"),file=dir+"/queue";
 const a=alertQueue(file,"watch25"),b=alertQueue(file,"watch25");
 t.after(()=>{a.close();b.close();rmSync(dir,{recursive:true,force:true});});
 a.observe([{at:1798428120,state:"unavailable"}],1798428120000);
 const url="https://receiver.invalid";
 let release;
 const paused=new Promise(resolve=>{release=resolve;});
 const sending=a.flush(url,async(_,opts)=>{
   await paused;
   return Response.json({ack:JSON.parse(opts.body).key});
 });
 await assert.rejects(b.flush(url,assert.fail),/in progress/);
 release();
 assert.equal(await sending,0);
 assert.equal(await b.flush(url,assert.fail),0);
 assert.equal(b.receipts().length,1);
});

import {auditDelivery} from "../scripts/isolated/watch-report.mjs";
test("receiver evidence must match both the incident and the recovery",()=>{
 const rows=[{at:1798428120,state:"unavailable"},{at:1798428420,state:"ok"},{at:1798450020,state:"ok"}];
 const local=rows.slice(0,2).map(({at,state},i)=>({name:"watch_target",key:"fixture-"+i,
   health:state,seen:at*1000,acked:at*1000+500}));
 const remote=local.map(({acked,...r})=>({...r,environment:"staging"}));
 const audit=events=>auditDelivery(rows,1798427395,1798450100,local,events);
 assert.throws(()=>auditDelivery(rows,1798427395,1798450100,[{...local[0],acked:local[1].acked+1},local[1]],remote),/Unconfirmed/);
 assert.deepEqual(audit(remote),{matched:2,closed:1,status:"observed"});
 for(const events of [remote.slice(1),[...remote,remote[1]],[remote[0],{...remote[1],health:"unavailable"}],
   [remote[0],{...remote[1],environment:"other"}]])assert.throws(()=>audit(events));
});

import {auditWatch,withinAckBudget} from "../scripts/isolated/watch-audit.mjs";
test("independent audit refuses pending, outdated or mismatched feed evidence",async t=>{
 const dir=mkdtempSync(tmpdir()+"/audit-watch-"),file=dir+"/queue";
 const q=alertQueue(file,"watch25");
 t.after(()=>{q.close();rmSync(dir,{recursive:true,force:true});});
 const rows=[{at:1798428120,state:"unavailable"},{at:1798428420,state:"ok"}];
 const events=[];
 const now=Math.max(Math.ceil(Date.now()/1000)+10,1798451000);
 const audit=()=>auditWatch(file,rows,events,now);
 q.observe(rows,1798428420000);
 q.observe(null,1798428420001);
 q.observe(rows,1798428420002);
 assert.throws(audit,/pending/);
 await q.flush("https://receiver.invalid",async(_,opts)=>{
   const event=JSON.parse(opts.body);
   events.push(event);
   return Response.json({ack:event.key});
 });
 assert.equal(audit().feedEvents,2);
 assert.ok(Number.isSafeInteger(audit().maxFeedAckMs));
 assert.equal(audit().matched,2);
 const original=events[0].id;
 events[0].id=events[1].id;
 assert.throws(audit,/sequence mismatch/);
 events[0].id=original;
 assert.ok(audit().maxTargetAckMs>=300000);
 assert.equal(audit().current,false);
 assert.throws(()=>auditWatch(file,rows.slice(1),events,now),/export/);
 events.find(e=>e.name==="watch_feed").health="ok";
 assert.throws(audit,/feed/);
 events.pop();
 assert.throws(audit,/Incomplete/);
});

test("healthy samples alone cannot certify a notification round trip",t=>{
 const dir=mkdtempSync(tmpdir()+"/green-watch-"),file=dir+"/queue";
 const q=alertQueue(file,"watch25");
 t.after(()=>{q.close();rmSync(dir,{recursive:true,force:true});});
 const rows=[{at:1798428120,state:"ok"}];
 q.observe(rows,1798428120000);
 const report=auditWatch(file,rows,[],1798428121);
 assert.equal(report.current,true);
 assert.equal(report.roundTrip,false);
});

test("a late replay proves transport but cannot pass a tighter ACK budget",()=>{
 const replay={feedEvents:0,current:true,roundTrip:true,gaps:0,maxTargetAckMs:900001};
 assert.equal(withinAckBudget(replay,900000),false);
 assert.equal(withinAckBudget(replay,900001),true);
 assert.equal(withinAckBudget({...replay,maxTargetAckMs:null},900001),false);
 assert.equal(withinAckBudget({...replay,feedEvents:2,maxFeedAckMs:900002},900001),false);
 assert.equal(withinAckBudget({...replay,feedEvents:2,maxFeedAckMs:900001},900001),true);
 assert.throws(()=>withinAckBudget(replay,NaN),/Invalid/);
});

import {checkTicks} from "../scripts/isolated/watch-report.mjs";
test("a duplicate monitor tick cannot cover a missed tick",()=>{
  const row={dimensions:{datetimeMinute:"2026-12-29T00:02:00Z",status:"success"},sum:{requests:1,errors:0}};
  const start=Date.parse("2026-12-29T00:00:00Z")/1000;
  assert.equal(checkTicks([row],start,start+300).ok,true);
  assert.deepEqual(checkTicks([row,row],start,start+600),{expected:2,missing:1,extra:1,failures:0,ok:false});
});

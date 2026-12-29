import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {DatabaseSync} from "node:sqlite";
import {alertQueue} from "../scripts/staging-alerts.mjs";

test("external monitor queues transitions across restarts and requires exact receipts",async t=>{
  const dir=mkdtempSync(tmpdir()+"/jswb3-alert-");
  const db=new DatabaseSync(":memory:");
  const open=()=>alertQueue(dir+"/consumer.db");
  let queue=open();
  t.after(()=>{queue.close();db.close();rmSync(dir,{recursive:true,force:true});});
  db.exec(readFileSync("migrations/0026_monitor_state.sql","utf8"));
  const read=()=>db.prepare(readFileSync("scripts/staging-monitor.sql","utf8")).all();
  const healthy=read().map(row=>({...row,health:"ok"}));
  const fault=healthy.map(row=>row.name==="BEP20"?{...row,health:"open",incident:"do not transmit"}:row);
  queue.observe(healthy,1);
  queue.observe(fault,2);
  queue.observe(fault,3);
  queue.observe(healthy,2);
  const url="https://fixture.invalid/";
  const delivered=new Map();
  const send=async(_,options)=>{
    const event=JSON.parse(options.body);
    assert.equal(event.key,options.headers["Idempotency-Key"]);
    assert.equal(options.redirect,"error");
    assert.ok(!options.body.includes("do not transmit"));
    delivered.set(event.key,event.health);
    return Response.json({ack:event.key});
  };
  await assert.rejects(queue.flush(url,async(...args)=>{await send(...args);throw Error("lost response");}));
  queue.close();
  queue=open();
  queue.observe(healthy,4);
  for(const status of [202,429,503,200]){
    await assert.rejects(queue.flush(url,async()=>Response.json({ack:"wrong"},{status})));
  }
  assert.equal(await queue.flush(url,send),0);
  assert.deepEqual([...delivered.values()],["open","ok"]);
  assert.equal(queue.observe([],5),false);
  assert.equal(queue.observe(healthy,6),true);
  assert.equal(await queue.flush(url,send),0);
  assert.deepEqual([...delivered.values()],["open","ok","unavailable","ok"]);
});

test("HTTPS receiver acknowledges a retry after the consumer restarts",async t=>{
  const {execFileSync}=await import("node:child_process");
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec(readFileSync("migrations/0026_monitor_state.sql","utf8"));
  const read=db.prepare(readFileSync("scripts/staging-monitor.sql","utf8"));
  const seed=db.prepare("INSERT INTO monitor_state VALUES(?,unixepoch(),unixepoch(),NULL,0)");
  for(const {name} of read.all())seed.run(name);
  const samples=[read.all()];
  for(const change of ["incident='scan_stale'","unavailable=1","unavailable=0,incident=NULL"]){
    db.exec("UPDATE monitor_state SET "+change+" WHERE name='BEP20'");
    samples.push(read.all());
  }
  const output=execFileSync(process.execPath,["scripts/staging-receiver-drill.mjs"],{
    input:JSON.stringify(samples),encoding:"utf8",timeout:30000});
  assert.match(output,/acknowledged: 3/);
});

test("polling is serial and retries a failed feed alert before clearing",async t=>{
  const {poll}=await import("../scripts/staging-poller.mjs");
  const queue=alertQueue(":memory:");
  t.after(()=>queue.close());
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec(readFileSync("migrations/0026_monitor_state.sql","utf8"));
  const rows=db.prepare(readFileSync("scripts/staging-monitor.sql","utf8")).all().map(r=>({...r,health:"ok"}));
  let cycle=0;
  const events=[],results=[];
  await poll({queue,interval:5,limit:5,read:async()=>{
    cycle++;
    if(cycle<3)throw Error("feed down");
    return rows;
  },deliver:()=>queue.flush("https://fixture.invalid/",async(_,opts)=>{
    const event=JSON.parse(opts.body);
    events.push(event);
    if(cycle===1)return new Response(null,{status:503});
    return Response.json({ack:event.key});
  }),onCycle:r=>results.push(r.pending)});
  assert.deepEqual(results,[null,0,0,0,0]);
  assert.equal(events[0].key,events[1].key);
  assert.deepEqual(events.map(e=>e.health),["unavailable","unavailable","ok"]);
});

test("one unavailable alert does not suppress another check or reorder its recovery",async t=>{
  const db=new DatabaseSync(":memory:");
  const queue=alertQueue(":memory:");
  t.after(()=>{queue.close();db.close();});
  db.exec(readFileSync("migrations/0026_monitor_state.sql","utf8"));
  const rows=db.prepare(readFileSync("scripts/staging-monitor.sql","utf8")).all();
  queue.observe(rows.map(r=>({...r,health:["BEP20","TRC20"].includes(r.name)?"open":"ok"})),1);
  queue.observe(rows.map(r=>({...r,health:"ok"})),2);
  let fail=true;
  const delivered=[];
  const flush=()=>queue.flush("https://fixture.invalid/",async(_,opts)=>{
    const row=JSON.parse(opts.body);
    if(fail && row.name==="BEP20")return new Response(null,{status:503});
    delivered.push(row.name+" "+row.health);
    return Response.json({ack:row.key});
  });
  await assert.rejects(flush());
  assert.deepEqual(delivered,["TRC20 open","TRC20 ok"]);
  assert.equal(queue.status().pending,2);
  fail=false;
  assert.equal(await flush(),0);
  assert.deepEqual(delivered.slice(2),["BEP20 open","BEP20 ok"]);
  assert.deepEqual(queue.status(),{pending:0,oldestMs:0});
});

test("independent watchdog distinguishes a stopped poller from stalled delivery",async t=>{
  const {inspect}=await import("../scripts/staging-watchdog.mjs");
  const dir=mkdtempSync(tmpdir()+"/jswb3-watch-"),file=dir+"/alerts.sqlite";
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  assert.throws(()=>inspect(file));
  const queue=alertQueue(file);
  try{
    assert.ok(inspect(file).pollStale);
    queue.observe(null,1);
    assert.ok(inspect(file,180001).pollStale);
    queue.observe(null,300001);
    assert.deepEqual(inspect(file,300001),{pollStale:false,feedUnavailable:true,overdue:true,pending:1});
    await queue.flush("https://fixture.invalid",async(_,o)=>Response.json({ack:JSON.parse(o.body).key}));
    assert.deepEqual(inspect(file,300002),{pollStale:false,feedUnavailable:true,overdue:false,pending:0});
    assert.ok(inspect(file,300000).pollStale);
  }finally{queue.close();}
});

test("watch25 resident poller separates stalled polling, missing feeds and target recovery",async t=>{
  const {inspect}=await import("../scripts/staging-watchdog.mjs");
  const {poll}=await import("../scripts/staging-poller.mjs");
  const dir=mkdtempSync(tmpdir()+"/watch52-"),file=dir+"/watch";
  const queue=alertQueue(file,"watch25");
  t.after(()=>{queue.close();rmSync(dir,{recursive:true,force:true});});
  const at=1798427520;
  let now=at*1000;
  t.mock.method(Date,"now",()=>now);
  const events=[],states=[],fault={at,state:"unavailable"},ok={at:at+300,state:"ok"};
  const samples=[[fault],null,[fault,ok],[fault,ok]];
  await poll({queue,interval:1,limit:4,read:async()=>samples.shift(),
    deliver:()=>queue.flush("https://receiver.invalid",async(_,init)=>{
      const e=JSON.parse(init.body);
      events.push([e.name,e.health]);
      return Response.json({ack:e.key});
    }),onCycle:()=>{
      states.push(inspect(file,now,"watch25"));
      now+=150000;
    }});
  assert.deepEqual(events,[["watch_target","unavailable"],["watch_feed","unavailable"],
    ["watch_target","ok"],["watch_feed","ok"]]);
  assert.deepEqual(states.map(s=>[s.targetUnavailable,s.feedUnavailable]),
    [[true,false],[true,true],[false,false],[false,false]]);
  assert.equal(inspect(file,now,"watch25").pollStale,false);
  assert.equal(inspect(file,now+30000,"watch25").pollStale,true);
  assert.equal(queue.status().pending,0);
});

test("resident watch reports a polling interruption after restart and retries in order",async t=>{
  const {poll}=await import("../scripts/staging-poller.mjs");
  const dir=mkdtempSync(tmpdir()+"/watch54-"),file=dir+"/watch";
  let queue=alertQueue(file,"watch25");
  t.after(()=>{queue.close();rmSync(dir,{recursive:true,force:true});});
  const first=1798427520000;
  let now=first;
  t.mock.method(Date,"now",()=>now);
  const events=[];
  const cycle=()=>poll({queue,limit:1,read:()=>[{at:first/1000,state:"ok"}],
    deliver:()=>queue.flush("https://receiver.invalid",async(_,init)=>{
      const event=JSON.parse(init.body);
      events.push(event);
      if(events.length===1)return new Response(null,{status:503});
      return Response.json({ack:event.key});
    })});
  await cycle();
  queue.close();
  queue=alertQueue(file,"watch25");
  now+=240000;
  await cycle();
  assert.equal(queue.status().pending,2);
  now+=60000;
  await cycle();
  assert.deepEqual(events[0],events[1]);
  assert.deepEqual(queue.receipts().map(e=>[e.name,e.health,e.seen]),[
    ["watch_feed","heartbeat_stale",first+180000],["watch_feed","ok",first+240000]]);
  assert.equal(queue.status().pending,0);
});

test("independent watchdog reports stopped watch25 before restart, then drains its own queue",async t=>{
  const {supervise}=await import("../scripts/staging-watchdog-poller.mjs");
  const dir=mkdtempSync(tmpdir()+"/watch55-"),source=dir+"/main",file=dir+"/side";
  const at=1798427520,rows=[{at,state:"ok"}];
  let now=at*1000;
  t.mock.method(Date,"now",()=>now);
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const sample=()=>{
    const primary=alertQueue(source,"watch25");
    primary.observe(rows,now);
    primary.close();
  };
  sample();
  const events=[];
  const options={source,file,limit:1,endpoint:"https://independent.invalid/notify",send:async(_,init)=>{
    const event=JSON.parse(init.body);
    events.push(event);
    if(events.length===1)return Response.json({ack:"wrong"});
    return Response.json({ack:event.key});
  }};
  await assert.rejects(supervise({...options,file:source}),/configuration/);
  await supervise(options);
  assert.equal(events.length,0);
  now+=180000;
  await supervise(options);
  assert.equal(events[0].health,"heartbeat_stale");
  now+=60000;
  await supervise(options);
  assert.deepEqual(events[0],events[1]);
  now+=60000;
  sample();
  await supervise(options);
  assert.deepEqual(events.map(e=>e.name+":"+e.health),
    ["poll_stale:heartbeat_stale","poll_stale:heartbeat_stale","poll_stale:ok"]);
  assert.throws(()=>alertQueue(file,"watch25"),/Dedicated/);
  const q=alertQueue(file,"watchdog");
  assert.equal(q.status().pending,0);
  assert.equal(q.receipts().length,2);
  q.close();
});

test("independent watcher distinguishes a missing queue, failed target and overdue delivery",async t=>{
  const {supervise}=await import("../scripts/staging-watchdog-poller.mjs");
  const dir=mkdtempSync(tmpdir()+"/watch56-"),source=dir+"/primary",file=dir+"/side";
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const first=1798427520;
  let now=first*1000;
  t.mock.method(Date,"now",()=>now);
  const events=[];
  const cycle=()=>supervise({source,file,limit:1,endpoint:"https://watchdog.invalid/alert",send:async(_,init)=>{
    const event=JSON.parse(init.body);
    events.push(event.name+":"+event.health);
    return Response.json({ack:event.key});
  }});
  await cycle();
  const q=alertQueue(source,"watch25");
  t.after(()=>q.close());
  const rows=[{at:first,state:"unavailable"}];
  now++;
  q.observe(rows,now);
  await cycle();
  now+=300000;
  q.observe(rows,now);
  await cycle();
  await q.flush("https://primary.invalid/alert",async(_,init)=>Response.json({ack:JSON.parse(init.body).key}));
  now++;
  q.observe([...rows,{at:first+300,state:"ok"}],now);
  await cycle();
  assert.deepEqual(events,["watchdog_feed:unavailable","watchdog_feed:ok","target_unavailable:unavailable",
    "delivery_overdue:open","delivery_overdue:ok","target_unavailable:ok"]);
});

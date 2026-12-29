import test from "node:test";
import assert from "node:assert/strict";
import {validateEntry} from "../scripts/isolated/entry42.mjs";
import {coverage,correlateTicks} from "../scripts/isolated/watch-coverage.mjs";

test("public staging control waits before sending and stops on an unmarked response",async()=>{
  let waits=[],n=0;
  const ok=()=>new Response(null,{status:204,headers:{"X-B17-Route":"entry41"}});
  const send=async(url,init)=>{
    assert.equal(waits[0],60000);
    assert.equal(new URL(url).hostname,"jswb3-staging-b17-entry41-20261229.bitmorgan.workers.dev");
    assert.equal(init.redirect,"error");
    return ++n===9?new Response(null,{status:404}):ok();
  };
  const failed=await validateEntry(send,ms=>waits.push(ms),0);
  assert.equal(failed.ok,false);
  assert.equal(n,27);
  assert.deepEqual((await validateEntry(ok,()=>{},0)).results.map(r=>r.n),[27,360,360,360]);
});

const first=1798427520;
const tick=(at,failed=false)=>({dimensions:{datetimeMinute:new Date(at*1000).toISOString(),
  status:failed?"scriptThrewException":"success"},sum:{requests:1,errors:+failed}});
test("compressed OK history cannot mask missing or failed scheduler invocations",()=>{
  const rows=[{at:first,state:"ok"}],to=first+900;
  assert.equal(coverage([],[],first,first).consistent,false);
  const full=Array.from({length:64},(_,i)=>({at:first+i*300,state:"ok"}));
  assert.equal(coverage(full,full.map(r=>tick(r.at)),first+64*300,first+64*300).consistent,false);
  const one=coverage(rows,[tick(first),tick(first+600,true)],to,to);
  assert.deepEqual(one.gaps,[first+300]);
  const sparse=coverage(rows,[tick(first+600)],first+1200,first+1200);
  assert.deepEqual(sparse.missingRuns,[
    {from:first,until:first+600,slots:2},
    {from:first+900,until:first+1200,slots:1}
  ]);
  assert.deepEqual(sparse.failures,[]);
  const statement={at:first+300,count:1};
  const cross=items=>correlateTicks(sparse,items,first+1200);
  assert.deepEqual(cross([statement]),{workerOnly:[first+600],databaseOnly:[first+300],neither:[first,first+900]});
  assert.equal(sparse.consistent,false);
  for(const bad of [[statement,statement],[{...statement,count:2}],[{...statement,at:first+60}]])
    assert.throws(()=>cross(bad),/Ambiguous/);
  assert.deepEqual(one.conflicts,[first+600]);
  assert.equal(one.consistent,false);
  assert.throws(()=>coverage(rows,[],to,to-1),/cutoff/);
  assert.throws(()=>coverage([{at:first+1,state:"ok"}],[],to,to),/schedule/);
});
test("a recorded incident and recovery agree with the independent minute export",()=>{
  const rows=[{at:first,state:"unavailable"},{at:first+300,state:"ok"}];
  const result=coverage(rows,[tick(first,true),tick(first+300),tick(first+600)],first+900,first+900);
  assert.equal(result.consistent,true);
  assert.equal(result.counts.ok,false);
  assert.deepEqual(result.failures,[first]);
});

import {archivedWeek,proof} from "../scripts/isolated/watch-proof.mjs";
import {alertQueue} from "../scripts/staging-alerts.mjs";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";

test("watch evidence binds receipt time, scheduled checks and current feed",async t=>{
  const root=mkdtempSync(tmpdir()+"/b42-watch-"),file=root+"/queue";
  const queue=alertQueue(file,"watch25"),receiver=[];
  t.after(()=>{queue.close();rmSync(root,{recursive:true,force:true});});
  const rows=[{at:first,state:"unavailable"},{at:first+300,state:"ok"}];
  const minutes=[tick(first,true),tick(first+300),tick(first+600)];
  const to=first+900,now=to+1;
  t.mock.method(Date,"now",()=>now*1000);
  queue.observe(rows,now*1000);
  await queue.flush("https://receiver.invalid",async(_,init)=>{
    const event=JSON.parse(init.body);
    receiver.push(event);
    return Response.json({ack:event.key});
  });
  const data={rows,minutes,to,receiver};
  assert.equal(proof(file,data,1000000,now).intervalConfirmed,true);
  assert.equal(proof(file,data,900000,now).intervalConfirmed,false);
  assert.equal(proof(file,{...data,minutes:minutes.slice(0,2)},1000000,now).intervalConfirmed,false);
  assert.equal(proof(file,data,1000000,now+901).intervalConfirmed,false);
  assert.throws(()=>proof(file,{...data,receiver:[]},1000000,now),/Incomplete/);
});

test("watch25 retains earlier receipts across 260 feed transitions and a restart",async t=>{
  const root=mkdtempSync(tmpdir()+"/watch-history-"),file=root+"/queue";
  let queue=alertQueue(file,"watch25");
  t.after(()=>{queue.close();rmSync(root,{recursive:true,force:true});});
  const rows=[{at:first,state:"unavailable"},{at:first+300,state:"ok"}];
  const receiver=[],now=first+900;
  t.mock.method(Date,"now",()=>now*1000);
  for(let i=0;i<130;i++){
    queue.observe(null,(first+300)*1000+i*2);
    queue.observe(rows,(first+300)*1000+i*2+1);
  }
  const deliver=async(_,init)=>{
    const event=JSON.parse(init.body);
    receiver.push(event);
    return Response.json({ack:event.key});
  };
  for(let i=0;i<30&&queue.status().pending;i++)await queue.flush("https://receiver.invalid",deliver);
  queue.close();
  queue=alertQueue(file,"watch25");
  assert.equal(queue.receipts().length,262);
  const result=proof(file,{rows,minutes:[tick(first,true),tick(first+300),tick(first+600)],receiver,to:now},1000000,now);
  assert.equal(result.delivery.feedEvents,260);
  assert.equal(result.caughtUp,false);
  assert.equal(result.intervalConfirmed,false);
  queue.observe(rows,now*1000);
  const current=proof(file,{rows,minutes:[tick(first,true),tick(first+300),tick(first+600)],receiver,to:now},1000000,now);
  assert.equal(current.intervalConfirmed,true);
});

test("a frozen complete watch week proves historical delivery only",async t=>{
  const root=mkdtempSync(tmpdir()+"/b47-watch-"),file=root+"/queue";
  const queue=alertQueue(file,"watch25"),receiver=[];
  t.after(()=>{queue.close();rmSync(root,{recursive:true,force:true});});
  const end=1798427395+604800,to=end-55;
  const minutes=Array.from({length:2016},(_,i)=>tick(first+300*i,i===0));
  const rows=[{at:first,state:"unavailable"}];
  let clock=first;
  t.mock.method(Date,"now",()=>clock*1000);
  const capture=async at=>{
    clock=at;
    queue.observe(rows,clock*1000);
    await queue.flush("https://receiver.invalid",async(_,init)=>{
      const event=JSON.parse(init.body);
      receiver.push(event);
      return Response.json({ack:event.key});
    });
  };
  await capture(first);
  for(let i=1;i<2016;i+=72){
    rows.push({at:first+i*300,state:"ok"});
    await capture(first+i*300);
  }
  const data={rows,minutes,to,receiver};
  await capture(end-300);
  assert.equal(archivedWeek(file,data,60000,end).weekConfirmed,false);
  await capture(end-60);
  const evidence=archivedWeek(file,data,60000,end+3600);
  assert.equal(evidence.weekConfirmed,true);
  assert.equal(evidence.residentWeekConfirmed,false);
  assert.ok(evidence.cadence.interruptions>0);
  assert.equal(proof(file,data,60000,end+3600).intervalConfirmed,false);
  assert.throws(()=>archivedWeek(file,data,60000,end-1),/Incomplete/);
  assert.equal(archivedWeek(file,{...data,minutes:minutes.slice(1)},60000,end).weekConfirmed,false);
});

test("one-minute polling across a restart covers the archived week",async t=>{
  const root=mkdtempSync(tmpdir()+"/watch53-"),file=root+"/queue";
  let queue=alertQueue(file,"watch25");
  t.after(()=>{queue.close();rmSync(root,{recursive:true,force:true});});
  const rows=[],minutes=[],receiver=[],end=1798427395+604800;
  let clock=first-120;
  t.mock.method(Date,"now",()=>clock*1000);
  for(let i=0;i<10080;i++,clock+=60){
    if(i===5000){queue.close();queue=alertQueue(file,"watch25");}
    if(clock>=first&&(clock-first)%300===0){
      const n=minutes.length;
      minutes.push(tick(clock,n===0));
      if(n===0||n%72===1)rows.push({at:clock,state:n===0?"unavailable":"ok"});
    }
    queue.observe(rows,clock*1000);
    if(queue.status().pending)await queue.flush("https://receiver.invalid",async(_,init)=>{
      const event=JSON.parse(init.body);
      receiver.push(event);
      return Response.json({ack:event.key});
    });
  }
  const result=archivedWeek(file,{rows,minutes,receiver,to:end-55},60000,end);
  assert.equal(result.cadence.polls,10080);
  assert.equal(result.residentWeekConfirmed,true);
});

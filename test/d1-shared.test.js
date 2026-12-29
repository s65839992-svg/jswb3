import {test} from "node:test";
import assert from "node:assert/strict";
import {initialRecord,sharedPlanner} from "../scripts/d1-shared.mjs";
import {quotaNotice} from "../scripts/d1-notice.mjs";

const at=Date.parse("2026-12-27T12:00:00Z"),day=Math.floor(at/86400000);
async function fixture(charged=0){
  const initial=await initialRecord({day,charged},at);
  let now=at,record={tag:"0",value:initial.value};
  const store={
    async get(key){assert.equal(key,initial.key);return {...record};},
    async swap(key,tag,value){
      assert.equal(key,initial.key);
      if(tag!==record.tag)return false;
      record={tag:String(Number(tag)+1),value};
      return true;
    }
  };
  const notices=[];
  const host=(options={})=>sharedPlanner({store,clock:()=>now,read:async()=>({at:++now,used:100}),
    notify:async state=>notices.push(state.level),...options});
  return {host,store,notices,initial,snapshot:()=>({...record})};
}

test("four independent planners reload after simultaneous conflicts without overbooking",async()=>{
  const f=await fixture(4500);
  const results=await Promise.all(["a","b","c","d"].map(id=>f.host().submit({id,rows:250})));
  assert.equal(results.filter(r=>r.level==="warn").length,2);
  assert.ok(results.every(r=>r.remoteAllowed===false));
  const saved=JSON.parse(JSON.parse(f.snapshot().value).body);
  assert.equal(saved.checkpoint.charged,5000);
  assert.equal(saved.checkpoint.requests.length,2);
  assert.equal((await f.host().recover()).reason,"drill_cap");
  assert.deepEqual([...new Set(f.notices)],["warn","stop"]);
});

test("lost commit response is resolved by a new host with the same request ID",async()=>{
  const f=await fixture();
  const broken={...f.store,swap:async(...args)=>{await f.store.swap(...args);throw Error("timeout");}};
  const plan={id:"retry",rows:180};
  assert.equal((await f.host({store:broken}).submit(plan)).level,"stop");
  const retry=await f.host().submit(plan);
  assert.equal(retry.level,"duplicate");
  assert.equal(retry.charged,180);
  assert.equal((await f.host().submit({...plan,rows:100})).reason,"conflicting_plan");
});

test("pending notice survives supervisor loss and is acknowledged before more work",async()=>{
  const f=await fixture(3900);
  const keys=[];
  const sender=ok=>quotaNotice("https://fixture.invalid",async(_,opts)=>{
    const {key}=JSON.parse(opts.body);
    keys.push(key);
    return Response.json({ack:ok?key:"wrong"});
  },()=>at);
  const result=await f.host({notify:sender(false)}).submit({id:"x",rows:100});
  assert.equal(result.level,"stop");
  assert.equal(JSON.parse(JSON.parse(f.snapshot().value).body).pending,"warn");
  const recovered=await f.host({notify:sender(true)}).recover();
  assert.equal(recovered.charged,4000);
  await f.host({notify:assert.fail}).recover();
  assert.equal(keys.length,3);
  assert.equal(new Set(keys).size,1);
});

test("missing, corrupt, cross-day and older-than-trusted state all stop locally",async()=>{
  const f=await fixture();
  const record=f.snapshot();
  for(const bad of [null,{...record,value:"{"},{...record,value:record.value.replace("charged","bad")}])
    assert.equal((await f.host({store:{get:async()=>bad}}).recover()).level,"stop");
  assert.equal((await f.host({minimumRevision:1}).recover()).level,"stop");
  assert.equal((await f.host({clock:()=>at+86400000,store:{get:async()=>record}}).recover()).level,"stop");
});

test("persistent version conflict has bounded retries and cannot issue a remote permit",async()=>{
  const f=await fixture();
  let tries=0;
  const host=f.host({store:{...f.store,swap:async()=>{tries++;return false;}}});
  assert.equal((await host.submit({id:"test",rows:1})).reason,"contention");
  assert.equal(tries,8);
  assert.equal((await host.recover()).reason,"local_stop");
});

test("a quota stop cannot disappear when a concurrent planner wins the first revision",async()=>{
  const f=await fixture();
  let reads=0,conflict=true;
  const store={...f.store,swap:async(...args)=>{
    if(conflict){conflict=false;return false;}
    return f.store.swap(...args);
  }};
  const guard=f.host({store,read:async()=>({at,used:++reads===1?70000:0})});
  assert.equal((await guard.submit({id:"x",rows:1})).reason,"business_reserve");
  assert.equal(reads,1);
  assert.equal((await f.host().recover()).reason,"business_reserve");
});

test("crash after external acknowledgement repeats the same event key on recovery",async()=>{
  const f=await fixture(3999);
  const keys=[];
  const notify=()=>quotaNotice("https://fixture.invalid",async(_,options)=>{
    const key=JSON.parse(options.body).key;
    keys.push(key);
    return Response.json({ack:key});
  },()=>at+86400000);
  let calls=0;
  const store={...f.store,swap:async(...args)=>{
    if(++calls===2)throw Error("interrupted before saving receipt");
    return f.store.swap(...args);
  }};
  assert.equal((await f.host({store,notify:notify()}).submit({id:"a",rows:1})).level,"stop");
  assert.equal((await f.host({notify:notify()}).recover()).charged,4000);
  assert.deepEqual(keys,["staging-d1-2026-12-27-warn","staging-d1-2026-12-27-warn"]);
});

test("parallel notices in one receiver client share a single in-flight acknowledgement",async()=>{
  let attempts=0;
  const notify=quotaNotice("https://fixture.invalid",async(_,options)=>{
    attempts++;
    return Response.json({ack:JSON.parse(options.body).key});
  },()=>at);
  await Promise.all(Array.from({length:8},()=>notify({day,level:"warn"})));
  assert.equal(attempts,1);
});

test("same ID on two hosts reserves once and mismatched bounds persist a stop",async()=>{
  const f=await fixture();
  const plan={id:"wave",rows:210};
  const replies=await Promise.all([f.host().submit(plan),f.host().submit(plan)]);
  assert.deepEqual(replies.map(r=>r.level).sort(),["duplicate","ok"]);
  assert.equal((await f.host().recover()).charged,210);
  assert.equal((await f.host().submit({...plan,rows:211})).reason,"conflicting_plan");
  assert.equal((await f.host().recover()).reason,"conflicting_plan");
});

test("closed-day recovery reuses the old key and never touches the new day's ledger",async()=>{
  const {recoverClosedDay}=await import("../scripts/d1-shared.mjs");
  for(const baseline of [3999,5000]){
    const f=await fixture(baseline);
    const lost=await f.host({notify:async()=>{throw Error("unavailable");}}).submit({id:"old",rows:1});
    assert.equal(lost.level,"stop");
    const before=JSON.parse(JSON.parse(f.snapshot().value).body);
    const keys=[];
    const clock=()=>at+86400000;
    const notify=quotaNotice("https://fixture.invalid",async(_,options)=>{
      const key=JSON.parse(options.body).key;
      keys.push(key);
      return Response.json({ack:key});
    },clock);
    const opts={day,minimumRevision:before.revision,clock,store:f.store,notify};
    const result=await recoverClosedDay(opts);
    assert.equal(result.level,"settled");
    assert.equal(result.remoteAllowed,false);
    assert.deepEqual(await recoverClosedDay({...opts,notify:assert.fail}),result);
    assert.deepEqual(keys,["staging-d1-2026-12-27-"+before.pending]);
    const after=JSON.parse(JSON.parse(f.snapshot().value).body);
    assert.deepEqual(after.checkpoint,before.checkpoint);
    assert.equal(after.delivered,before.pending);
    assert.equal(after.pending,null);
  }
});

test("day recovery blocks on a missing floor, future day, rollback or failed receipt",async()=>{
  const {recoverClosedDay}=await import("../scripts/d1-shared.mjs");
  const f=await fixture(5000);
  await f.host({notify:async()=>{throw Error();}}).submit({id:"old",rows:1});
  const before=f.snapshot();
  const opts={day,minimumRevision:1,clock:()=>at+86400000,store:f.store,notify:async()=>{throw Error();}};
  for(const patch of [{},{day:day+1},{minimumRevision:undefined},{minimumRevision:9},{store:{get:async()=>null}}]){
    assert.equal((await recoverClosedDay({...opts,...patch})).level,"stop");
    assert.deepEqual(f.snapshot(),before);
  }
});

test("midnight during a simulated reservation never returns a current-day decision",async()=>{
  const f=await fixture();
  let time=at;
  const store={...f.store,swap:async(...args)=>{
    const accepted=await f.store.swap(...args);
    time+=86400000;
    return accepted;
  }};
  const result=await f.host({clock:()=>time,read:async()=>({at,used:1}),store}).submit({id:"edge",rows:20});
  assert.equal(result.level,"stop");
  assert.equal(result.remoteAllowed,false);
});

test("independent receipt rejects a same-revision fork and rollback without exposing plan IDs",async()=>{
  const a=await fixture(),b=await fixture();
  await a.host().submit({id:"private-a",rows:10});
  await b.host().submit({id:"private-b",rows:10});
  const trusted=await a.host().receipt();
  assert.equal(trusted.revision,1);
  assert.equal(JSON.stringify(trusted).includes("private-a"),false);
  assert.equal((await a.host({trusted}).recover()).charged,10);
  assert.equal((await b.host({trusted}).recover()).level,"stop");
  const old=await fixture();
  assert.equal((await old.host({trusted}).recover()).level,"stop");
});

test("an acknowledged but unreadable shared update cannot pass recovery verification",async()=>{
  const f=await fixture();
  const store={...f.store,swap:async()=>true};
  const result=await f.host({store}).submit({id:"unconfirmed",rows:50});
  assert.equal(result.level,"stop");
  assert.equal(result.remoteAllowed,false);
});

test("two hosts settle one prior-day warning without touching the current budget",async()=>{
  const {recoverClosedDay}=await import("../scripts/d1-shared.mjs");
  const f=await fixture(3999);
  await f.host({notify:async()=>{throw Error("lost");}}).submit({id:"old",rows:1});
  const trusted=await f.host().receipt(),keys=new Set();
  const recover=()=>recoverClosedDay({day,minimumRevision:trusted.revision,trusted,
    clock:()=>at+86400000,store:f.store,
    notify:quotaNotice("https://fixture.invalid",async(_,opts)=>{
      const {key}=JSON.parse(opts.body);
      keys.add(key);
      return Response.json({ack:key});
    })});
  const replies=await Promise.all([recover(),recover()]);
  assert.ok(replies.every(r=>r.level==="settled"&&r.revision===trusted.revision+1));
  assert.deepEqual([...keys],["staging-d1-2026-12-27-warn"]);
});

import {test} from "node:test";
import assert from "node:assert/strict";
import {fork} from "node:child_process";
import {fileURLToPath} from "node:url";
import {coordinator} from "../scripts/d1-coordinator.mjs";

const at=Date.parse("2026-12-27T12:00:00Z"),day=Math.floor(at/86400000);
const baseline={day,charged:0};
function fixture(options={}){
  let now=at;
  return coordinator({baseline,clock:()=>now,read:async()=>({at:++now,used:1000}),...options});
}
function client(supervisor,id,rows){
  const path=fileURLToPath(new URL("../scripts/isolated/quota-client.mjs",import.meta.url));
  return new Promise((resolve,reject)=>{
    const child=fork(path,[id,String(rows)],{env:{},execArgv:["--permission","--allow-fs-read="+path],
      stdio:["ignore","pipe","inherit","ipc"]});
    supervisor.attach(child);
    let output="";
    child.stdout.on("data",chunk=>output+=chunk);
    child.once("error",reject);
    child.once("close",code=>{
      if(code!==0)return reject(Error("IPC fixture failed"));
      try{resolve(JSON.parse(output));}catch(error){reject(error);}
    });
  });
}

test("four processes share the last 500 planned rows and cannot resume after stop",async()=>{
  const guard=fixture({baseline:{day,charged:4500}});
  const replies=await Promise.all(["a","b","c","d"].map(id=>client(guard,id,250)));
  assert.deepEqual(replies.map(x=>x.charged).sort(),[4750,5000,5000,5000]);
  assert.equal(replies.filter(x=>x.reason==="drill_cap").length,2);
  assert.equal((await guard.submit({id:"next",rows:1})).level,"stop");
});

test("concurrent retries do not double charge and changed bounds halt the group",async()=>{
  const guard=fixture();
  const [a,b]=await Promise.all([client(guard,"retry",100),client(guard,"retry",100)]);
  assert.deepEqual([a.level,b.level].sort(),["duplicate","ok"]);
  assert.equal(a.charged+b.charged,200);
  assert.equal((await guard.submit({id:"retry",rows:99})).reason,"conflicting_plan");
  assert.equal((await guard.submit({id:"next",rows:1})).level,"stop");
});

test("no implicit restart baseline, telemetry fallback or silent reporting failure",async()=>{
  for(const invalid of [null,{day:day-1,charged:0},{day,charged:-1}])
    assert.throws(()=>fixture({baseline:invalid}),/baseline/);
  for(const option of ["read","onState"]){
    const guard=fixture({[option]:async()=>{throw Error("fixture");}});
    const a=await guard.submit({id:"one",rows:1});
    const b=await guard.submit({id:"two",rows:1});
    assert.equal(a.level,"stop");
    assert.deepEqual(a,b);
    assert.equal(a.charged,option==="read"?0:1);
  }
});

test("checkpoint waits for queued decisions and keeps deduplication and stop across restart",async()=>{
  const base={day,charged:4700};
  const first=fixture({baseline:base});
  const queued=first.submit({id:"first",rows:200});
  const resume=structuredClone(await first.checkpoint());
  assert.equal((await queued).charged,4900);
  const next={baseline:base,clock:()=>at+20,read:async()=>({at:at+20,used:1100})};
  const second=fixture({...next,resume});
  assert.equal((await second.submit({id:"first",rows:200})).level,"duplicate");
  assert.equal((await second.submit({id:"over",rows:101})).reason,"drill_cap");
  const third=fixture({...next,resume:await second.checkpoint()});
  assert.equal((await third.submit({id:"tiny",rows:1})).reason,"drill_cap");
  for(const patch of [{charged:0},{requests:[]},{day:day-1},{lastAt:at+21},{version:0}])
    assert.throws(()=>fixture({...next,resume:{...resume,...patch}}),/checkpoint/);
  const regressed=fixture({...next,resume,read:async()=>({at:at+20,used:900})});
  assert.equal((await regressed.submit({id:"another",rows:1})).reason,"usage_regressed");
});

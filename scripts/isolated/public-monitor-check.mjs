// Node 24, no package install. Only --public performs a single real staging GET.
// All faults and acknowledgements use isolated local fixtures, never an operator channel.
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {diagnose,monitor} from "../staging-health.mjs";
import {relay} from "../staging-health-relay.mjs";

const args=process.argv.slice(2);
assert.ok(!args.length||(args.length===1&&args[0]==="--public"));
const live=args.length===1;
const healthy=async()=>Response.json({status:"ok",environment:"staging",schemaVersion:"1",accountsSchemaVersion:"2"});
const baseline=await diagnose(live?fetch:healthy);
console.log(JSON.stringify({source:live?"public":"fixture",at:new Date().toISOString(),...baseline}));
if(baseline.state!=="ok")process.exitCode=1;

const dir=mkdtempSync(join(tmpdir(),"jswb3-public-"));
const watch=monitor(dir);
const connect=()=>relay(join(dir,"watch.sqlite"),join(dir,"relay.sqlite"));
let queue=connect();
try{
  const initial=Date.now()-600000;
  const sample=async(at,send)=>{
    const result=await diagnose(send);
    watch.observe(at,result.state,result);
    queue.collect(at);
  };
  const received=new Map();
  const flush=()=>queue.flush("https://fixture.invalid/ack",async(_url,init)=>{
    const event=JSON.parse(init.body);
    assert.equal(event.environment,"staging");
    assert.equal(event.key,init.headers["Idempotency-Key"]);
    const first=!received.has(event.key);
    received.set(event.key,event.health);
    if(first&&event.health==="unavailable")throw Error("Lost fixture response");
    return Response.json({ack:event.key});
  });
  await sample(initial,healthy);
  await sample(initial+60000,async()=>new Response(null,{status:503}));
  await assert.rejects(flush(),/Lost fixture response/);
  queue.close();
  queue=connect();
  await sample(initial+120000,healthy);
  assert.equal(await flush(),0);
  queue.collect(initial+300000);
  assert.equal(await flush(),0);
  await sample(initial+360000,healthy);
  assert.equal(await flush(),0);
  const events=[...received.values()];
  assert.deepEqual(events,["unavailable","ok","stale","gap","ok","resumed"]);
  console.log(JSON.stringify({receiver:"fixture",events,pending:0}));
}finally{
  queue.close();
  watch.close();
  rmSync(dir,{recursive:true,force:true});
}

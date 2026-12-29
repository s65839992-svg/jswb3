import test from "node:test";
import assert from "node:assert/strict";
import {PassThrough} from "node:stream";
import {bridge,concurrentDrill} from "../scripts/isolated/watchdog-bridge.mjs";

test("two simultaneous watchdog incidents and recoveries accept reversed receipts",async t=>{
  let clock=1798536600000; t.mock.method(Date,"now",()=>++clock);
  const input=new PassThrough(),output=new PassThrough(),batch=[];
  const relay=bridge(input,output,1000);
  t.after(()=>relay.close());
  output.on("data",bytes=>{
    batch.push(JSON.parse(bytes.toString()));
    if(batch.length!==2)return;
    const [a,b]=batch.splice(0);
    const proof={inbox:true,addressMatch:true,delivered:true};
    for(const row of [{...a,key:b.key},{...a,inbox:false},b,b,a])
      input.write(JSON.stringify({...proof,...row})+"\n");
  });
  assert.equal((await concurrentDrill(relay.send)).length,4);
});

test("an absent receipt times out independently and EOF releases outstanding requests",async()=>{
  const input=new PassThrough(),output=new PassThrough(),relay=bridge(input,output,25);
  const send=i=>{
    const key="staging-00000000-0000-0000-0000-000000000000-"+i;
    return relay.send(null,{headers:{"Idempotency-Key":key},body:JSON.stringify({key,environment:"staging",name:"poll_stale",health:"ok"})});
  };
  assert.equal((await send(1)).ok,false);
  const pending=send(2);
  input.end();
  assert.equal((await pending).ok,false);
  relay.close();
});

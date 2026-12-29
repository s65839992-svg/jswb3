import {monitor} from "../staging-health.mjs";
import {relay} from "../staging-health-relay.mjs";
import {mkdtempSync,rmSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import assert from "node:assert/strict";
export async function drill(url,send){
  const dir=mkdtempSync(tmpdir()+"/b17-sample-");
  const source=monitor(dir),connect=()=>relay(dir+"/watch.sqlite",dir+"/out.sqlite");
  let receiver=connect();
  const ids=new Set();
  let attempts=0,confirmed=0;
  try{
    const now=Date.now();
    source.observe(now-1,"unavailable");
    receiver.collect(now);
    const post=async(target,init)=>{
      attempts++;
      ids.add(init.headers["Idempotency-Key"]);
      const response=await send(target,init);
      assert.equal(response.status,200);
      if(attempts===1){
        const data=await response.json();
        assert.equal(data.ack,init.headers["Idempotency-Key"]);
        throw Error("Simulated acknowledgement loss");
      }
      confirmed++;
      return response;
    };
    await assert.rejects(receiver.flush(url,post),/Simulated acknowledgement loss/);
    receiver.close();receiver=connect();
    source.observe(now,"ok");receiver.collect(now);
    assert.equal(await receiver.flush(url,post),0);
    assert.equal(ids.size,2);assert.equal(attempts,3);
    return {attempts,confirmed,unique:ids.size};
  }finally{receiver.close();source.close();rmSync(dir,{recursive:true,force:true});}
}
if(import.meta.main){
  const key=readFileSync(0,"utf8").trim();
  const url="https://jswb3-staging-b17-receipts-20261228.bitmorgan.workers.dev/receipt";
  console.log(await drill(url,(target,init)=>fetch(target,{...init,headers:{...init.headers,"X-Sample":key}})));
}

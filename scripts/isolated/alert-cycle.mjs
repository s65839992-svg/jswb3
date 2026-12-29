// Finite staging drill. The supplied bridge verifies a mailbox receipt before
// acknowledging the event. No unattended external transport is configured.
import {poll} from "../staging-poller.mjs";
import {alertQueue} from "../staging-alerts.mjs";
import {notice} from "./mail-drill.mjs";
import assert from "node:assert/strict";

export async function exercise(bridge){
  const queue=alertQueue(":memory:","launch");
  const healthy=["launch_hold","launch_review","launch_integrity"].map(name=>({name,health:"ok"}));
  const samples=[healthy,null,null,healthy,healthy];
  const keys=new Set();
  try{
    await poll({queue,interval:5,limit:samples.length,read:()=>samples.shift(),
      deliver:()=>queue.flush("https://isolated.invalid/receipt",async(_,init)=>{
        const event=JSON.parse(init.body);
        const message=notice(event);
        if(event.id===2&&queue.receipts().length!==1)throw Error("Missing outage receipt");
        keys.add(event.key);
        const proof=await bridge(message);
        if(proof?.key!==event.key||proof?.subject!==message.subject||proof.inbox!==true||
           proof.delivered!==true||proof.addressMatch!==true)throw Error("Unconfirmed drill event");
        return Response.json({ack:event.key});
      })});
    assert.deepEqual(queue.receipts().map(e=>e.health),["unavailable","ok"]);
    assert.equal(keys.size,2);
    assert.equal(queue.status().pending,0);
    return queue.receipts().map(e=>({health:e.health,elapsed:e.acked-e.seen}));
  }finally{queue.close();}
}

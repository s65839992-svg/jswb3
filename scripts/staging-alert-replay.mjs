// Deterministic logical minutes, no sleeps or external delivery.
import {DatabaseSync} from "node:sqlite";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import assert from "node:assert/strict";
import {inspect} from "./staging-watchdog.mjs";
import {alertQueue} from "./staging-alerts.mjs";

const dir=mkdtempSync(tmpdir()+"/staging-replay-");
const db=new DatabaseSync(":memory:");
db.exec(readFileSync("migrations/0026_monitor_state.sql","utf8"));
const checks=db.prepare(readFileSync("scripts/staging-monitor.sql","utf8")).all();
const base=Date.now()-30*86400000;
let queue=alertQueue(dir+"/events.sqlite"),peak=0,attempts=0,restarts=0;
const received=new Map();
try{
  for(let i=0;i<43200;i++){
    const m=i%1440;
    if(m===121){
      queue.close();
      queue=alertQueue(dir+"/events.sqlite");
      restarts++;
    }
    const rows=checks.map(({name})=>({name,health:name==="BEP20"&&m>=100&&m<120?"open":"ok"}));
    queue.observe(m>=720&&m<750?null:rows,base+i*60000);
    peak=Math.max(peak,queue.status().pending);
    if(m===105||m===131){
      const now=base+i*60000;
      const state=inspect(dir+"/events.sqlite",now);
      assert.equal(state.overdue,m===105);
      assert.equal(state.pollStale,false);
      assert.equal(inspect(dir+"/events.sqlite",now+180000).pollStale,true);
    }
    if(!queue.status().pending)continue;
    try{
      await queue.flush("https://fixture.invalid",async(_,opts)=>{
        attempts++;
        const event=JSON.parse(opts.body);
        const previous=received.get(event.key);
        if(previous)assert.deepEqual(event,previous);
        received.set(event.key,event);
        if(m>=100&&m<130)throw Error("simulated lost ack");
        return Response.json({ack:event.key});
      });
    }catch(e){
      if(m<100||m>=130)throw e;
    }
    if(m===130)assert.equal(queue.status().pending,0);
  }
  assert.equal(received.size,120);
  assert.equal(attempts,1020);
  assert.equal(peak,2);
  assert.equal(queue.status().pending,0);
  const events=[...received.values()];
  for(let i=0;i<events.length;i+=4){
    assert.deepEqual(events.slice(i,i+4).map(x=>[x.name,x.health]),
      [["BEP20","open"],["BEP20","ok"],["monitor_feed","unavailable"],["monitor_feed","ok"]]);
  }
  console.log({logicalMinutes:43200,restarts,attempts,unique:received.size,peak,...queue.status()});
}finally{
  queue.close();
  db.close();
  rmSync(dir,{recursive:true,force:true});
}

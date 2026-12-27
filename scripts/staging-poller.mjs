// Independent process. The HTTPS feed supplies the JSON output of staging-monitor.sql.
import {setTimeout as pause} from "node:timers/promises";
import {alertQueue} from "./staging-alerts.mjs";

export async function poll({queue,read,deliver,interval=60000,signal,limit=Infinity,onCycle=()=>{}}){
  if(!Number.isSafeInteger(interval)||interval<1)throw Error("Invalid interval");
  for(let n=0;n<limit&&!signal?.aborted;n++){
    const started=Date.now();
    let rows=null;
    try{rows=await read();}catch{/* Feed failures are queued as incidents. */}
    const valid=queue.observe(rows,started);
    let pending=null;
    try{pending=await deliver();}catch{/* Retain original event for next attempt. */}
    onCycle({valid,pending,elapsedMs:Date.now()-started,backlog:queue.status()});
    if(n+1<limit&&!signal?.aborted)
      await pause(interval,undefined,{signal}).catch(error=>{if(!signal?.aborted)throw error;});
  }
}

if(import.meta.main){
  let queue;
  try{
    const {JSWB3_ALERT_DB:file,JSWB3_ALERT_URL:receiver,JSWB3_MONITOR_URL:source}=process.env;
    if(!file||file===":memory:"||!source||!receiver)throw Error();
    for(const target of [source,receiver]){
      const url=new URL(target);
      if(url.protocol!=="https:"||url.username||url.password)throw Error();
    }
    const stop=new AbortController();
    for(const name of ["SIGINT","SIGTERM"])process.once(name,()=>stop.abort());
    queue=alertQueue(file);
    await poll({queue,signal:stop.signal,
      read:async()=>{
        const res=await fetch(source,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(5000)});
        if(!res.ok)throw Error();
        const rows=await res.json();
        if(Array.isArray(rows))for(const row of rows){
          if(row.health!=="ok")continue;
          const age=Date.now()/1000-row.scheduled;
          if(!Number.isSafeInteger(row.scheduled)||age<0||age>(["BEP20","TRC20"].includes(row.name)?900:4500))
            row.health="heartbeat_stale";
        }
        return rows;
      },
      deliver:()=>queue.flush(receiver),
      onCycle:state=>console.log(JSON.stringify({time:Date.now(),...state}))
    });
  }catch{
    console.error("Staging monitor stopped");
    process.exitCode=2;
  }finally{queue?.close();}
}

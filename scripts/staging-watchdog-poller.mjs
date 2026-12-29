// Run separately from the primary watch25 poller. Never open its DB for writes.
import {resolve} from "node:path";
import {realpathSync,existsSync} from "node:fs";
import {inspect} from "./staging-watchdog.mjs";
import {alertQueue} from "./staging-alerts.mjs";
import {poll} from "./staging-poller.mjs";

export async function supervise({source,file,endpoint,signal,send,limit,interval,onCycle}){
  const url=new URL(endpoint);
  if(url.protocol!=="https:"||url.username||url.password||url.hash||
     !source||!file||resolve(source)===resolve(file)||
     (existsSync(source)&&existsSync(file)&&realpathSync(source)===realpathSync(file)))
    throw Error("Invalid watchdog configuration");
  const queue=alertQueue(file,"watchdog");
  try{
    await poll({queue,signal,limit,interval,onCycle,
      read:()=>{
        const state=inspect(source,Date.now(),"watch25");
        return [
          {name:"poll_stale",health:state.pollStale?"heartbeat_stale":"ok"},
          {name:"delivery_overdue",health:state.overdue?"open":"ok"},
          {name:"target_unavailable",health:state.targetUnavailable?"unavailable":"ok"},
          {name:"source_unavailable",health:state.feedUnavailable?"unavailable":"ok"}
        ];
      },
      deliver:()=>queue.flush(endpoint,send)});
  }finally{queue.close();}
}
if(import.meta.main){
  const controller=new AbortController();
  for(const name of ["SIGINT","SIGTERM"])process.once(name,()=>controller.abort());
  try{
    await supervise({source:process.env.JSWB3_ALERT_DB,file:process.env.JSWB3_WATCHDOG_DB,
      endpoint:process.env.JSWB3_WATCHDOG_URL,signal:controller.signal,
      onCycle:state=>console.log(JSON.stringify({time:Date.now(),...state}))});
  }catch{console.error("Independent watchdog stopped");process.exitCode=2;}
}

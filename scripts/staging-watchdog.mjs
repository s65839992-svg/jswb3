// Run independently of the poller. Exit 1 for stale polling or overdue
// delivery, 2 for missing/unreadable state. Emits no incident payloads.
import {DatabaseSync} from "node:sqlite";

export function inspect(file,now=Date.now()){
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    const {last,pending,oldest}=db.prepare(`SELECT
      (SELECT seen FROM last_check WHERE name='monitor_feed') last,
      count(*) pending,min(seen) oldest FROM queue`).get();
    return {pollStale:!Number.isSafeInteger(last)||last>now||now-last>=180000,
      overdue:pending>0&&(!Number.isSafeInteger(oldest)||oldest>now||now-oldest>=300000),pending};
  }finally{db.close();}
}
if(import.meta.main){
  try{
    const state=inspect(process.env.JSWB3_ALERT_DB);
    console.log(JSON.stringify(state));
    if(state.pollStale||state.overdue)process.exitCode=1;
  }catch{
    console.error("Monitor state unavailable");
    process.exitCode=2;
  }
}

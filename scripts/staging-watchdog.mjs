// Run independently of the poller. Exit 1 for source failure, stale polling or overdue
// delivery, 2 for missing/unreadable state. Emits no incident payloads.
import {DatabaseSync} from "node:sqlite";

export function evaluate({last,health,pending,oldest,newest=oldest},now){
  const invalid=t=>!Number.isSafeInteger(t)||t<1||t>now;
  return {pollStale:invalid(last)||now-last>=180000,
    feedUnavailable:health!=="ok",
    overdue:!Number.isSafeInteger(pending)||pending<0||
      (pending>0&&(invalid(oldest)||invalid(newest)||newest<oldest||now-oldest>=300000)),pending};
}

export function inspect(file,now=Date.now(),profile="ledger"){
  if(!["ledger","launch","watch25"].includes(profile))throw Error("Unknown monitor profile");
  const key=profile==="watch25"?"watch_feed":profile==="launch"?"launch_feed":"monitor_feed";
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    db.exec("BEGIN");
    const snapshot=db.prepare(`SELECT
      (SELECT seen FROM last_check WHERE name=?) last,
      (SELECT health FROM last_check WHERE name=?) health,
      count(*) pending,min(seen) oldest,max(seen) newest FROM queue`).get(key,key);
    const result=evaluate(snapshot,now);
    if(profile==="watch25"){
      // The compressed target heartbeat may be six hours old. Check the
      // consumer timestamp separately, even when no new target sample arrived.
      const cursor=db.prepare("SELECT seen FROM watch_export WHERE id=1").get();
      if(!cursor||cursor.seen!==snapshot.last)throw Error("Watch cursor mismatch");
      const target=db.prepare("SELECT health FROM last_check WHERE name='watch_target'").get();
      return {...result,targetUnavailable:target?.health!=="ok"};
    }
    return result;
  }finally{db.close();}
}
if(import.meta.main){
  try{
    const state=inspect(process.env.JSWB3_ALERT_DB,Date.now(),process.env.JSWB3_ALERT_PROFILE);
    console.log(JSON.stringify(state));
    if(state.pollStale||state.overdue||state.feedUnavailable||state.targetUnavailable)process.exitCode=1;
  }catch{
    console.error("Monitor state unavailable");
    process.exitCode=2;
  }
}

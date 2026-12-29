// Offline verification of one scoped watch25 export. Never sends an alert.
import {auditDelivery,report} from "./watch-report.mjs";
import {DatabaseSync} from "node:sqlite";
const start=1798427395;
export function auditWatch(file,rows,receiver,now=Math.floor(Date.now()/1000)){
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    db.exec("BEGIN");
    const snapshot=report(rows,start,now);
    const cursor=db.prepare("SELECT history,seen FROM watch_export WHERE id=1").get();
    if(!cursor||!Number.isSafeInteger(cursor.seen)||cursor.seen<(snapshot.last??start)*1000||cursor.seen>now*1000+999||cursor.history!==JSON.stringify(rows.map(r=>[r.at,r.state])))
      throw Error("Watch export mismatch");
    if(db.prepare("SELECT count(*) n FROM queue").get().n)throw Error("Delivery pending");
    const cadence=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='watch_cadence'").get()
      ?db.prepare("SELECT * FROM watch_cadence WHERE id=1").get():null;
    if(cadence&&cadence.last_ms!==cursor.seen)throw Error("Watch cadence mismatch");
    const {id}=db.prepare("SELECT id FROM source").get();
    const receipts=db.prepare("SELECT * FROM acknowledged ORDER BY id").all()
      .map(r=>({...r,key:"staging-"+id+"-"+r.id}));
    if(receipts.some((r,i)=>r.id!==i+1)||!Array.isArray(receiver)||receiver.length!==receipts.length||
       receipts.length!==(db.prepare("SELECT seq FROM sqlite_sequence WHERE name='queue'").get()?.seq??0))
      throw Error("Incomplete receipt history");
    const remote=new Map(receiver.map(r=>[r.key,r]));
    if(remote.size!==receiver.length)throw Error("Duplicate acknowledgement");
    for(const local of receipts){
      const event=remote.get(local.key);
      if(event&&Object.hasOwn(event,"id")&&event.id!==local.id)
        throw Error("Acknowledgement sequence mismatch");
    }
    const result=auditDelivery(rows,start,now,receipts,receiver);
    let feed="ok",last=0,feedEvents=0,maxFeedAckMs=null;
    for(const local of receipts){
      if(local.name==="watch_target")continue;
      const event=remote.get(local.key);
      if(local.name!=="watch_feed"||event?.name!==local.name||event.environment!=="staging"||
        event.seen!==local.seen||event.health!==local.health||local.health===feed||
        !["heartbeat_stale","unavailable","ok"].includes(local.health)||
        !Number.isSafeInteger(local.acked)||local.acked<local.seen||local.acked<last||local.acked>now*1000+999)
        throw Error("Unconfirmed feed transition");
      last=local.acked;
      feed=local.health;
      maxFeedAckMs=Math.max(maxFeedAckMs??0,local.acked-local.seen);
      feedEvents++;
    }
    // A green sample alone is no evidence that the delivery path has recovered.
    const roundTrip=result.closed>0&&result.matched===result.closed*2;
    // Measured from the original observation, including offline queue time.
    const delays=receipts.filter(r=>r.name==="watch_target").map(r=>r.acked-r.seen);
    const maxTargetAckMs=delays.length?Math.max(...delays):null;
    return {...result,cadence,observedAtMs:cursor.seen,maxTargetAckMs,maxFeedAckMs,feedEvents,feed,gaps:snapshot.gaps,roundTrip,
      current:snapshot.status==="observed"&&feed==="ok"&&now*1000-cursor.seen<900000};
  }finally{db.close();}
}
export function withinAckBudget(result,budgetMs){
  if(!Number.isSafeInteger(budgetMs)||budgetMs<=0)throw Error("Invalid ACK budget");
  return result.current&&result.roundTrip&&result.gaps===0&&
    Number.isSafeInteger(result.feedEvents)&&result.feedEvents>=0&&
    (result.feedEvents===0||(Number.isSafeInteger(result.maxFeedAckMs)&&
      result.maxFeedAckMs>=0&&result.maxFeedAckMs<=budgetMs))&&
    Number.isSafeInteger(result.maxTargetAckMs)&&result.maxTargetAckMs>=0&&result.maxTargetAckMs<=budgetMs;
}
if(import.meta.main){
  try{
    let raw="";
    for await(const chunk of process.stdin){raw+=chunk;if(raw.length>1048576)throw Error();}
    const {rows,receiver}=JSON.parse(raw);
    const result=auditWatch(process.argv[2],rows,receiver);
    console.log(JSON.stringify(result));
    if(process.argv.length>4)throw Error("Unexpected argument");
    if(process.argv[3]!==undefined){
      if(!withinAckBudget(result,Number(process.argv[3])))process.exitCode=1;
    }else if(!result.current||!result.roundTrip||result.gaps)process.exitCode=1;
  }catch{console.error("Watch evidence incomplete");process.exitCode=2;}
}

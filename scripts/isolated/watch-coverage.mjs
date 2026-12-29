// Offline join of the scheduled Worker export and independently returned D1 samples.
// Missing analytics is an evidence gap, not proof of an outage.
import {checkTicks,report} from "./watch-report.mjs";
const start=1798427395,from=1798427400;
export function coverage(rows,minutes,to,now=Math.floor(Date.now()/1000)){
  if(to>now||to>start+604800||!Number.isSafeInteger(now))throw Error("Invalid cutoff");
  const snapshot=report(rows,start,to);
  const counts=checkTicks(minutes,from,to);
  const byMinute=new Map();
  for(const {dimensions,sum} of minutes){
    const at=Date.parse(dimensions.datetimeMinute)/1000;
    const ok=dimensions.status==="success"&&sum.errors===0;
    byMinute.set(at,byMinute.has(at)||sum.requests!==1?"duplicate":ok?"ok":"failed");
  }
  const gaps=[],failures=[],conflicts=[];
  const samples=new Map(rows.map(r=>[r.at,r.state]));
  for(const {at} of rows)if(at>=to||at%300!==120)throw Error("Off-schedule sample");
  let previous,known;
  for(let at=from+120;at<to;at+=300){
    const actual=byMinute.get(at);
    if(!actual)gaps.push(at);
    if(actual==="failed")failures.push(at);
    if(samples.has(at)){
      previous=at;
      known=samples.get(at);
    }
    if(actual==="duplicate"||(!actual&&samples.has(at))||
       (actual&&(!known||at-previous>=21600||(known==="ok")!==(actual==="ok"))))
      conflicts.push(at);
  }
  // Group adjacent evidence gaps without inferring service downtime.
  const missingRuns=[];
  for(const at of gaps){
    const last=missingRuns.at(-1);
    if(last&&last.until===at){last.until+=300;last.slots++;}
    else missingRuns.push({from:at,until:at+300,slots:1});
  }
  return {counts,gaps,missingRuns,failures,conflicts,samples:snapshot.samples,
    consistent:counts.expected>0&&snapshot.samples>0&&snapshot.status!=="capacity"&&!snapshot.gaps&&!snapshot.stale&&!counts.extra&&!conflicts.length&&!gaps.length};
}
// Input is scoped to the clone and watch25 INSERT only. A statement reaching
// D1 does not prove the final Worker outcome or any downstream delivery.
export function correlateTicks(schedule,watchStatements,to){
  const d1=new Set();
  for(const {at,count} of watchStatements){
    if(!Number.isSafeInteger(at)||at<from||at>=to||at%300!==120||
       count!==1||d1.has(at))throw Error("Ambiguous watch statement");
    d1.add(at);
  }
  const missing=new Set(schedule.gaps);
  const workerOnly=[],databaseOnly=[],neither=[];
  for(let at=from+120;at<to;at+=300){
    if(missing.has(at))(d1.has(at)?databaseOnly:neither).push(at);
    else if(!d1.has(at))workerOnly.push(at);
  }
  return {workerOnly,databaseOnly,neither};
}
if(import.meta.main){
  try{
    let raw="";
    for await(const chunk of process.stdin){raw+=chunk;if(raw.length>1048576)throw Error();}
    const {rows,minutes,to,watchStatements}=JSON.parse(raw);
    const result=coverage(rows,minutes,to);
    if(watchStatements!==undefined)result.correlation=correlateTicks(result,watchStatements,to);
    console.log(JSON.stringify(result));
    if(!result.consistent||result.counts.failures)process.exitCode=1;
  }catch{console.error("Incomplete monitoring export");process.exitCode=2;}
}

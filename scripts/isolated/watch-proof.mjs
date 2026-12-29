// Read-only audit of one watch25 queue and two separately scoped exports.
// Timeliness applies to the requested interval, not the full seven-day objective.
import {auditWatch,withinAckBudget} from "./watch-audit.mjs";
import {coverage} from "./watch-coverage.mjs";

export function proof(file,{rows,minutes,receiver,to},budgetMs,now=Math.floor(Date.now()/1000)){
  const schedule=coverage(rows,minutes,to,now);
  const delivery=auditWatch(file,rows,receiver,now);
  const timely=withinAckBudget(delivery,budgetMs);
  // Allow an independently measured outage if all transitions were acknowledged.
  // A stale query, missing tick or disagreement must never pass on delivery alone.
  // A fresh queue can still predate the last tick in the analytics export.
  const lastScheduled=Math.floor((to-1-120)/300)*300+120;
  const caughtUp=delivery.observedAtMs>=lastScheduled*1000;
  return {schedule,delivery,timely,caughtUp,intervalConfirmed:schedule.consistent&&timely&&caughtUp&&now-to<900};
}
// A frozen queue collected after the final scheduled tick can be audited
// later. Never substitute this historical result for live monitor health.
export function archivedWeek(file,data,budgetMs,now=Math.floor(Date.now()/1000)){
  const end=1798427395+604800;
  if(!Number.isSafeInteger(now)||now<end||data.to!==Math.floor(end/60)*60)
    throw Error("Incomplete watch window");
  const {schedule,delivery,timely}=proof(file,data,budgetMs,end-1);
  const lastTick=1798427520+2015*300;
  const weekConfirmed=schedule.counts.expected===2016&&schedule.consistent&&timely&&
      delivery.observedAtMs>=lastTick*1000;
  const c=delivery.cadence;
  const residentWeekConfirmed=Boolean(weekConfirmed&&c&&c.interruptions===0&&
    c.first_ms>=(end-604800)*1000&&c.first_ms<(end-604800)*1000+180000&&
    end*1000-c.last_ms<180000&&c.longest_ms>0&&c.longest_ms<180000&&
    (c.polls-1)*c.longest_ms>=c.last_ms-c.first_ms);
  return {expected:schedule.counts.expected,missing:schedule.counts.missing,
    weekConfirmed,residentWeekConfirmed,cadence:c};
}
if(import.meta.main){
  try{
    const resident=process.argv[4]==="--resident-week";
    const archived=resident||process.argv[4]==="--archived-week";
    if(process.argv.length!==(archived?5:4))throw Error();
    let raw="";
    for await(const chunk of process.stdin){raw+=chunk;if(raw.length>1048576)throw Error();}
    const result=(archived?archivedWeek:proof)(process.argv[2],JSON.parse(raw),Number(process.argv[3]));
    console.log(JSON.stringify(result));
    if(!(resident?result.residentWeekConfirmed:archived?result.weekConfirmed:result.intervalConfirmed))process.exitCode=1;
  }catch(error){
    console.error(error?.message==="Watch export mismatch"?
      "Watch export mismatch: verify the queue cursor and sample history":"Incomplete monitoring evidence");
    process.exitCode=2;
  }
}

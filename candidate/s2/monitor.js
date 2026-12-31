// Explicit local runner only. No public endpoint, production cron or remote sender.
const isolated="EXISTS(SELECT 1 FROM app_metadata WHERE key='environment' AND value='s2-isolated')";
export async function tick(db,receive,now=Math.floor(Date.now()/1000),timeout=5000){
  if(!Number.isSafeInteger(timeout)||timeout<1||timeout>30000||!Number.isSafeInteger(now)||typeof receive!=="function"||
    !(await db.prepare("SELECT 1 WHERE "+isolated).first()))throw Error("isolated_only");
  await db.prepare(`INSERT INTO s2_inspections(balances,missing,signals,overdue,conflicts,keepers,backlog,tickets)
    SELECT * FROM s2_inspection WHERE ${isolated}`).run();
  await db.prepare(`INSERT OR IGNORE INTO s2_case_escalations(snapshot,first_finding,created)
    SELECT q.snapshot,(SELECT min(id) FROM s2_findings WHERE snapshot=q.snapshot),?1
    FROM s2_case_queue q WHERE q.opened<=?1-86400 AND ${isolated}`).bind(now).run();
  await db.prepare(`INSERT OR IGNORE INTO s2_expiry_notices(account,revision,expires,created)
    SELECT id,revision,expires,?1 FROM s2_access_state WHERE state='active' AND consent='active'
    AND expires>?1 AND expires<=?1+259200 AND ${isolated}`).bind(now).run();
  const sample=await db.prepare(`INSERT INTO s2_alerts(code,active,actor,created)
    SELECT code,active,NULL,? FROM s2_alert_changes WHERE ${isolated} RETURNING id`).bind(now).all();
  await db.prepare(`INSERT OR IGNORE INTO s2_duty(alert,step,note,created)
    SELECT id,'escalate','15m',?1 FROM s2_duty_queue WHERE acknowledged=0 AND recovered=0
    AND escalated=0 AND created<=?1-900 AND ${isolated}`).bind(now).run();
  const stats={sampled:sample.results.length,accepted:0,retried:0,failed:0};
  for(let i=0;i<12;i++){
    const lease=crypto.randomUUID();
    const job=await db.prepare(`UPDATE s2_outbox SET lease=?1,due=?2+60,attempts=attempts+1
      WHERE alert=(SELECT q.alert FROM s2_outbox q JOIN s2_alerts a ON a.id=q.alert
       WHERE q.accepted IS NULL AND q.failed IS NULL AND q.due<=?2 AND ${isolated}
       AND NOT EXISTS(SELECT 1 FROM s2_outbox prior JOIN s2_alerts b ON prior.alert=b.id
         WHERE b.code=a.code AND b.id<a.id AND prior.accepted IS NULL)
       ORDER BY q.due,q.alert LIMIT 1) RETURNING alert,attempts`).bind(lease,now).first();
    if(!job)break;
    const event=await db.prepare("SELECT code,active,created FROM s2_alerts WHERE id=?").bind(job.alert).first();
    const key="s2-local-"+job.alert;
    let acknowledged=false,deadline;
    try{
      const receipt=await Promise.race([
        receive({key,code:event.code,status:event.active?"DOWN":"UP",created:event.created}),
        new Promise(resolve=>{deadline=setTimeout(()=>resolve(null),timeout);})
      ]);
      acknowledged=receipt?.key===key && receipt.accepted===true;
    }catch{ /* No response content is persisted. */ }finally{clearTimeout(deadline);}
    const terminal=!acknowledged&&job.attempts>=5;
    const changed=await db.prepare(`UPDATE s2_outbox SET lease=NULL,accepted=?,failed=?,due=?
      WHERE alert=? AND lease=? AND accepted IS NULL RETURNING alert`)
      .bind(acknowledged?now:null,terminal?now:null,now+30*2**Math.min(job.attempts-1,4),job.alert,lease).first();
    if(changed)stats[acknowledged?"accepted":terminal?"failed":"retried"]++;
  }
  return stats;
}
export function startSampler(db,receive,{interval=60000,onError=()=>{}}={}){
  if(!Number.isSafeInteger(interval)||interval<1000)throw Error("interval");
  let stopped=false,timer;
  async function run(){
    try{return await tick(db,receive);}catch{onError("sample_failure");}
    finally{if(!stopped)timer=setTimeout(run,interval);}
  }
  const first=run();
  return {first,stop(){stopped=true;clearTimeout(timer);}};
}

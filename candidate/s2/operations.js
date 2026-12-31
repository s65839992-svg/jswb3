import {digest} from "../../apps/worker/auth/crypto.js";
import {requireCondition as check,json} from "../../apps/worker/auth/http.js";

export async function taskTag(row){
  return digest(JSON.stringify([row.kind,row.id,row.attempt,row.micros,row.target,row.token,row.approver,row.generation]));
}
export const auditSQL=`SELECT * FROM (SELECT * FROM (SELECT 'close' event,id,actor,created,day detail FROM s2_closes
 UNION ALL SELECT 'review',close_id,reviewer,created,verdict FROM s2_reviews
 UNION ALL SELECT 'roster',id,maker,created,'proposal' FROM s2_rosters
 UNION ALL SELECT 'custody',epoch,actor,created,change FROM s2_roster_log
 UNION ALL SELECT 'vote',id,actor,created,kind||'#'||task FROM s2_votes
) UNION ALL SELECT * FROM (SELECT 'alert',id,actor,created,code||':'||active FROM s2_alerts
 UNION ALL SELECT 'launch',revision,actor,changed,stage FROM launch_history
 UNION ALL SELECT 'request',id,applicant,requested,action FROM launch_requests
 UNION ALL SELECT 'decision',request_id,reviewer,reviewed,verdict FROM launch_decisions UNION ALL SELECT 'scan',id,actor,created,low||'-'||high FROM s2_scan_checks))
 UNION ALL SELECT * FROM (SELECT 'suspend' event,id,maker actor,created,'admin#'||target detail FROM s2_suspensions
 UNION ALL SELECT 'suspendReview',request,reviewer,created,verdict FROM s2_suspension_reviews
 UNION ALL SELECT 'month',id,actor,created,period||' v'||version||' '||action FROM s2_months
 UNION ALL SELECT 'ticket',id,actor,created,ref||' v'||version||' '||status FROM s2_notes)
 UNION ALL SELECT 'risk',id,actor,created,'withdrawal#'||task||' v'||generation FROM s2_clearances
 UNION ALL SELECT 'requeue',id,actor,created,'alert#'||alert FROM s2_replays
 UNION ALL SELECT 'arbitration',id,admin_id,decided,decision FROM disputes WHERE decision IS NOT NULL`;

export async function exportCloses(db){
  const {results}=await db.prepare(`SELECT c.id,c.day,c.version,c.actor,c.created,c.summary,r.reviewer,r.verdict,r.created reviewed
    FROM s2_closes c LEFT JOIN s2_reviews r ON c.id=r.close_id ORDER BY c.id LIMIT 5001`).all();
  check(results.length<=5000,413,"split_export");
  const field=x=>{
    const value=String(x??"").replace(/[\r\n]/g," ");
    return '"'+(/^[\s]*[=+@-]/.test(value)&&!/^-[0-9]+$/.test(value)?"'":"")+value.replaceAll('"','""')+'"';
  };
  const rows=[["id","UTC day","version","actor","submitted UTC seconds","reviewer","reviewed UTC seconds","state","height","events","postings","difference micros","issues","evidence"]];
  for(const r of results){
    const s=JSON.parse(r.summary);
    rows.push([r.id,r.day,r.version,r.actor,r.created,r.reviewer,r.reviewed,r.verdict||s.status,
      s.height,s.events,s.postings,s.unbalanced,s.issues.join("|"),s.evidence]);
  }
  return new Response("\uFEFF"+rows.map(r=>r.map(field).join(",")).join("\r\n"),{headers:{
    "Content-Type":"text/csv;charset=utf-8","Cache-Control":"no-store","Content-Disposition":'attachment; filename="s2-closes.csv"'}});
}
export async function operation({db,admin,body,live,owner,write,auth}){
  const {action,reason,epoch,id}=body;
  const valid=n=>Number.isSafeInteger(n)&&n>0;
  if(action==="compare"){
    check(admin.owner,403,"role");
    const {low,high,expected,token,destination}=body;
    check(valid(low)&&valid(high)&&high>=low&&high-low<2000&&Array.isArray(expected)
      &&expected.length>0&&expected.length<=250&&[token,destination].every(x=>typeof x==="string"&&/^0x[a-f0-9]{40}$/.test(x))
      &&expected.every(r=>r&&valid(r.height)&&r.height>=low&&r.height<=high&&Number.isSafeInteger(r.index)
        &&r.index>=0&&typeof r.tx==="string"&&/^0x[0-9a-f]{64}$/.test(r.tx)
        &&typeof r.raw==="string"&&/^[1-9][0-9]{0,77}$/.test(r.raw))
      &&new Set(expected.map(r=>r.tx+"_"+r.index)).size===expected.length,400,"range");
    const logs=expected.map(({height,tx,index,raw})=>({height,tx,index,raw}));
    return write(`INSERT INTO s2_scan_checks(actor,token,destination,low,high,expected,reason)
      SELECT ?2,token,address,?5,?6,?7,?8 FROM scan_progress
      WHERE network='BEP20' AND token=?3 AND address=?4 AND height>=?6 AND ${owner}
      RETURNING id`,token,destination,low,high,JSON.stringify(logs),reason);
  }
  if(action==="sample"){
    check(admin.owner,403,"role");
    const rows=await db.prepare(`INSERT INTO s2_alerts(code,active,actor)
      SELECT code,active,?2 FROM s2_alert_changes WHERE ${owner} RETURNING id`).bind(...auth).all();
    return json({changes:rows.results.length});
  }
  check(Number.isSafeInteger(epoch)&&epoch>=0,400,"epoch");
  if(action==="rotate"){
    check(admin.owner,403,"role");
    const group=body.members;
    check(Array.isArray(group)&&group.length===3&&group.every(m=>m&&valid(m.id)&&
      typeof m.device==="string"&&/^[A-Z][A-Z0-9_-]{0,15}$/.test(m.device))&&
      new Set(group.map(m=>m.device)).size===3&&new Set(group.map(m=>m.id)).size===3,400,"roster");
    return write(`INSERT INTO s2_rosters(base,maker,members,reason)
      SELECT ?3,?2,?4,?5 FROM s2_epoch WHERE current_epoch=?3 AND ${owner}
      RETURNING id`,epoch,JSON.stringify(group.map(({id,device})=>({id,device}))),reason);
  }
  check(valid(id),400,"id");
  if(action==="activate"){
    check(!admin.owner&&admin.permissions.includes("launch.review"),403,"role");
    return write(`INSERT INTO s2_roster_log(epoch,roster,actor,change,reason)
      SELECT current_epoch+1,?4,?2,'activate',?5 FROM s2_epoch WHERE current_epoch=?3 AND ${live}
      RETURNING epoch`,epoch,id,reason);
  }
  if(action==="revoke"){
    check(admin.owner,403,"role");
    return write(`INSERT INTO s2_roster_log(epoch,roster,actor,change,revoked,reason)
      SELECT epoch+1,roster,?2,'revoke',?4,?5 FROM s2_roster_log WHERE epoch=?3 AND ${owner}
      RETURNING epoch`,epoch,id,reason);
  }
  check(action==="attest"&&admin.permissions.includes("s2.custody"),403,"role");
  const task=await db.prepare("SELECT * FROM s2_tasks WHERE kind=? AND id=?").bind(body.kind||"",id).first();
  check(task&&body.tag===await taskTag(task)&&valid(body.revision),409,"task_changed");
  return write(`INSERT INTO s2_votes(epoch,revision,kind,task,attempt,generation,micros,target,token,actor,reason)
    SELECT ?3,?4,kind,id,attempt,generation,micros,target,token,?2,?5 FROM s2_tasks
    WHERE kind=?6 AND id=?7 AND attempt=?8 AND micros=?9 AND target=?10 AND token=?11 AND approver=?12 AND generation=?13
    AND ${live} RETURNING id`,epoch,body.revision,reason,task.kind,id,task.attempt,task.micros,task.target,task.token,task.approver,task.generation);
}

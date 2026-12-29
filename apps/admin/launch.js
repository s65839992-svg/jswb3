import {checkFinanceActor,requireAdmin} from "../worker/auth/admin.js";
import {json,requireCondition,sessionDigest,uid} from "../worker/auth/http.js";

export const operations=["register","publish","match","quote","order","BEP20","TRC20","withdraw","payout","credit","settle"];
const valid=ok=>requireCondition(ok,400,"invalid");
const stages=["sandbox","S0","S1","S2"];
export function nextPolicy(row,body){
  requireCondition(body.revision===row.revision,409,"launch_changed");
  valid(typeof body.reason==="string" && body.reason.trim().length>0 && body.reason.length<=200);
  const current=JSON.parse(row.stopped);
  const next={stage:row.stage,members:JSON.parse(row.members),trc:row.trc,stopped:current};
  // A stop request never depends on roster validity or an unrelated configuration edit.
  if(body.action==="stop" || body.action==="resume"){
    valid(Array.isArray(body.operations) && body.operations.length && body.operations.every(k=>operations.includes(k)));
    if(body.action==="resume") valid(body.reconciled===true && body.approved===true);
    next.stopped=body.action==="stop" ? [...new Set([...current,...body.operations])] :
      current.filter(k=>!body.operations.includes(k));
  }else{
    valid(body.action==="configure" && body.approved===true && stages.includes(body.stage)
      && body.stage!=="sandbox" && stages.indexOf(body.stage)<=stages.indexOf(row.stage)+1);
    valid(Array.isArray(body.members) && body.members.length<=50 && typeof body.trc==="boolean");
    valid(body.stage==="S2" ? body.members.length>=20 : !body.members.length && !body.trc);
    next.stage=body.stage;
    next.members=body.members.map(value=>{
      valid(typeof value==="string" && /^U\d{5,}$/.test(value));
      const id=Number(value.slice(1));
      valid(Number.isSafeInteger(id) && id>0 && uid(id)===value);
      return id;
    });
    valid(new Set(next.members).size===next.members.length);
    if(body.trc && !row.trc) valid(row.stage==="S2" && body.networkApproved===true);
    next.trc=Number(body.trc);
  }
  return next;
}

export async function launchAccess(context,review=false){
  requireCondition(context.url.origin==="https://jswb3-staging.bitmorgan.workers.dev",403,"forbidden");
  const admin=await requireAdmin(context,review?"launch.review":"owner");
  if(review) requireCondition(!admin.owner,403,"forbidden");
  const row=await context.db.prepare("SELECT * FROM launch_current").first();
  requireCondition(row,503,"launch_paused");
  return {admin,row};
}
export async function waiting(db){
  return (await db.prepare("SELECT * FROM launch_waiting ORDER BY id DESC LIMIT 20").all()).results;
}
export async function decideLaunch(context,body){
  const {admin,row}=await launchAccess(context,true);
  checkFinanceActor(admin,body);
  valid(["approve","reject"].includes(body.action) && Number.isSafeInteger(body.id) && body.id>0
    && typeof body.reason==="string" && body.reason.trim() && body.reason.length<=200);
  requireCondition(body.revision===row.revision,409,"launch_changed");
  const saved=await context.db.prepare(`
    INSERT INTO launch_decisions(request_id,reviewer,verdict,note)
    SELECT r.id,?1,?2,?3 FROM launch_waiting r
    JOIN sessions s ON s.actor=?1 AND s.digest=?4 AND s.kind='admin' AND s.expires_at>unixepoch()
    WHERE r.base=?5 AND r.id=?6 AND r.applicant<>?1 RETURNING request_id`)
    .bind(admin.id,body.action,body.reason.trim(),await sessionDigest(context.request,"admin"),row.revision,body.id).first();
  requireCondition(saved,409,"launch_changed");
  return json({ok:true});
}
export async function readLaunch(context){
  const {admin,row}=await launchAccess(context);
  return json({...row,expectedAdmin:admin.uid,members:JSON.parse(row.members).map(id=>uid(id)),
    trc:Boolean(row.trc),stopped:JSON.parse(row.stopped),operations});
}
export async function changeLaunch(context,body){
  const {admin,row}=await launchAccess(context);
  checkFinanceActor(admin,body);
  const next=nextPolicy(row,body);
  if(body.action!=="stop"){
    const request=await context.db.prepare(`
      INSERT INTO launch_requests(base,applicant,action,reason,stage,members,trc,stopped)
      SELECT p.revision,a.id,?1,?2,?3,?4,?5,?6 FROM launch_current p
      JOIN admins a ON a.id=?7 AND a.enabled=1 AND a.role_id=1
      JOIN sessions s ON s.actor=a.id AND s.digest=?8 AND s.kind='admin' AND s.expires_at>unixepoch()
      WHERE p.revision=?9 AND NOT EXISTS(SELECT 1 FROM launch_waiting)
       AND (?1='resume' OR NOT EXISTS(
         SELECT 1 FROM json_each(?4) m LEFT JOIN users u ON u.id=m.value WHERE u.id IS NULL OR u.frozen<>0))
      RETURNING id`).bind(body.action,body.reason.trim(),next.stage,JSON.stringify(next.members),next.trc,
        JSON.stringify(next.stopped),admin.id,await sessionDigest(context.request,"admin"),row.revision).first();
    requireCondition(request,409,"launch_changed");
    return json({ok:true,pending:request.id,revision:row.revision},202);
  }
  const saved=await context.db.prepare(`
    INSERT INTO launch_history(revision,actor,reason,stage,members,trc,stopped)
    SELECT p.revision+1,a.id,?1,?2,?3,?4,?5 FROM launch_current p
    JOIN admins a ON a.id=?6 AND a.enabled=1 AND a.role_id=1
    JOIN sessions s ON s.actor=a.id AND s.kind='admin' AND s.digest=?7 AND s.expires_at>unixepoch()
    WHERE p.revision=?8
    RETURNING revision`).bind(body.reason.trim(),next.stage,JSON.stringify(next.members),next.trc,
      JSON.stringify(next.stopped),admin.id,await sessionDigest(context.request,"admin"),row.revision).first();
  requireCondition(saved,409,"launch_changed");
  return json({ok:true,revision:saved.revision});
}

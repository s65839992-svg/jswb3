import {rehearsal} from "./rehearsal.js";
import {investigationAction,investigationReport} from "./investigation.js";
import {terms} from "./terms.js";
import {exportRecovery,recoveryData,proofAction,verifyProof} from "./recovery-desk.js";
import {independentClose} from "./independent.js";
import {portal} from "./portal.js";
import {statement,lookup} from "./activity.js";
import {monthAction,batchReview,tickets} from "./desk.js";
import {security} from "./security.js";
import {overview,carry} from "./overview.js";
import {ledger} from "./ledger.js";
import {attach,inspect} from "./evidence.js";
import {service} from "./aftercare.js";
import {decide} from "../../apps/orders/fulfillment.js";
import {dailyReport,reportCSV} from "./report.js";
import {userView} from "./user.js";
import {auditSQL,operation,exportCloses,taskTag} from "./operations.js";
import {requireAdmin,checkFinanceActor} from "../../apps/worker/auth/admin.js";
import {digest} from "../../apps/worker/auth/crypto.js";
import {sessionDigest,json,requireCondition as ensure,HttpError} from "../../apps/worker/auth/http.js";
import {nextPolicy} from "../../apps/admin/launch.js";

import {dashboard} from "./view.js";

const origin="https://s2.invalid";
const live=`EXISTS(SELECT 1 FROM sessions s JOIN admins a ON a.id=s.actor
  WHERE s.kind='admin' AND s.digest=?1 AND s.actor=?2 AND s.expires_at>unixepoch() AND a.enabled=1
    AND EXISTS(SELECT 1 FROM admin_roles r,json_each(r.permissions) p WHERE r.id=a.role_id AND p.value='finance.read'))`;
const owner=live+" AND EXISTS(SELECT 1 FROM admins WHERE id=?2 AND role_id=1)";
async function handle(request,env){
  const url=new URL(request.url);
  if(url.origin!==origin || !["/s2/terms","/my","/my/balance","/admin","/admin/finance","/admin/s2","/s2/account","/s2/aftercare","/s2/history","/s2/evidence","/s2/security","/s2/statement"].includes(url.pathname) || env?.MODE!=="isolated")
    return new Response(null,{status:404});
  const db=env.DB;
  ensure(await db.prepare("SELECT 1 AS ok FROM app_metadata WHERE key='environment' AND value='s2-isolated'").first(),403,"isolated_only");
  const context={db,request,url,images:env.IMAGES};
  if(["/my","/my/balance","/admin","/admin/finance"].includes(url.pathname))ensure(request.method==="GET",405,"read_only");
  if(url.pathname==="/s2/terms")return terms(context);
  if(url.pathname==="/my")return portal(context);
  if(url.pathname==="/my/balance")return userView(context);
  if(url.pathname==="/s2/statement")return statement(context);
  if(url.pathname==="/s2/security")return security(context,env.FACTOR);
  if(url.pathname==="/s2/evidence")return attach(context);
  if(url.pathname==="/s2/account"||url.pathname==="/s2/history")return userView(context);
  if(url.pathname==="/s2/aftercare")return service(context);
  const admin=await requireAdmin(context,"finance.read");
  const has=permission=>admin.permissions.includes(permission);
  const sourceOnly=admin.permissions.some(p=>p.startsWith("s2.source."));
  if(sourceOnly)ensure(request.method==="POST"&&url.pathname==="/admin/s2",403,"source_only");
  const reviewing=has("launch.review")||has("withdrawals.review");
  ensure(admin.owner||!((has("s2.custody")&&(reviewing||has("withdrawals.manage")))||
    (has("withdrawals.manage")&&reviewing)),403,"role_conflict");
  if(url.pathname==="/admin")return portal(context,admin);
  if(url.pathname==="/admin/finance")return new Response(null,{status:303,headers:{"Cache-Control":"no-store",Location:"/admin/s2?lang="+(url.searchParams.get("lang")==="en"?"en":"zh")}});
  const canReport=admin.owner||has("launch.review");
  const policy=await db.prepare("SELECT * FROM launch_current").first();
  if(request.method==="GET"){
    const archiveResponse=await investigationReport(db,url,canReport);
    if(archiveResponse)return archiveResponse;
    if(url.searchParams.get("export")==="recovery"){
      ensure(canReport,403,"role");
      return exportRecovery(db);
    }
    if(url.searchParams.has("caseId"))return inspect(context,admin.id);
    if(url.searchParams.has("find")){
      ensure(canReport,403,"role");
      return lookup(db,url);
    }
    if(url.searchParams.get("export")==="csv"){
      ensure(canReport,403,"role");
      return exportCloses(db);
    }
    if(url.searchParams.get("export")==="tickets"){
      ensure(canReport,403,"role");
      return tickets(db,url,true);
    }
    if(url.searchParams.has("snapshot")){
      ensure(canReport,403,"role");
      const saved=await db.prepare("SELECT report FROM s2_months WHERE id=? AND action='close'").bind(url.searchParams.get("snapshot")).first();
      ensure(saved,404,"snapshot");
      return reportCSV(JSON.parse(saved.report));
    }
    if(url.searchParams.has("carry")){
      ensure(canReport,403,"role");
      const month=url.searchParams.get("carry");
      const saved=await db.prepare("SELECT carry FROM s2_locked WHERE period=?").bind(month).first();
      if(saved)return new Response("\uFEFF"+saved.carry,{headers:{"Content-Type":"text/csv;charset=utf-8","Cache-Control":"no-store","Content-Disposition":'attachment; filename="locked-'+month+'.csv"'}});
      return carry(db,month);
    }
    if(url.searchParams.has("ledger")){
      ensure(canReport,403,"role");
      return ledger(db,url);
    }
    const day=url.searchParams.get("month")??url.searchParams.get("day")??new Date().toISOString().slice(0,10);
    const period=day.slice(0,7);
    const locked=canReport?await db.prepare("SELECT report FROM s2_locked WHERE period=?").bind(period).first():null;
    const report=canReport?(locked&&day.length===7?JSON.parse(locked.report):await dailyReport(db,day)):null;
    if(url.searchParams.get("export")==="daily"){
      ensure(canReport,403,"role");
      return reportCSV(report);
    }
    const deskData=canReport?{period,locked,list:await tickets(db,url,false),
      last:await db.prepare("SELECT version,action,created FROM s2_last_month WHERE period=?").bind(period).first(),
      history:(await db.prepare("SELECT id,version,actor,action,reason,created FROM s2_months WHERE period=? ORDER BY version DESC LIMIT 20").bind(period).all()).results}:null;
    const arbitrate=admin.permissions.includes("disputes.manage");
    const names=["cases","flight","legacy","requests","history","audit","alerts","tasks","rosters","disputes","queue","tracking","notes","access","high","suspensions"];
    const queries=["SELECT * FROM s2_cases ORDER BY (state='closed'),day DESC",
      "SELECT * FROM s2_inflight ORDER BY kind,id","SELECT * FROM s2_legacy ORDER BY id",
      "SELECT * FROM launch_waiting ORDER BY id DESC",
      "SELECT c.id,c.day,c.version,c.actor,c.note,c.summary,r.reviewer,r.verdict,r.note review_note FROM s2_closes c LEFT JOIN s2_reviews r ON c.id=r.close_id ORDER BY c.id DESC",
      "SELECT * FROM ("+auditSQL+") ORDER BY created DESC,event,id DESC",
      "SELECT * FROM s2_alerts ORDER BY id DESC",
      "SELECT t.*,(SELECT count(*) FROM s2_valid_votes v WHERE v.kind=t.kind AND v.task=t.id) votes FROM s2_tasks t ORDER BY kind,id",
      "SELECT * FROM s2_rosters WHERE base=(SELECT current_epoch FROM s2_epoch) AND created BETWEEN unixepoch()-1799 AND unixepoch() ORDER BY id DESC",
      arbitrate?`SELECT d.id,d.order_id,d.phase,d.kind,d.cycle,d.reason,d.decision,d.note,d.opened,
        (SELECT json_group_array(slot) FROM s2_seals WHERE batch=d.upload_batch) slots,d.decided,d.admin_id,f.payable_amount,coalesce(old.proof,CASE WHEN d.cycle=f.cycle THEN f.proof END) proof
        FROM disputes d JOIN fulfillment f ON d.order_id=f.id LEFT JOIN returned_deliveries old ON old.case_id=d.id
        ORDER BY d.decision IS NOT NULL,d.id DESC`:"SELECT 1 WHERE 0",
      "SELECT q.*,a.code,a.active FROM s2_outbox q JOIN s2_alerts a ON q.alert=a.id ORDER BY q.accepted IS NOT NULL,q.alert DESC",
      canReport?"SELECT * FROM s2_tracking ORDER BY ref":"SELECT 1 WHERE 0",canReport?"SELECT * FROM s2_notes ORDER BY id DESC":"SELECT 1 WHERE 0",
      arbitrate?"SELECT * FROM s2_access ORDER BY id DESC":"SELECT 1 WHERE 0",
      canReport?"SELECT * FROM s2_high ORDER BY cleared,id":"SELECT 1 WHERE 0",
      canReport?"SELECT * FROM s2_pending_suspensions ORDER BY id DESC":"SELECT 1 WHERE 0"];
    const pages={};
    const statements=queries.map((q,i)=>{
      const key=names[i], page=Number(url.searchParams.get(key)??1);
      ensure(Number.isSafeInteger(page)&&page>=1&&page<=100000,400,"page");
      pages[key]={page};
      const restricted=!canReport&&["cases","legacy","requests","history","audit","rosters","tracking","notes"].includes(key);
      return db.prepare((restricted?"SELECT 1 WHERE 0":q)+" LIMIT 21 OFFSET ?").bind((page-1)*20);
    });
    const rows=await db.batch([...statements,...["SELECT * FROM s2_hold","SELECT * FROM s2_epoch",
      "SELECT * FROM s2_keepers","SELECT * FROM s2_signals",
      "SELECT r.members FROM s2_rosters r JOIN s2_roster_log l ON l.roster=r.id WHERE l.change='activate' AND l.epoch=(SELECT current_epoch FROM s2_epoch)"].map(sql=>db.prepare(sql))]);
    const lists=names.map((key,i)=>{
      pages[key].more=rows[i].results.length>20;
      return rows[i].results.slice(0,20);
    });
    const [cases,flight,legacy,requests,history,audit,alerts,tasks,rosters,disputes,queue,tracking,notes,access,high,suspensions]=lists;
    const [hold,epochs,keepers,signals,active]=rows.slice(names.length).map(x=>x.results);
    for(const task of tasks)task.tag=await taskTag(task);
    return dashboard(admin,policy,[cases,flight,legacy,requests,history,hold],url.searchParams.get("lang")==="en",
      {recovery:canReport?await recoveryData(db,url):null,inspections:canReport?(await db.prepare("SELECT * FROM s2_inspections ORDER BY id DESC LIMIT 5").all()).results:[],deskData,pages,audit,alerts,tasks,rosters,report,arbitrate,disputes,queue,tracking,notes,access,high,suspensions,overview:canReport?await overview(db):null,epoch:epochs[0].current_epoch,keepers,signals,active:canReport?JSON.parse(active[0]?.members||"[]"):[]});
  }
  ensure(request.method==="POST" && request.headers.get("Origin")===origin,403,"origin");
  ensure(request.headers.get("Content-Type")?.split(";")[0].trim()==="application/json",415,"json");
  ensure(request.body,400,"invalid");
  const chunks=[];
  let size=0;
  for await(const chunk of request.body){
    size+=chunk.byteLength;
    ensure(size<=1000000,413,"large");
    chunks.push(chunk);
  }
  const raw=await new Blob(chunks).text();
  let body;
  try{body=JSON.parse(raw);}catch{throw new HttpError(400,"invalid");}
  ensure(body && typeof body==="object",400,"invalid");
  checkFinanceActor(admin,body);
  if(sourceOnly)ensure(body.action==="sourceReceipt",403,"source_only");
  if(body.action==="emergency"){
    body.action="stop";
    body.operations=["order","match","quote","BEP20","withdraw","payout","credit","settle","TRC20"];
  }
  const {action,reason}=body;
  ensure(typeof reason==="string" && reason.trim() && reason.length<=200,400,"reason");
  const reviewer=action==="review" || action==="decide";

  const auth=[await sessionDigest(request,"admin"),admin.id];
  async function write(sql,...values){
    let row;
    try{row=await db.prepare(sql).bind(...auth,...values).first();}
    catch(e){
      if(!/custody_conflict|constraint|review_denied|candidate_denied|launch_changed|invalid_revision/i.test(e.message))throw e;
    }
    ensure(row,409,"conflict");
    return json(row);
  }
  const result=await rehearsal({admin,body,live,owner,write});
  if(result)return result;
  const investigation=investigationAction({body,admin,write,owner,live,db});
  if(investigation)return investigation;
  if(action==="proof")return proofAction({body,admin,db,write,owner});
  if(action==="termsVersion"){
    ensure(admin.owner,403,"role");
    ensure(Number.isSafeInteger(body.version)&&[body.zh,body.en].every(x=>typeof x==="string"&&x.trim()&&x.length<=3950),400,"terms");
    return write(`INSERT INTO s2_terms(version,zh,en) SELECT ?3,?4,?5 WHERE ${owner} RETURNING version`,
      body.version,"仅限隔离模拟。"+body.zh,"Simulation only. "+body.en);
  }
  if(action==="duty"){
    ensure(canReport,403,"role");
    ensure(Number.isSafeInteger(body.id)&&["ack","resolve"].includes(body.step),400,"step");
    return write(`INSERT INTO s2_duty(alert,step,actor,note)
      SELECT ?3,?4,?2,?5 WHERE ${live} RETURNING alert`,body.id,body.step,reason);
  }
  if(action==="investigate"){
    ensure(admin.owner,403,"role");
    ensure(Number.isSafeInteger(body.id)&&typeof body.reference==="string"&&/^FORK-[A-Z0-9-]{4,48}$/.test(body.reference),400,"reference");
    return write(`INSERT INTO s2_investigations(request,case_ref)
      SELECT id,?4 FROM s2_fork_pending WHERE id=?3 AND maker=?2 AND ${owner} RETURNING request`,body.id,body.reference);
  }
  if(action==="forkRequest"){
    ensure(admin.owner,403,"role");
    ensure(Number.isSafeInteger(body.id),400,"incident");
    return write(`INSERT INTO s2_fork_requests(incident,revision,maker,note)
      SELECT f.id,l.revision,?2,?4 FROM s2_forks f CROSS JOIN launch_current l WHERE f.id=?3 AND f.cleared IS NULL
      AND NOT EXISTS(SELECT 1 FROM s2_fork_pending) AND ${owner} RETURNING id`,body.id,reason);
  }
  if(action==="forkReview"){
    ensure(!admin.owner&&has("launch.review"),403,"role");
    ensure(Number.isSafeInteger(body.id)&&["approve","reject"].includes(body.verdict),400,"review");
    return write(`INSERT INTO s2_fork_votes(request,reviewer,verdict,note)
      SELECT ?3,?2,?4,?5 WHERE ${live}
      AND (SELECT case_ref FROM s2_investigations WHERE request=?3) IS ?6 RETURNING request`,body.id,body.verdict,reason,body.reference??null);
  }
  if(action==="adjust"){
    ensure(admin.owner,403,"role");
    ensure(Number.isSafeInteger(body.target)&&Number.isSafeInteger(body.amount)&&
      ["recover","writeoff","redeliver"].includes(body.kind)&&typeof body.reference==="string"&&/^REF-[A-Z0-9-]{4,48}$/.test(body.reference),400,"adjustment");
    return write(`INSERT INTO s2_adjustments(kind,target,amount,reference,maker,reason)
      SELECT ?3,?4,?5,?6,?2,?7 WHERE ${owner} RETURNING id`,body.kind,body.target,body.amount,body.reference,reason);
  }
  if(action==="adjustReview"){
    ensure(!admin.owner&&has("launch.review"),403,"role");
    ensure(Number.isSafeInteger(body.id)&&["approve","reject"].includes(body.verdict),400,"decision");
    if(body.verdict==="approve"&&await db.prepare("SELECT 1 FROM s2_adjustments WHERE id=? AND kind<>'redeliver'").bind(body.id).first())
      await verifyProof(db,body.id);
    return write(`INSERT INTO s2_signoffs(adjustment,reviewer,verdict,reason)
      SELECT ?3,?2,?4,?5 WHERE ${live} RETURNING adjustment`,body.id,body.verdict,reason);
  }
  if(action==="recoveryFile"){
    ensure(!admin.owner&&has("withdrawals.review"),403,"role");
    ensure(Number.isSafeInteger(body.id)&&typeof body.reference==="string"&&/^CASE-[A-Z0-9-]{4,48}$/.test(body.reference),400,"reference");
    ensure(Number.isSafeInteger(body.loss)&&Number.isSafeInteger(body.recovered)&&typeof body.otherPayment==="boolean"
      &&["open","recovered","not_applicable"].includes(body.pursuit),400,"loss_record");
    return write(`INSERT INTO s2_recovery_files(proposal,actor,reference,reason,loss,recovered,pursuit,other_payment)
      SELECT ?3,?2,?4,?5,?6,?7,?8,?9 WHERE ${live} RETURNING proposal`,body.id,body.reference,reason,
      body.loss,body.recovered,body.pursuit,Number(body.otherPayment));
  }
  if(action==="month")return monthAction({db,admin,body,write,live});
  if(action==="batchReview")return batchReview({db,admin,body,auth,live});
  if(action==="suspend"){
    ensure(admin.owner,403,"role");
    ensure(Number.isSafeInteger(body.id),400,"target");
    return write(`INSERT INTO s2_suspensions(target,role,maker,reason)
      SELECT id,role_id,?2,?4 FROM admins WHERE id=?3 AND enabled=1 AND role_id<>1 AND ${owner} RETURNING id`,body.id,reason);
  }
  if(action==="suspendReview"){
    ensure(!admin.owner&&admin.permissions.includes("launch.review"),403,"role");
    ensure(Number.isSafeInteger(body.id)&&["approve","reject"].includes(body.verdict),400,"review");
    return write(`INSERT INTO s2_suspension_reviews(request,reviewer,verdict,reason)
      SELECT ?3,?2,?4,?5 WHERE ${live} RETURNING request`,body.id,body.verdict,reason);
  }
  if(action==="clearRisk"){
    ensure(admin.owner,403,"role");
    ensure(Number.isSafeInteger(body.id)&&Number.isSafeInteger(body.version),400,"risk");
    return write(`INSERT INTO s2_clearances(task,generation,actor,reason)
      SELECT ?3,?4,?2,?5 WHERE ${owner} RETURNING id`,body.id,body.version,reason);
  }
  if(action==="track"){
    ensure(typeof body.ref==="string"&&Number.isSafeInteger(body.version)&&typeof body.status==="string",400,"tracking");
    ensure(admin.owner||admin.permissions.includes("launch.review"),403,"role");
    return write(`INSERT INTO s2_notes(ref,version,actor,status,note)
      SELECT ?3,?4,?2,?5,?6 WHERE ${live} RETURNING id`,body.ref,body.version,body.status,reason);
  }
  if(action==="arbitrate"){
    ensure(Number.isSafeInteger(body.id)&&body.id>0,400,"case");
    return decide(context,{id:String(body.id),decision:body.decision,note:reason});
  }
  if(action==="retry"){
    ensure(admin.owner,403,"role");
    ensure(Number.isSafeInteger(body.id)&&body.id>0,400,"id");
    return write(`INSERT INTO s2_replays(alert,actor,reason)
      SELECT alert,?2,?4 FROM s2_outbox WHERE alert=?3 AND failed IS NOT NULL AND accepted IS NULL AND ${owner}
      RETURNING alert`,body.id,reason);
  }
  if(["compare","sample","rotate","activate","revoke","attest"].includes(action))
    return operation({db,admin,body,live,owner,write,auth});
  ensure(reviewer ? !admin.owner && admin.permissions.includes("launch.review") : admin.owner,403,"role");
  if(action==="independentClose"){
    ensure(body.chain?.chainId==="97",400,"fixture");
    try{return json(independentClose(body.chain,body.book,body.business));}
    catch{throw new HttpError(400,"snapshot");}
  }
  if(action==="close"){
    let summary;
    try{summary=independentClose(body.chain,body.book,body.business);}catch{throw new HttpError(400,"snapshot");}
    ensure(body.chain.chainId==="97" && Number.isSafeInteger(body.version) && body.version>0,400,"fixture");
    summary.assetKey=await digest(JSON.stringify([body.chain.chainId,body.chain.tokenId,body.chain.decimals]));
    summary.evidence=await digest(JSON.stringify([body.chain,body.book,body.business]));
    return write(`INSERT INTO s2_closes(day,version,actor,summary,note)
      SELECT ?3,?4,?2,?5,?6 WHERE ${owner} AND ?3<date('now')
      RETURNING id,version`,summary.day,body.version,JSON.stringify(summary),reason);
  }
  if(reviewer){
    ensure(["approve","reject"].includes(body.verdict) && Number.isSafeInteger(body.id),400,"decision");
    return write(action==="review"?
      `INSERT INTO s2_reviews(close_id,reviewer,verdict,note)
       SELECT ?3,?2,?4,?5 WHERE ${live} RETURNING close_id`:
      `INSERT INTO launch_decisions(request_id,reviewer,verdict,note)
       SELECT id,?2,?4,?5 FROM launch_waiting WHERE id=?3 AND ${live}
        AND EXISTS(SELECT 1 FROM admins a JOIN admin_roles r ON a.role_id=r.id
          WHERE a.id=?2 AND a.role_id<>1 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='finance.read')) RETURNING request_id`,
      body.id,body.verdict,reason);
  }
  ensure(["configure","stop","resume"].includes(action) && !body.trc,400,"action");
  const next=nextPolicy(policy,body);
  ensure(["S1","S2"].includes(next.stage),400,"stage");
  if(action==="stop") return write(`INSERT INTO launch_history(revision,actor,reason,stage,members,trc,stopped)
    SELECT revision+1,?2,?3,stage,members,trc,?4 FROM launch_current WHERE revision=?5 AND ${owner}
    RETURNING revision`,reason,JSON.stringify(next.stopped),policy.revision);
  return write(`INSERT INTO launch_requests(base,applicant,action,reason,stage,members,trc,stopped)
    SELECT revision,?2,?3,?4,?5,?6,0,?7 FROM launch_current WHERE revision=?8 AND ${owner}
    AND NOT EXISTS(SELECT 1 FROM launch_waiting)
    AND NOT EXISTS(SELECT 1 FROM json_each(?6) m LEFT JOIN users u ON u.id=m.value WHERE u.id IS NULL OR u.frozen<>0)
    RETURNING id`,action,reason,next.stage,JSON.stringify(next.members),JSON.stringify(next.stopped),policy.revision);
}
export default {async fetch(request,env){
  try{return await handle(request,env);}
  catch(e){if(/candidate_denied/.test(e.message))return json({error:"conflict"},409);return e instanceof HttpError?json({error:e.message},e.status):json({error:"unavailable"},503);}
}};

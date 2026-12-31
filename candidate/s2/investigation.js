import {reportCatalog} from "./report-catalog.js";
import {importStatement,sealReport,readArchive} from "./assurance.js";
import {json,requireCondition as ensure} from "../../apps/worker/auth/http.js";

const reports=new Map(reportCatalog.map(([name,,,sql])=>[name,sql]));
export async function investigationReport(db,url,canReport){
  const name=url.searchParams.get("export");
  ensure(["export","archive","page"].every(k=>url.searchParams.getAll(k).length<=1),400,"ambiguous_report");
  if(!reports.has(name)){
    ensure(!url.searchParams.has("archive")&&(name===null||["recovery","csv","tickets","daily"].includes(name)),400,"report");
    return;
  }
  ensure(canReport,403,"role");
  const page=Number(url.searchParams.get("page")??1);
  ensure(Number.isSafeInteger(page)&&page>=1&&page<=100000,400,"page");
  if(url.searchParams.has("archive"))return readArchive(db,url,page);
  const {results}=await db.prepare("SELECT * FROM "+reports.get(name)+" LIMIT 101 OFFSET ?").bind((page-1)*100).all();
  return json({page,more:results.length>100,rows:results.slice(0,100)},200,
    {"Content-Disposition":'attachment; filename="'+name+'-'+page+'.json"'});
}

export function investigationAction({body,admin,write,owner,live,db}){
  const {action,reason,id,verdict}=body;
  if(action==="accessBatch"){
    ensure(!admin.owner&&admin.permissions.includes("launch.review"),403,"role");
    const {items,step}=body;
    ensure(["restore","reject"].includes(step)&&Array.isArray(items)&&items.length>0&&items.length<=50&&
      items.every(x=>Number.isSafeInteger(x?.id)&&Number.isSafeInteger(x.revision))&&
      new Set(items.map(x=>x.id)).size===items.length,400,"batch");
    return write(`WITH selected AS MATERIALIZED (SELECT c.id,c.version FROM json_each(?3) j JOIN s2_access_state c
      ON c.id=json_extract(j.value,'$.id') AND c.revision=json_extract(j.value,'$.revision')
      WHERE c.state='pending' AND c.actor<>?2 AND (?4='reject' OR c.consent='active'))
      INSERT INTO s2_access_events(account,step,actor,version,expires,note)
      SELECT id,?4,?2,version,CASE WHEN ?4='restore' THEN unixepoch()+2592000 END,?5 FROM selected
      WHERE (SELECT count(*) FROM selected)=json_array_length(?3) AND ${live}
      AND EXISTS(SELECT 1 FROM launch_current WHERE stage='S2')
      AND EXISTS(SELECT 1 FROM admins a JOIN admin_roles r ON r.id=a.role_id,json_each(r.permissions) p
        WHERE a.id=?2 AND a.role_id<>1 AND p.value='launch.review') RETURNING id`,
      JSON.stringify(items.map(({id,revision})=>({id,revision}))),step,reason);
  }
  if(["importStatement","sealReport","handover","access"].includes(action)){
    const deciding=action==="access"&&["restore","reject"].includes(body.step);
    ensure(deciding?!admin.owner&&admin.permissions.includes("launch.review"):admin.owner,403,"role");
    if(action==="importStatement")return importStatement(body,write,owner);
    if(action==="sealReport")return sealReport(db,body.report,reports.get(body.report),write,owner);
    const {revision,assignee,step}=body;
    ensure(Number.isSafeInteger(id)&&Number.isSafeInteger(revision),400,"revision");
    if(action==="handover"){
      ensure(Number.isSafeInteger(assignee),400,"assignee");
      return write(`INSERT INTO s2_handovers(finding,actor,assignee,note)
        SELECT q.id,?2,a.id,?6 FROM s2_case_queue q JOIN admins a ON a.id=?5 JOIN admin_roles r ON a.role_id=r.id
        WHERE q.id=?3 AND q.revision=?4 AND q.verdict IS NULL AND q.assignee IS NOT a.id AND a.enabled=1 AND a.role_id<>1
        AND (SELECT count(DISTINCT value) FROM json_each(r.permissions) WHERE value IN ('finance.read','launch.review'))=2
        AND NOT EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value IN ('s2.custody','withdrawals.manage'))
        AND ${owner} RETURNING id`,id,revision,assignee,reason);
    }
    ensure(["pause","request","restore","reject"].includes(step),400,"step");
    const permission=deciding?live+" AND EXISTS(SELECT 1 FROM admins a JOIN admin_roles r ON r.id=a.role_id,json_each(r.permissions) p WHERE a.id=?2 AND a.role_id<>1 AND p.value='launch.review')":owner;
    return write(`INSERT INTO s2_access_events(account,step,actor,version,expires,note)
      SELECT c.id,?5,?2,c.version,CASE WHEN ?5='restore' THEN unixepoch()+2592000 END,?6
      FROM s2_access_state c JOIN users u ON u.id=c.id WHERE c.id=?3 AND c.revision=?4 AND ${permission}
      AND EXISTS(SELECT 1 FROM launch_current WHERE stage='S2')
      AND ((?5='pause' AND c.state IN ('active','pending')) OR
        (?5='request' AND c.state IN ('paused','expired') AND c.consent='active' AND u.frozen=0) OR
        (?5 IN ('restore','reject') AND c.state='pending' AND c.actor<>?2
         AND (?5='reject' OR (c.consent='active' AND u.frozen=0)))) RETURNING id,expires`,id,revision,step,reason);
  }
  if(action==="assignDuty"||action==="finding"){
    ensure(admin.owner,403,"role");
    if(action==="assignDuty"){
      ensure(Number.isSafeInteger(id)&&Number.isSafeInteger(body.assignee),400,"assignment");
      return write(`INSERT INTO s2_assignment(alert,dispatcher,assignee,note)
        SELECT q.id,?2,a.id,?5 FROM s2_duty_queue q JOIN admins a ON a.id=?4 JOIN admin_roles r ON r.id=a.role_id
        WHERE q.id=?3 AND q.acknowledged=0 AND q.recovered=0 AND a.enabled=1 AND a.id<>?2 AND ${owner}
        AND (SELECT count(DISTINCT value) FROM json_each(r.permissions) WHERE value IN ('finance.read','launch.review'))=2
        AND NOT EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value IN ('s2.custody','withdrawals.manage'))
        RETURNING alert`,id,body.assignee,reason);
    }
    const {snapshot,observed,reference}=body;
    ensure(typeof snapshot==="string"&&snapshot.length<=512&&Number.isSafeInteger(observed)&&observed>=0&&
      typeof reference==="string"&&/^CASE-[A-Z0-9-]{4,48}$/.test(reference),400,"finding");
    return write(`INSERT INTO s2_findings(snapshot,observed,maker,reference,note)
      SELECT snapshot,?4,?2,?5,?6 FROM s2_exception_queue WHERE snapshot=?3 AND ${owner}
      AND NOT EXISTS(SELECT 1 FROM s2_findings_audit WHERE snapshot=?3 AND coalesce(verdict,'approve')<>'reject')
      RETURNING id`,snapshot,observed,reference,reason);
  }
  if(action!=="findingReview"&&action!=="consentReview")return;
  ensure(!admin.owner&&admin.permissions.includes("launch.review"),403,"role");
  ensure(Number.isSafeInteger(id)&&["approve","reject"].includes(verdict),400,"decision");
  const review=live+" AND EXISTS(SELECT 1 FROM admins a JOIN admin_roles r ON r.id=a.role_id,json_each(r.permissions) p WHERE a.id=?2 AND a.role_id<>1 AND p.value='launch.review')";
  if(action==="findingReview")return write(`INSERT INTO s2_findings_review(finding,reviewer,verdict,note)
    SELECT ?3,?2,?4,?5 WHERE ${review} RETURNING finding`,id,verdict,reason);
  return write(`INSERT INTO s2_consent_log(account,version,step,locale,actor,note)
    SELECT c.id,c.version,?4,l.locale,?2,?5 FROM s2_consent_state c JOIN s2_consent_log l ON l.id=c.revision
    JOIN users u ON u.id=c.id WHERE c.revision=?3 AND c.state='pending' AND u.frozen=0
    AND EXISTS(SELECT 1 FROM launch_current WHERE stage='S2') AND ${review} RETURNING id`,id,verdict,reason);
}

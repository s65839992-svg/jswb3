import {requireCondition as check,json} from "../../apps/worker/auth/http.js";
import {dailyReport} from "./report.js";
import {carry} from "./overview.js";

export async function monthAction({db,admin,body,write,live}){
  const {period,version,decision,reason}=body;
  check(typeof period==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(period)&&Number.isSafeInteger(version),400,"period");
  check(admin.owner?["close","reopen"].includes(decision):admin.permissions.includes("launch.review")&&["approve","reject"].includes(decision),403,"role");
  let report=null,csv=null;
  const rev="coalesce((SELECT rev FROM s2_generation WHERE id=1),0)";
  const {n}=await db.prepare("SELECT "+rev+" n").first();
  if(decision==="close"){
    report=JSON.stringify(await dailyReport(db,period));
    csv=await (await carry(db,period)).text();
    check(!csv.includes(",event_gap")&&csv.length<=750000,409,"check_carry");
  }
  return write(`INSERT INTO s2_months(period,version,action,actor,reason,report,carry)
    SELECT ?3,?4,?5,?2,?6,?7,?8 WHERE ${live} AND (?5<>'close' OR ${rev}=?9) RETURNING id,version`,
    period,version,decision,reason,report,csv,n);
}

export async function tickets(db,url,download){
  const kind=url.searchParams.get("kind")||"",state=url.searchParams.get("state")||"";
  const page=Number(url.searchParams.get("tickets")||1);
  check(["","deposit","missing","withdrawal","refund","timeout","signal","close","notification"].includes(kind)&&
    ["","new","investigate","submit","reject"].includes(state)&&Number.isSafeInteger(page)&&page>0&&page<=100000,400,"filter");
  const {results}=await db.prepare(`SELECT * FROM s2_tickets WHERE (?1='' OR substr(ref,1,instr(ref,'/')-1)=?1)
    AND (?2='' OR state=?2) ORDER BY state='submit' DESC,ref LIMIT ?3 OFFSET ?4`)
    .bind(kind,state,download?2001:21,download?0:(page-1)*20).all();
  if(!download)return {items:results.slice(0,20),more:results.length>20,page,kind,state};
  check(results.length<=2000,413,"filter_required");
  const rows=results.map(r=>{
    check(/^[a-z]+\/[a-z0-9_/-]+$/.test(r.ref)&&/^[a-z_]+$/.test(r.detail),409,"invalid_ticket");
    return [r.ref,r.detail,r.state,r.version].join(",");
  });
  return new Response(["ref,detail,state,version",...rows,""].join("\r\n"),{headers:{
    "Content-Type":"text/csv;charset=utf-8","Cache-Control":"no-store","Content-Disposition":'attachment; filename="tickets.csv"'}});
}

export async function batchReview({db,admin,body,auth,live}){
  check(!admin.owner&&admin.permissions.includes("launch.review")&&!admin.permissions.some(x=>["withdrawals.manage","s2.custody"].includes(x)),403,"role");
  const {items,verdict,reason}=body;
  check(["approve","reject"].includes(verdict)&&Array.isArray(items)&&items.length>0&&items.length<=20&&
    items.every(x=>typeof x?.ref==="string"&&x.ref.length<=100&&Number.isSafeInteger(x.version))&&
    new Set(items.map(x=>x.ref)).size===items.length,400,"selection");
  // Each stale row raises inside the batch. Never report a partial success.
  const sql=`INSERT INTO s2_notes(ref,version,actor,status,note) VALUES(?3,?4,
    CASE WHEN ${live} AND NOT EXISTS(SELECT 1 FROM admins a JOIN admin_roles r ON a.role_id=r.id,json_each(r.permissions) p
      WHERE a.id=?2 AND p.value IN ('withdrawals.manage','s2.custody')) THEN ?2 END,?5,?6)`;
  try{await db.batch(items.map(x=>db.prepare(sql).bind(...auth,x.ref,x.version+1,verdict,reason)));}
  catch(e){if(!/candidate_denied|constraint/i.test(e.message))throw e;check(false,409,"changed");}
  return json({reviewed:items.length});
}

export function desk({period,last,history,list,locked},admin,t,form,tag,esc,en){
  const review=!admin.owner&&admin.permissions.includes("launch.review");
  const buttons=(items)=>items.map(([value,label])=>`<button value="${value}">${label}</button>`).join("");
  const pending=last?.action==="reopen"&&last.created>Date.now()/1000-1800;
  const choices=admin.owner?(pending?[]:locked?[["reopen",t("申请反关账","Request reopening")]]:period<new Date().toISOString().slice(0,7)?[["close",t("锁定月报","Close month")]]:[]):
    review&&pending?[["approve",t("同意反关账","Reopen")],["reject",t("驳回","Reject")]]:[];
  const {items,kind,state,page,more}=list;
  const options=(keys,value)=>keys.map(k=>`<option value="${k}" ${value===k?"selected":""}>${k||t("全部","All")}</option>`).join("");
  const query=`?lang=${en?"en":"zh"}&amp;kind=${kind}&amp;state=${state}&amp;month=${period}`;
  const select=items.filter(r=>r.state==="submit");
  return `<section><h2>${t("月度关账","Month close")} · ${period} · ${locked?t("已锁定","Locked"):t("未锁定","Open")}</h2>
  ${choices.length?form("month",tag("period",period)+tag("version",(last?.version||0)+1),buttons(choices)):""}
  ${history.map(r=>`<p>v${r.version} · A${r.actor} · ${r.action} · ${new Date(r.created*1000).toISOString()} · ${esc(r.reason)}
  ${r.action==="close"?`<a href="?snapshot=${r.id}">CSV</a>`:""}</p>`).join("")}</section>
  <section id="tickets"><h2>${t("异常资金工单","Exception tickets")}</h2>
  <form data-report method="get">${tag("lang",en?"en":"zh")}${tag("month",period)}
  <label>${t("类型","Kind")}<select name="kind">${options(["","deposit","missing","withdrawal","refund","timeout","signal","close","notification"],kind)}</select></label>
  <label>${t("进度","State")}<select name="state">${options(["","new","investigate","submit","reject"],state)}</select></label>
  <button>${t("筛选","Filter")}</button></form><a href="${query}&amp;export=tickets">${t("脱敏导出","Redacted CSV")}</a>
  ${items.map(r=>`<p>${esc(r.ref)} · ${esc(r.detail)} · ${esc(r.state)} · v${r.version}</p>`).join("")}
  ${page>1?`<a href="${query}&amp;tickets=${page-1}#tickets">←</a>`:""} ${page} ${more?`<a href="${query}&amp;tickets=${page+1}#tickets">→</a>`:""}
  ${review&&select.length?form("batchReview",select.map(r=>`<label><input type="checkbox" name="selected" value="${esc(JSON.stringify({ref:r.ref,version:r.version}))}">${esc(r.ref)} v${r.version}</label>`).join(""),
    buttons([["approve",t("批量结案","Approve selected")],["reject",t("批量退回","Return selected")]])):""}</section>`;
}

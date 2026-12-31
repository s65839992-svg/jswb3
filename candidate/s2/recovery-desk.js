import {reportCatalog} from "./report-catalog.js";
import {digest} from "../../apps/worker/auth/crypto.js";
import {requireCondition as ensure} from "../../apps/worker/auth/http.js";

const audit=`SELECT a.id,a.kind,a.target,a.amount,a.maker,a.created,p.event,p.digest,s.reviewer,s.verdict,s.created decided
 FROM s2_adjustments a LEFT JOIN s2_proofs p ON p.adjustment=a.id LEFT JOIN s2_signoffs s ON s.adjustment=a.id`;
export async function exportRecovery(db){
  const {results}=await db.prepare(audit+" ORDER BY a.id").all();
  const columns=["id","kind","target","amount","maker","created","event","digest","reviewer","verdict","decided"];
  const clean=x=>String(x??"").replace(/^[=+@-]/,"'$&").replaceAll('"','""');
  return new Response("\uFEFF"+columns.join(",")+"\r\n"+results.map(r=>columns.map(k=>'"'+clean(r[k])+'"').join(",")).join("\r\n"),
    {headers:{"Content-Type":"text/csv;charset=utf-8","Cache-Control":"no-store","Content-Disposition":'attachment; filename="recovery.csv"'}});
}
export async function recoveryData(db,url){
  const page=Number(url.searchParams.get("recovery")??1);
  ensure(Number.isSafeInteger(page)&&page>0&&page<100000,400,"page");
  const rows=await db.batch([
    db.prepare(audit.replace("SELECT a.id","SELECT a.reference,a.reason,p.payload,a.id")+" WHERE s.adjustment IS NULL ORDER BY a.id LIMIT 21 OFFSET ?").bind((page-1)*20),
    db.prepare("SELECT f.id,f.height,f.created,f.expected,f.observed,q.note,q.id pending,i.case_ref,x.deposits,x.withdrawals,x.pending flights,x.observations FROM s2_forks f LEFT JOIN s2_fork_pending q ON q.incident=f.id LEFT JOIN s2_investigations i ON i.request=q.id JOIN s2_fork_impact x ON x.id=f.id WHERE f.cleared IS NULL"),
    db.prepare("SELECT f.proposal,l.remaining FROM s2_loss_ledger l JOIN s2_recovery_files f ON f.reference=l.reference WHERE l.remaining>0 ORDER BY f.proposal LIMIT 21 OFFSET ?").bind((page-1)*20),
    db.prepare(`SELECT i.id,e.final_micros amount,e.block_height height FROM chain_events e JOIN s2_event_ids i
      ON i.network=e.network AND i.tx=e.tx AND i.idx=e.event_index WHERE e.network='BEP20' AND e.status='unassigned'
      AND e.final_micros>0 AND NOT EXISTS(SELECT 1 FROM s2_proofs p JOIN s2_signoffs s ON s.adjustment=p.adjustment
        WHERE p.event=i.id AND s.verdict='approve') ORDER BY i.id DESC LIMIT 21 OFFSET ?`).bind((page-1)*20),
    db.prepare("SELECT q.*,a.assignee FROM s2_duty_queue q LEFT JOIN s2_assignment a ON a.alert=q.id ORDER BY escalated DESC,id LIMIT 21 OFFSET ?").bind((page-1)*20),
    db.prepare("SELECT coalesce(max(version),0) version FROM s2_terms"),
    db.prepare("SELECT id,kind,outcome FROM s2_delivery_state WHERE state='review' ORDER BY id LIMIT 21 OFFSET ?").bind((page-1)*20),
    ...["s2_exception_queue ORDER BY overdue DESC,missing DESC,kind,incident,target",
      "s2_case_queue ORDER BY opened,id",
      "s2_consent_state WHERE state='pending' ORDER BY revision",
      "s2_access_state ORDER BY id",
      "(SELECT id,report,created,checksum FROM s2_archives) ORDER BY id DESC",
      "(SELECT p.id,p.reference,p.remedy,p.note,p.difference,p.incident FROM s2_live_plans p WHERE p.created>unixepoch()-1800 AND NOT EXISTS(SELECT 1 FROM s2_evidence_votes v WHERE v.kind='impact' AND v.target=p.id)) ORDER BY id",
      "(SELECT id,day,batch,checksum,note,reviewer FROM s2_proof_status WHERE state='pending') ORDER BY id"].map(query=>
        db.prepare("SELECT * FROM "+query+" LIMIT 21 OFFSET ?").bind((page-1)*20))
  ]);
  return {page,rows:rows.map(r=>r.results)};
}
export async function proofAction({body,admin,db,write,owner}){
  ensure(admin.owner,403,"role");
  const p=body.proof;
  ensure(Number.isSafeInteger(body.id)&&p&&Object.keys(p).sort().join(",")==="amount,event,kind,reference,target"
    &&typeof p.reference==="string"&&/^REF-[A-Z0-9-]{4,48}$/.test(p.reference)
    &&Number.isSafeInteger(p.target)&&Number.isSafeInteger(p.amount)&&
    (p.kind==="recover"?Number.isSafeInteger(p.event)&&p.event>0:p.kind==="writeoff"&&p.event===null),400,"proof");
  const payload=JSON.stringify({reference:p.reference,kind:p.kind,target:p.target,amount:p.amount,event:p.event});
  const hash=await digest(payload);
  return write(`INSERT INTO s2_proofs(adjustment,event,payload,digest,actor)
    SELECT ?3,?4,?5,?6,?2 WHERE ${owner} RETURNING adjustment,digest`,body.id,p.event,payload,hash);
}
export async function verifyProof(db,id){
  const row=await db.prepare("SELECT p.payload,p.digest FROM s2_proofs p JOIN s2_proof_check c USING(adjustment) WHERE adjustment=?").bind(id).first();
  ensure(row&&await digest(row.payload)===row.digest,409,"invalid_proof");
}
export function recoveryDesk(data,admin,t,form,tag,esc,decision,en){
  const {page,rows:[items,forks,losses,events,duty,terms,mail,exceptions=[],findings=[],pending=[],access=[],archives=[],plans=[],proofs=[]]}=data;
  const reports=Object.fromEntries(reportCatalog.map(([key,zh,en])=>[key,t(zh,en)]));
  const sign=(kind,id)=>admin.owner?"":form("evidenceReview",tag("kind",kind)+tag("id",id),
    `<button value="approve">${t("复核通过","Approve")}</button><button value="reject">${t("退回","Reject")}</button>`);
  const adjust=(kind,id,amount)=>form("adjust",tag("target",id)+tag("kind",kind)+
    (kind==="recover"?`<label>${t("追回金额（微单位）","Recovered micros")}<input name="amount" type="number" min="1" max="${amount}" required></label>`:tag("amount",amount))+
    `<label>${t("凭证编号","Reference")}<input name="reference" placeholder="REF-1234" pattern="REF-[A-Z0-9-]{4,48}" required></label>`,
    "<button>"+({recover:t("登记追回","Record recovery"),writeoff:t("申请核销剩余损失","Write off remainder"),redeliver:t("申请补投","Request retry")})[kind]+"</button>");
  const link=n=>`<a href="?lang=${en?"en":"zh"}&amp;recovery=${n}#recovery">${n}</a>`;
  return `<section id="recovery"><h2>${t("追偿与退信复核","Recovery and mail review")}</h2>
    <a href="?export=recovery">${t("导出脱敏调整记录","Export redacted adjustments")} CSV</a>
    <nav>${Object.entries(reports).map(([name,label])=>
      `<a href="?export=${name}&amp;page=1">${label} JSON</a>`).join(" ")}</nav>
    <details><summary>${t("分叉方案与日结签核","Fork plans and daily signoff")}</summary>
    <p>${t("签核只记录意见，不会解冻或改账。","Review records a decision only. Funds remain unchanged.")}</p>
    ${admin.owner?form("impactPlan",`<label>${t("已复核调查编号","Reviewed finding ID")}<input name="id" type="number" min="1" required></label>
      <input name="reference" placeholder="PLAN-2201" pattern="PLAN-[A-Z0-9-]{4,48}" required>
      <select name="remedy"><option value="recover">${t("短款追偿","Recover shortfall")}</option><option value="trace">${t("溢款查源","Trace excess")}</option>
      <option value="verify">${t("相符复核","Verify match")}</option></select>`)+
      form("bindDaily",`<label>${t("已关闭日结编号","Closed day ID")}<input name="id" type="number" min="1" required></label>
      <label>${t("来源批次","Source batch")}<input name="version" type="number" min="1" required></label>`+
      ["chain","book","business"].map(k=>`<label>${k} JSON<textarea name="${k}" required></textarea></label>`).join("")):""}
    ${plans.slice(0,20).map(p=>`<article>#${p.incident} · ${esc(p.reference)} · ${esc(p.remedy)} · ${p.difference} μ · ${esc(p.note)}${sign("impact",p.id)}</article>`).join("")}
    ${proofs.slice(0,20).map(p=>`<article>${esc(p.day)} · #${p.batch} · ${esc(p.checksum)} · ${esc(p.note)}${p.reviewer===admin.id?sign("daily",p.id):t("指定复核人","Assigned reviewer")+" #"+p.reviewer}</article>`).join("")}</details>
    <details><summary>${t("模拟流水与审计归档","Fixture statements and archives")}</summary>
    ${admin.owner?form("importStatement",`<label>${t("仅限模拟流水","Fixtures only")} JSON<input type="file" name="statement" accept=".json" required></label>`)+
      form("sealReport",`<select name="report">${Object.entries(reports).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select>`,
      "<button>"+t("建立归档","Seal report")+"</button>"):""}
    ${archives.slice(0,20).map(a=>`<p><a href="?export=${esc(a.report)}&amp;archive=${a.id}">#${a.id} ${esc(a.report)}</a> · ${esc(a.checksum)}</p>`).join("")}</details>
    <details><summary>${t("资金资格管理","Funds eligibility")}</summary>
    ${!admin.owner&&access.slice(0,20).some(c=>c.state==="pending")?form("accessBatch",
      access.slice(0,20).filter(c=>c.state==="pending").map(c=>`<label><input type="checkbox" name="selected" value="${esc(JSON.stringify({id:c.id,revision:c.revision}))}">#${c.id} v${c.version}</label>`).join(""),
      `<button value="restore">${t("批量恢复","Restore selected")}</button><button value="reject">${t("批量退回","Reject selected")}</button>`):""}
    ${access.slice(0,20).map(c=>`<article>#${c.id} · ${esc(c.state)} · v${c.version} · ${c.expires?new Date(c.expires*1000).toISOString():"—"}
      ${(c.state==="frozen"?[]:admin.owner?[["active","pending"].includes(c.state)?"pause":"request"]:c.state==="pending"?["restore","reject"]:[]).map(step=>
        form("access",tag("id",c.id)+tag("eventRevision",c.revision)+tag("step",step),"<button>"+t({pause:"暂停",request:"申请恢复",restore:"恢复 30 天",reject:"退回"}[step],step)+"</button>")).join("")}</article>`).join("")}</details>
    ${pending.slice(0,20).map(c=>`<article>${t("资格复核","Eligibility review")} #${c.id} v${c.version}${decision("consentReview",c.revision)}</article>`).join("")}
    ${exceptions.slice(0,20).map(q=>`<article>${esc(q.kind)} #${q.target} · ${q.micros} μ · ${esc(q.state)}
      ${q.missing?t("缺少交易哈希","Missing hash"):esc(q.tx)} ${q.overdue?t("已超时","Overdue"):""}
      ${admin.owner?form("finding",tag("snapshot",q.snapshot)+`<label>${t("独立核对金额（微单位）","Observed micros")}<input type="number" min="0" name="observed" required></label>
      <input name="reference" placeholder="CASE-1234" pattern="CASE-[A-Z0-9-]{4,48}" required>`):""}</article>`).join("")}
    ${findings.slice(0,20).map(f=>`<article>${esc(f.reference)} · ${esc(f.snapshot)} · ${esc(f.note)}
      ${t("核对差额","Difference")} ${f.difference} μ ${f.verdict==="reject"?t("已退回，请以新编号重提","Rejected. Resubmit with new reference.")+" "+esc(f.review_note):
        admin.owner?form("handover",tag("id",f.id)+tag("eventRevision",f.revision)+`<label>${t("移交复核人","Assign reviewer")} #${f.assignee??"—"}<input type="number" min="1" name="assignee" required></label>`):decision("findingReview",f.id)}</article>`).join("")}
    ${admin.owner?`<details><summary>${t("模拟资金协议版本","Simulation terms")} v${terms[0].version}</summary>
      <p>${t("更新后双方须重新确认才能新增交易。","Both parties must accept again before new trades.")}</p>
      ${form("termsVersion",tag("version",terms[0].version+1)+'<label>中文<textarea name="zh" maxlength="3950" required></textarea></label><label>English<textarea name="en" maxlength="3950" required></textarea></label>')}</details>`:""}
    ${forks.map(f=>`<article>${t("区块冲突，暂停处理","Block conflict, processing paused")} #${f.id} · ${f.height}
      <p>${t("原区块","Original")} · ${esc(f.expected.slice(0,10))}…${esc(f.expected.slice(-8))}<br>
      ${t("异常区块","Observed")} · ${esc(f.observed.slice(0,10))}…${esc(f.observed.slice(-8))}</p>
      <p>${t("入账 / 观察 / 提现 / 在途","Deposits / Observed / Withdrawals / Pending")} · ${f.deposits} / ${f.observations} / ${f.withdrawals} / ${f.flights}</p>
      <p>${esc(f.note)} · ${esc(f.case_ref)}</p>
      ${f.pending&&admin.owner&&!f.case_ref?form("investigate",tag("id",f.pending)+'<label>'+t("永久分叉调查编号","Permanent fork review ID")+'<input name="reference" placeholder="FORK-1234" required></label>',"<button>"+t("申请无资金影响的检查点变更","Request zero-impact checkpoint change")+"</button>"):""}
      ${f.pending?(f.case_ref&&!admin.owner?form("forkReview",tag("id",f.pending)+tag("reference",f.case_ref),
        '<button value="approve">'+t("批准零影响变更","Approve zero-impact change")+'</button><button value="reject">'+t("退回","Reject")+'</button>'):decision("forkReview",f.pending)):admin.owner?form("forkRequest",tag("id",f.id),"<button>"+t("申请重新核验原区块","Request original block check")+"</button>"):""}</article>`).join("")}
    ${duty.slice(0,20).map(d=>`<article>${t("值班告警","Duty alert")} #${d.id} · ${esc(d.code)} · ${d.escalated?t("已升级","Escalated"):""}
      ${d.assignee?t("已分派","Assigned")+" #"+d.assignee:admin.owner&&!d.acknowledged&&!d.recovered?
        form("assignDuty",tag("id",d.id)+`<label>${t("分派管理员编号","Assign admin ID")}<input name="assignee" type="number" min="1" required></label>`):""}
      ${!d.acknowledged||d.recovered?form("duty",tag("id",d.id)+tag("step",d.acknowledged?"resolve":"ack"),"<button>"+(d.acknowledged?t("复核恢复回执","Verify recovery receipt"):t("接单","Acknowledge"))+"</button>"):t("等待恢复回执","Awaiting recovery receipt")}</article>`).join("")}
    ${losses.slice(0,20).map(l=>`<article>${t("待追偿","Outstanding")} #${l.proposal} · ${l.remaining} µUSDT
      ${admin.owner?adjust("recover",l.proposal,l.remaining)+adjust("writeoff",l.proposal,l.remaining):""}</article>`).join("")}
    ${mail.slice(0,20).map(m=>`<article>${t("退信或重试耗尽","Delivery review")} #${m.id} · ${esc(m.kind)} · ${esc(m.outcome)}
      ${admin.owner?adjust("redeliver",m.id,0):""}</article>`).join("")}
    ${events.length?`<details><summary>${t("未认领事件，须另核归属","Unassigned events, verify ownership separately")}</summary>
      ${events.slice(0,20).map(e=>`<p>#${e.id} · ${e.amount} µUSDT · ${t("区块","Block")} ${e.height}</p>`).join("")}</details>`:""}
    ${items.slice(0,20).map(a=>`<article>#${a.id} · ${esc(a.kind)} · ${t("关联编号","Target")} ${a.target} · ${a.amount} µUSDT
      <p>${esc(a.reference)} · A${a.maker} · ${esc(a.reason)}</p>
      ${a.payload?"<pre>"+esc(a.payload)+"</pre>":""}
      ${a.digest?`<p>SHA-256 · ${esc(a.digest)} · ${t("事件","Event")} ${a.event??"—"}</p>`:""}
      ${a.kind!=="redeliver"&&!a.digest&&admin.owner?form("proof",tag("id",a.id)+
        `<label>${t("脱敏凭证附件","Redacted attachment")} JSON<pre>${esc(JSON.stringify({reference:a.reference,kind:a.kind,target:a.target,amount:a.amount,event:a.kind==="recover"?t("填事件编号（数字）","Numeric event ID"):null}))}</pre><input type="file" name="proof" accept=".json" required></label>`):decision("adjustReview",a.id)}</article>`).join("")}
    <nav>${page>1?link(page-1):""} ${page} ${[items,losses,mail,events,duty,exceptions,findings,pending,access,archives,plans,proofs].some(r=>r.length>20)?link(page+1):""}</nav></section>`;
}

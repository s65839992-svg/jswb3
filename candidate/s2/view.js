import {recoveryDesk} from "./recovery-desk.js";
import {sharedStyle} from "./presentation.js";
import {desk} from "./desk.js";
import {summary} from "./overview.js";
import {renderReport} from "./report.js";
const esc=value=>String(value??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
function controls(){
  const en=document.documentElement.lang==="en";
  document.addEventListener("submit",async event=>{
    if(event.target.hasAttribute("data-report"))return;
    event.preventDefault();
    const form=event.target, data=Object.fromEntries(new FormData(form));
    const button=event.submitter;
    button.disabled=true;
    try{
      const body={...data,expectedAdmin:document.body.dataset.actor};
      for(const field of ["version","revision","id","epoch","target","amount","observed","assignee"])if(field in body)body[field]=Number(body[field]);
      if(body.action==="importStatement"){
        if(!data.statement||data.statement.size>50000)throw Error();
        const {batch,source,entries,checksum}=JSON.parse(await data.statement.text());
        delete body.statement;
        Object.assign(body,{batch,source,entries,checksum});
      }else if(body.action==="proof"){
        if(!data.proof||data.proof.size>2048)throw Error();
        body.proof=JSON.parse(await data.proof.text());
      }else if(["evidenceReview","adjustReview","forkReview","consentReview","findingReview"].includes(body.action))body.verdict=button.value;
      else if(body.action==="month")body.decision=button.value;
      else if(body.action==="batchReview"||body.action==="accessBatch"){
        body.items=new FormData(form).getAll("selected").map(x=>JSON.parse(x));
        if(body.action==="accessBatch")body.step=button.value;
        else body.verdict=button.value;
      }
      else if(body.action==="track")body.status=button.value;
      else if(body.action==="arbitrate")body.decision=button.value;
      else if(body.action==="compare"){
        const {low,high,expected,token,destination}=JSON.parse(data.range);
        Object.assign(body,{low,high,expected,token,destination});
      }else if(["close","bindDaily"].includes(body.action)){
        body.chain=JSON.parse(data.chain);body.book=JSON.parse(data.book);body.business=JSON.parse(data.business);
      }else if(body.action==="rotate"){
        body.members=[1,2,3].map(i=>({id:Number(data["keeper"+i]),device:data["device"+i]}));
      }else if(body.action==="configure"){
        body.members=data.members.trim()?data.members.trim().split(/[\s,]+/):[];
        body.trc=false;body.approved=data.approved==="on";
      }else if(body.action==="suspendReview"||body.action==="review"||body.action==="decide")body.verdict=button.value;
      else if(body.action==="stop"||body.action==="resume"){
        body.operations=[data.operation];
        body.reconciled=body.approved=data.reconciled==="on";
      }
      if(["access","handover"].includes(body.action))body.revision=Number(data.eventRevision);
      const response=await fetch(location.pathname,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      if(!response.ok){
        const messages={
          400:["请检查字段和 JSON 格式。","Check the fields and JSON format."],
          401:["会话已失效，请重新登录。","Session expired. Sign in again."],
          403:["当前账号无权执行此操作。","This account cannot perform this action."],
          409:["记录已变化或复核条件未满足，请刷新后核对。","Refresh and check the current record and review requirements."],
          413:["数据过大，请缩小范围。","The data is too large. Reduce the scope."],
          503:["服务暂不可用，请先核对记录再重试。","Service unavailable. Check the record before retrying."]
        };
        if(!messages[response.status])throw Error();
        form.querySelector("output").textContent=messages[response.status][en?1:0];
        button.disabled=false;
        return;
      }
      location.reload();
    }catch{
      form.querySelector("output").textContent=en?"Not saved. Check inputs, approvals and pending items.":"未保存，请核对输入、审批和待处理项。";
      button.disabled=false;
    }
  });
}
export function dashboard(admin,p,[cases,flight,legacy,requests,history,hold],en,extra={}){
  const {overview,suspensions=[],report,arbitrate,disputes=[],tracking=[],notes=[],access=[],high=[],queue=[],pages={},audit=[],alerts=[],signals=[],tasks=[],keepers=[],active=[],rosters=[],epoch=0}=extra;
  const t=(zh,english)=>en?english:zh;
  const review=!admin.owner && admin.permissions.includes("launch.review");
  const form=(action,fields,submit)=>`<form><input type="hidden" name="action" value="${action}">
    <input type="hidden" name="revision" value="${p.revision}">${fields}
    <label>${t("依据或工单号","Evidence or ticket")}<input name="reason" maxlength="200" required></label>
    ${submit||'<button>'+t("提交","Submit")+'</button>'}<output role="alert"></output></form>`;
  const decision=(action,id)=>review?form(action,`<input type="hidden" name="id" value="${id}">`,
    `<button value="approve">${t("复核通过","Approve")}</button><button value="reject">${t("退回","Reject")}</button>`):"";
  const groups=new Map([[cases,"cases"],[flight,"flight"],[legacy,"legacy"],[history,"history"],[requests,"requests"],[alerts,"alerts"],[tasks,"tasks"],[audit,"audit"],[rosters,"rosters"],[disputes,"disputes"],[queue,"queue"],[tracking,"tracking"],[notes,"notes"],[access,"access"],[high,"high"],[suspensions,"suspensions"]]);
  function pager(key){
    const current=pages[key];
    if(!current||(!current.more&&current.page===1))return "";
    const link=(n,title)=>`<a href="?lang=${en?"en":"zh"}&amp;${key}=${n}#${key}">${title}</a>`;
    return `<nav>${current.page>1?link(current.page-1,t("上一页","Previous")):""} · ${current.page} · ${current.more?link(current.page+1,t("下一页","Next")):""}</nav>`;
  }
  const section=(title,rows,render)=>!report&&["cases","legacy","requests","history","audit","rosters","tracking","notes"].includes(groups.get(rows))?"":`<section id="${groups.get(rows)}"><h2>${title} · ${rows.length}</h2>${rows.map(r=>"<article>"+render(r)+"</article>").join("")||t("暂无记录","No records")}${pager(groups.get(rows))}</section>`;
  const ops=["TRC20","order","withdraw","payout","BEP20","credit","settle","quote","match","publish","register"];
  const labels={closed:t("已结案","Closed"),pending:t("待复核","Pending"),blocked:t("差异待修正","Blocked"),returned:t("已退回","Returned")};
  const tag=(name,value)=>`<input type="hidden" name="${name}" value="${esc(value)}">`;
  const base=tag("epoch",epoch);
  const html=`<!doctype html><html lang="${en?"en":"zh-CN"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>S2 · ${t("资金复核","Funds review")}</title><style>
  *{box-sizing:border-box}body{font:15px/1.6 system-ui;margin:auto;max-width:1040px;padding:20px;color:#193041;background:#f0f4f7}
  header,section{padding:20px;border-radius:14px;background:white;margin-bottom:16px;overflow-wrap:anywhere}
  header{background:#10334a;color:white}a{color:inherit}header a{float:right}nav{padding-top:12px}nav a{color:#086660}h1,h2{margin:0 0 10px}h2{font-size:18px}
  label,output{display:block;margin:8px 0}input:not([type=checkbox]),select,textarea{width:100%;padding:9px;border:1px solid #a2b6c2;border-radius:6px}
  textarea{min-height:80px}button{background:#086660;color:white;border:0;border-radius:6px;padding:10px 18px;margin:4px}
  button[value=reject],output{color:#922d22;background:#fff0e7}article,form{padding:12px 0;border-top:1px solid #dae3eb}
  ${sharedStyle}</style><body data-actor="${admin.uid}"><header><a href="?lang=${en?"zh":"en"}">${en?"中文":"English"}</a>
  <h1>${t("资金复核","Funds review")}</h1>${t("仅限隔离演练 · 无真实出款","Isolated rehearsal · No real payouts")} · ${admin.uid}
  <p>${esc(p.stage)} · #${p.revision} · ${t("对账","Reconciliation")} ${hold.length?t("待处理","Hold"):t("已复核","Reviewed")} · ${t("暂停项","Paused")} ${esc(p.stopped)}</p></header>
  ${overview?`<nav class="shortcuts" aria-label="${t("资金导航","Funds navigation")}">
  <a href="#inspection">${t("自动巡检","Checks")}</a><a href="#tickets">${t("异常工单","Tickets")}</a>
  <a href="#report">${t("财务报表","Reports")}</a><a href="#cases">${t("每日对账","Daily close")}</a>
  <a href="#recovery">${t("复核与归档","Review and archives")}</a><a href="#tasks">${t("出款确认","Attestations")}</a><a href="#audit">${t("操作审计","Audit trail")}</a></nav>`:""}
  ${overview?`<form data-report method="get">${tag("lang",en?"en":"zh")}<label>${t("关联查询 · 用户 U、订单 O、提现 W、争议 D","Lookup · User U, order O, withdrawal W, dispute D")}
    <input name="find" placeholder="U1 / O12 / W5 / D3 / refund/2" maxlength="36" required></label><button>${t("查询","Search")}</button></form>`:""}
  ${overview?summary(overview,en):""}
  ${overview?`<section id="inspection"><h2>${t("自动巡检","Automated checks")}</h2>${extra.inspections?.map((r,i)=>{
    const stale=Date.now()/1000-r.created>180;
    const alert=r.balances+r.missing+r.signals+r.overdue+r.conflicts+r.backlog+r.tickets||r.keepers!==3;
    return `<article><b>${new Date(r.created*1000).toISOString()} · ${!i&&stale?t("采样过期","Stale"):alert?t("需核查","Review"):t("未发现异常","Clear")}</b>
    <p>${t("账差","Mismatches")} ${r.balances} · ${t("漏单","Missing")} ${r.missing} · ${t("链与账本告警","Chain/ledger signals")} ${r.signals} · ${t("超时或核查中","Overdue or checking")} ${r.overdue}
    · ${t("岗位冲突","Role conflicts")} ${r.conflicts} · ${t("保管人","Keepers")} ${r.keepers}/3 · ${t("通知积压","Backlog")} ${r.backlog} · ${t("工单","Tickets")} ${r.tickets}</p>
    ${!i&&alert?t("先核对账本和链上凭证，检查权限与通知队列，勿重复出款。","Check ledger, receipts, permissions and queue. Do not pay twice."):""}</article>`;
  }).join("")||t("尚未采样","No sample yet")}</section>`:""}
  ${extra.recovery?recoveryDesk(extra.recovery,admin,t,form,tag,esc,decision,en):""}
  ${extra.deskData?desk(extra.deskData,admin,t,form,tag,esc,en):""}
  ${admin.owner?form("suspend",`<label>${t("申请停用隔离管理员编号","Suspend isolated admin ID")}<input name="id" type="number" min="1" required></label>`):""}
  ${report?section(t("撤权复核","Access review"),suspensions,r=>esc(["A"+r.target,"role "+r.role,"A"+r.maker,r.reason].join(" · "))+(r.target===admin.id?"":decision("suspendReview",r.id))):""}
  ${report&&pages.cases?`<a href="?carry=${report.day.slice(0,7)}">${t("下载月末结转与未达明细","Export carry and outstanding items")} · ${report.day.slice(0,7)} · µUSDT</a>`:""}
  ${admin.owner?form("emergency","","<button>"+t("紧急暂停交易与资金","Pause trading and funds")+"</button>"):""}
  ${section(t("风险与差异跟踪","Risk tracking"),tracking,r=>{
    const fields=tag("ref",esc(r.ref))+tag("version",(r.version||0)+1);
    const buttons=r.status==="submit"?(review?["reject",...(r.detail==="clear"?["approve"]:[])]:[]):admin.owner?["investigate",...(r.detail==="clear"?["submit"]:[])]:[];
    const labels={investigate:"记录排查",submit:"提交结案",approve:"批准",reject:"退回"};
    return esc([r.ref,r.detail,r.status,r.note].join(" · "))+(buttons.length?form("track",fields,buttons.map(k=>`<button value="${k}">${en?k:labels[k]}</button>`).join("")):"");
  })}
  ${section(t("差异处理记录","Resolution log"),notes,r=>esc([r.ref,r.version,"A"+r.actor,r.status,r.note,new Date(r.created*1000).toISOString()].join(" · ")))}
  ${report&&pages.cases?`<a href="?ledger=1&amp;lang=${en?"en":"zh"}">${t("资金总账与账户明细","Customer ledger")}</a>`:""}
  ${report?section(t("高风险提现加审","Additional withdrawal review"),high,r=>
    esc(["#"+r.id,"U"+r.applicant,r.amount+" µUSDT",r.rapid?t("频繁","Rapid"):"",r.changed?t("地址变化","Changed address"):"",r.large?t("大额","Large"):""].filter(Boolean).join(" · "))+
    (r.cleared?t(" · 已加审"," · Reviewed"):admin.owner?form("clearRisk",tag("id",r.id)+tag("version",r.generation),"<button>"+t("确认风险核查","Confirm review")+"</button>"):"")):""}
  ${arbitrate?section(t("证据访问记录","Evidence access"),access,r=>esc(["#"+r.case_id,r.slot+1,"A"+r.actor,r.outcome,new Date(r.created*1000).toISOString()].join(" · "))):""}
  ${report?renderReport(report,en,!pages.cases):""}
  ${arbitrate?section(t("售后与仲裁","Disputes"),disputes,r=>{
    const choices=r.phase==="warranty"?["handled"]:r.phase==="review"?["refund","redeliver","reject"]:["refund","reject"];
    const names={refund:t("退回买方余额","Refund buyer balance"),redeliver:t("要求重新交付","Redeliver"),reject:t("驳回","Reject"),handled:t("售后已处理","Resolve complaint")};
    return `<b>#${r.id} · ${t("订单","Order")} ${r.order_id} · ${esc(r.phase)} · ${esc(r.kind)} · ${t("轮次","Cycle")} ${r.cycle+1}</b>
    <p>${t("申请依据","Claim")} · ${esc(r.reason)}</p><p>${t("交付说明","Delivery")} · ${esc(r.proof)}</p>
    <p>${t("实付","Paid")} · ${r.payable_amount} µUSDT</p>
    ${JSON.parse(r.slots||"[]").map(slot=>`<a href="?caseId=${r.id}&amp;slot=${slot}">${t("核验附件","Verify attachment")} #${slot+1}</a>`).join(" ")}
    ${r.decision?esc(names[r.decision]+" · "+r.note):form("arbitrate",tag("id",r.id),choices.map(k=>'<button value="'+k+'">'+names[k]+'</button>').join(""))}`;
  }):""}
  ${section(t("通知队列","Notification queue"),queue,r=>esc("#"+r.alert+" · "+r.code+" · "+(r.active?"DOWN":"UP")+" · "+
    (r.accepted?t("已确认","Acknowledged"):r.failed?t("重试已耗尽","Exhausted"):t("待确认","Pending"))+" · "+r.attempts)+
    (r.failed&&admin.owner?form("retry",tag("id",r.alert),'<button>'+t("重新入队","Requeue")+'</button>'):""))}
  <section><h2>${t("资金告警","Funds alerts")}</h2>
  ${signals.map(r=>esc(r.code)).join(" · ")||t("当前未发现异常","No current signals")}
  ${admin.owner?form("compare",'<label>'+t("独立模拟日志区间 JSON","Independent synthetic log range JSON")+'<textarea name="range" required></textarea></label>','<button>'+t("比对已扫区间","Compare scanned range")+'</button>'):""}
  ${admin.owner?form("sample","",'<button>'+t("记录告警变化","Record transitions")+'</button>'):""}
  ${pages.cases&&(review||admin.owner)?'<a href="?export=csv">'+t("导出日结记录 CSV","Export daily closes CSV")+'</a>':""}</section>
  ${section(t("告警历史","Alert history"),alerts,r=>esc(new Date(r.created*1000).toISOString()+" · "+r.code+" · "+(r.active?"DOWN":"UP")))}
  <section><h2>${t("托管管理","Custody")} · v${epoch}</h2>
  <p>${t("隔离演练，仅记录两人确认，不签名或广播。","Rehearsal only. Attestations do not sign or broadcast.")}</p>
  ${active.map(m=>esc("A"+m.id+" · "+m.device)+(admin.owner?form("lostDevice",base+tag("id",m.id)+tag("device",m.device),"<button>"+t("登记设备遗失并撤权","Report lost device and revoke")+"</button>")+form("revoke",base+tag("id",m.id),'<button>'+t("撤权并冻结本组","Revoke and suspend group")+'</button>'):"")).join(" ")}
  ${admin.owner?form("rotate",base+[1,2,3].map(i=>`<label>${t("保管人编号","Keeper ID")} ${i}<input name="keeper${i}" type="number" min="1" required></label><label>${t("设备代号","Device alias")}<input name="device${i}" required maxlength="16"></label>`).join(""),'<button>'+t("提交三人名单","Propose three keepers")+'</button>'):""}</section>
  ${section(t("托管复核","Roster review"),rosters,r=>esc(r.members+" · "+r.reason)+(review?form("activate",base+tag("id",r.id),'<button>'+t("批准轮换","Approve rotation")+'</button>'):""))}
  ${section(t("出款确认","Payout attestations"),tasks,r=>esc(r.kind+" #"+r.id+" · "+r.micros+" µUSDT · "+r.votes+"/2 · "+r.tag)+(keepers.some(k=>k.id===admin.id)?form("attest",base+tag("kind",r.kind)+tag("id",r.id)+tag("tag",r.tag),'<button>'+t("确认模拟任务","Attest simulated task")+'</button>'):""))}
  ${section(t("每日对账与差异工单","Daily reconciliation"),cases,r=>{
    const s=JSON.parse(r.summary);
    return `<b>${esc(r.day)} · v${r.version} · ${labels[r.state]}</b> ${esc(r.note)}<p>${t("截止高度","Cutoff")} ${esc(s.height)} · ${t("链上 / 账本","Events / postings")} ${s.events} / ${s.postings}</p>
    <p>${t("证据摘要","Evidence digest")} · ${esc(s.evidence)}</p>
    <p>${esc(s.issues.join(", "))} · Δ ${esc(s.unbalanced)} µUSDT</p>
    ${t("流水差 / 账本差","Flow / ledger difference")} · ${s.differences.map(d=>esc(d.role+" "+d.flow+" / "+d.balance)).join(" · ")}
    ${r.state==="pending"?decision("review",r.id):""}`;
  })}
  ${admin.owner?"<section><h2>"+t("提交日结或修正","Submit or correct daily close")+"</h2>"+form("close",`
    <label>${t("版本","Version")}<input type="number" name="version" value="1" min="1" required></label>
    <label>${t("脱敏链上快照","Redacted chain JSON")}<textarea name="chain" required></textarea></label>
    <label>${t("脱敏账本","Redacted ledger JSON")}<textarea name="book" required></textarea></label>
    <label>${t("独立业务明细","Independent business JSON")}<textarea name="business" required></textarea></label>`)+"</section>":""}
  ${section(t("在途出款","In flight"),flight,r=>esc(r.kind+" #"+r.id+" · "+r.state))}
  ${section(t("资格变化后的存量订单","Orders after eligibility changes"),legacy,r=>esc("#"+r.id+" · "+r.state+" · "+r.handling))}
  ${section(t("待审变更","Pending changes"),requests,r=>esc([r.id,r.applicant,r.action,r.stage,JSON.parse(r.members).map(id=>"U"+String(id).padStart(5,"0")).join(", "),r.stopped,r.reason].join(" · "))+decision("decide",r.id))}
  ${admin.owner?`<section><h2>${t("资格与暂停管理","Eligibility and holds")}</h2>
  ${form("configure",`<select name="stage"><option>S2</option><option>S1</option></select>
  <label>${t("完整 UID 名单，回退 S1 请清空","Full UID list, clear for S1")}<textarea name="members">${JSON.parse(p.members).map(id=>"U"+String(id).padStart(5,"0")).join(", ")}</textarea></label>
  <label><input type="checkbox" name="approved" required>${t("已核对变更范围","Scope checked")}</label>`)}
  ${["stop","resume"].map(a=>form(a,`<b>${a==="stop"?t("立即暂停","Pause"):t("申请恢复","Request resume")}</b>
  <select name="operation">${ops.map(op=>"<option>"+op+"</option>").join("")}</select>
  ${a==="resume"?'<label><input type="checkbox" name="reconciled" required>'+t("已检查账差和积压","Reconciled and backlog checked")+"</label>":""}`)).join("")}</section>`:""}
  ${section(t("复核历史","Review history"),history,r=>esc([r.day,r.version,r.actor,r.note,r.reviewer,r.verdict,r.review_note,JSON.parse(r.summary).issues.join(", "),JSON.parse(r.summary).evidence].join(" · ")))}
  ${section(t("操作审计","Audit trail"),audit,r=>esc([new Date(r.created*1000).toISOString(),r.event,"#"+r.id,r.actor?"A"+r.actor:"system",r.detail].join(" · ")))}
  <script>(${controls.toString()})()</script></body></html>`;
  return new Response(html,{headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'"}});
}

const safe=x=>String(x??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
export function progress(o,en,now,preview,recovery=false){
  const t=(zh,eng)=>en?eng:zh;
  const date=n=>n?new Date(n*1000).toISOString().slice(0,16).replace("T"," ")+" UTC":"—";
  const labels=en?["Order","Payment","Delivery","Review","Result"]:["下单","付款","交付","验收","结果"];
  const step=o.result?4:o.state==="paid"?(o.submitted?3:2):["pay","pending"].includes(o.state)?1:0;
  const history=JSON.parse(o.history||"[]");
  const reviewed=history.some(x=>x.cycle===o.cycle&&x.phase==="review");
  const overdue=!o.submitted&&o.due&&now>=o.due&&!history.some(x=>x.cycle===o.cycle&&x.phase==="overdue");
  const covered=["timeout","confirmed"].includes(o.result)&&o.warranty_seconds>0;
  const warranty=covered&&o.posted+o.warranty_seconds>now;
  const actions=[];
  if(o.state==="paid"&&!o.hold){
    if(!o.result){
      if(!recovery&&!o.buying&&!o.submitted)actions.push("deliver");
      if(!recovery&&o.buying&&o.review_until>now)actions.push("confirm");
      if(o.buying&&((o.review_until>now&&!reviewed)||overdue))actions.push("refund","complaint");
    }else if(o.buying&&warranty&&!history.some(x=>x.phase==="warranty"))actions.push("complaint");
  }
  const verbs={deliver:t("提交交付说明","Deliver"),confirm:t("确认验收","Confirm delivery"),
    refund:t("申请退款","Request refund"),complaint:t("发起投诉","Complain")};
  const result={refund:t("已退回买方余额","Refunded to buyer balance"),timeout:t("验收超时，已结算","Settled after timeout"),confirmed:t("买方已验收，已结算","Confirmed and settled")};
  const decisions={refund:t("退款","Refund"),redeliver:t("重新交付","Redelivery"),handled:t("处理完毕","Resolved"),reject:t("已驳回","Rejected")};
  const next=o.hold?t("仲裁中，暂不能重复申请","Dispute pending"):o.result?result[o.result]:
    o.state==="paid"?o.submitted?t("验收截止","Review by")+" · "+date(o.review_until):t("交付截止","Deliver by")+" · "+date(o.due):"";
  return `<ol class="steps">${labels.map((label,i)=>`<li class="${i<=step?"done":""}" ${i===step?'aria-current="step"':""}>${label}</li>`).join("")}</ol>
    <p>${safe(next)} ${warranty?t("售后截至","Warranty until")+" "+date(o.posted+o.warranty_seconds):covered?t("质保已到期","Warranty expired"):""}</p>
    ${o.review_until>now&&!o.hold&&!o.result?`<p data-until="${o.review_until}"></p>`:""}
    ${o.proof?`<details><summary>${t("查看交付说明","View delivery")} · ${o.cycle+1}</summary>${safe(o.proof)}</details>`:""}
    ${history.length?`<details open><summary>${t("售后进度","Case history")}</summary>${history.map(c=>`<p>${c.phase==="warranty"?t("质保投诉","Warranty complaint"):""} #${c.id} · ${t("第","Cycle ")}${c.cycle+1}${t("轮","")} · ${c.kind==="refund"?verbs.refund:verbs.complaint} · ${safe(decisions[c.decision]||t("待仲裁","Pending"))} · ${date(c.opened)} → ${date(c.decided)} · ${t("证据件数","Evidence files")} ${Number(c.files)||0}</p>`).join("")}</details>`:""}
    ${actions.length?`<details class="service"><summary>${t("交付、验收与售后","Delivery and support")}</summary>
      <form data-order="${o.id}" data-cycle="${o.cycle}"><label>${t("演练说明，请勿填写真实资料","Synthetic details only")}<textarea maxlength="1200"></textarea></label>
      ${!preview&&actions.includes("complaint")?`<label>${t("退款或投诉举证，仅模拟图片","Synthetic refund or complaint evidence")} · PNG/JPEG/WebP · ≤10 × 5 MiB<input type="file" multiple accept="image/png,image/jpeg,image/webp"></label>`:""}
      ${actions.map(a=>`<button value="${a}" ${preview?"disabled":""}>${verbs[a]}</button>`).join("")}
      <output aria-live="polite"></output></form></details>`:""}`;
}

export function bindActions(){
  const en=document.documentElement.lang==="en";
  document.querySelectorAll("form[data-order]").forEach(form=>form.addEventListener("submit",async e=>{
    e.preventDefault();
    const action=e.submitter.value,reason=form.querySelector("textarea").value.trim(),output=form.querySelector("output");
    if(action!=="confirm"&&!reason){output.textContent=en?"Enter details.":"请填写演练说明。";return;}
    if(!window.confirm((en?"Confirm simulated action: ":"确认模拟操作 · ")+e.submitter.textContent))return;
    const buttons=form.querySelectorAll("button");
    buttons.forEach(b=>b.disabled=true);
    try{
      const files=form.querySelector("input[type=file]")?.files||[];
      const count=files.length,batch=count?crypto.randomUUID():"";
      if(count>10||count&&action==="confirm"||Array.from(files).some(f=>!f.size||f.size>5242880))throw Error();
      for(let slot=0;slot<count;slot++){
        const query=new URLSearchParams({id:form.dataset.order,cycle:form.dataset.cycle,batch,slot});
        if(!(await fetch("/s2/evidence?"+query,{method:"POST",headers:{"X-User":document.body.dataset.user},body:files[slot]})).ok)throw Error();
      }
      const response=await fetch("/s2/aftercare",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({batch,count,action,reason,id:form.dataset.order,cycle:Number(form.dataset.cycle),expectedUser:document.body.dataset.user})});
      if(!response.ok)throw Error();
      location.reload();
    }catch{
      output.textContent=en?"Not confirmed. Refresh to check the order.":"操作未确认，请刷新核对订单。";
    }
  }));
  const clocks=document.querySelectorAll("[data-until]");
  function update(){
    for(const node of clocks){
      const seconds=Math.max(0,Number(node.dataset.until)-Math.floor(Date.now()/1000));
      node.textContent=seconds?(en?"Time left ":"剩余 ")+[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,"0")).join(":"):
        (en?"Review expired. Refresh the page.":"验收期已结束，请刷新状态。");
    }
  }
  if(clocks.length){update();setInterval(update,1000);}
}

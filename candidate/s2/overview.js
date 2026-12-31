import {requireCondition as check} from "../../apps/worker/auth/http.js";

export async function overview(db){
  const [head,trend,risks]=await db.batch([
    db.prepare(`SELECT cast(coalesce(sum(available),0) AS TEXT) free,cast(coalesce(sum(reserved),0) AS TEXT) held,
      coalesce(sum(mismatch),0) gaps,(SELECT count(*) FROM s2_high WHERE cleared=0) high,
      (SELECT count(*) FROM s2_pending_suspensions) revoke,(SELECT count(*) FROM launch_waiting) pending,
      (SELECT count(*) FROM s2_cases WHERE state<>'closed') cases FROM s2_balances`),
    db.prepare(`WITH RECURSIVE days(d) AS (SELECT date('now','-6 days') UNION ALL SELECT date(d,'+1 day') FROM days WHERE d<date('now')),
      activity AS (SELECT date(ts,'unixepoch') d,count(*) n FROM s2_entries WHERE ts>=unixepoch(date('now','-6 days')) GROUP BY 1)
      SELECT days.d,coalesce(n,0) n FROM days LEFT JOIN activity USING(d) ORDER BY days.d`),
    db.prepare("SELECT substr(ref,1,instr(ref,'/')-1) d,count(*) n FROM s2_risks GROUP BY 1 ORDER BY n DESC,d")
  ]);
  return {...head.results[0],trend:trend.results,risks:risks.results};
}
export function summary(data,en){
  const t=(zh,eng)=>en?eng:zh;
  const bars=list=>{
    const max=Math.max(1,...list.map(x=>x.n));
    return list.map(x=>`<div style="display:grid;grid-template-columns:8em 1fr auto;gap:8px;align-items:center"><span>${x.d}</span><meter style="width:100%" max="${max}" value="${x.n}"></meter><b>${x.n}</b></div>`).join("")||t("暂无风险","No risks");
  };
  return `<section><h2>${t("资金概览","Overview")} · µUSDT</h2>
    <p>${t("可用","Available")} <b>${data.free}</b> · ${t("冻结","Held")} <b>${data.held}</b> · ${t("账差账户","Mismatches")} ${data.gaps}</p>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:18px">
    <div><h3>${t("近七日流水笔数","Seven-day entries")} · UTC</h3>${bars(data.trend)}</div>
    <div><h3>${t("风险分布","Risk breakdown")}</h3>${bars(data.risks)}</div></div>
    <h3>${t("待办中心","Work queue")}</h3>
    ${[["cases",t("日结","Closes")],["high",t("加审","Risk")],["pending",t("策略","Policy"),"requests"],["revoke",t("撤权","Access"),"suspensions"]].map(([k,label,key])=>`<a href="#${key||k}">${label} · ${data[k]}</a>`).join("　")}</section>`;
}

// Closing positions are calculated from events strictly before the next UTC month.
export async function carry(db,month){
  check(/^\d{4}-(0[1-9]|1[0-2])$/.test(month),400,"month");
  const date=new Date(month+"-01T00:00:00Z"),start=date.getTime()/1000;
  date.setUTCMonth(date.getUTCMonth()+1);
  const end=date.getTime()/1000;
  const fields={opening:"CASE WHEN ts<?1 THEN delta ELSE 0 END",openingHeld:"CASE WHEN ts<?1 THEN held ELSE 0 END",
    movement:"CASE WHEN ts>=?1 THEN delta ELSE 0 END",heldChange:"CASE WHEN ts>=?1 THEN held ELSE 0 END",closing:"delta",closingHeld:"held"};
  const sums=Object.entries(fields).map(([key,expr])=>"cast(sum("+expr+") AS TEXT) "+key).join(",");
  const [balances,items]=await db.batch([
    db.prepare("SELECT account,"+sums+" FROM s2_entries WHERE ts<?2 GROUP BY account ORDER BY account LIMIT 5001").bind(start,end),
    db.prepare(`SELECT w.applicant account,w.id,w.created,w.amount,
      CASE WHEN w.created<?1 THEN 'prior_month' WHEN date(w.created,'unixepoch')<date(?2-1,'unixepoch') THEN 'prior_day' ELSE 'same_day' END age,
      CASE WHEN w.status IN ('released','paid') AND NOT EXISTS(
      SELECT 1 FROM withdrawal_events h WHERE h.withdrawal=w.id AND h.status=w.status) THEN 'missing'
      ELSE coalesce((SELECT status FROM withdrawal_events WHERE withdrawal=w.id AND occurred<?2 ORDER BY occurred DESC,id DESC LIMIT 1),'missing') END reason
      FROM withdrawals w WHERE w.created<?2 AND NOT EXISTS(SELECT 1 FROM withdrawal_events e WHERE e.withdrawal=w.id
      AND e.status IN ('released','paid') AND e.occurred<?2) ORDER BY w.applicant,w.id LIMIT 5001`).bind(start,end)
  ]);
  check(balances.results.length<=5000&&items.results.length<=5000,413,"split_export");
  const gaps=new Set(items.results.filter(r=>r.reason==='missing').map(r=>r.account));
  const outstanding=new Map();
  for(const r of items.results)outstanding.set(r.account,(outstanding.get(r.account)||0n)+BigInt(r.amount));
  const lines=["UTC,account,type,opening,openingHeld,movement,heldChange,closing,closingHeld,unsettled,difference,withdrawal,age,reason"];
  for(const r of balances.results){
    const pending=outstanding.get(r.account)||0n;
    const diff=BigInt(r.closingHeld)-pending;
    lines.push([month,r.account,"balance",...Object.keys(fields).map(k=>r[k]),pending,diff,"","",diff||gaps.has(r.account)?"event_gap":"matched"].join(","));
  }
  for(const r of items.results){
    const reason=["pending","approved","checking","processing","broadcast"].includes(r.reason)?r.reason:"event_gap";
    lines.push([month,r.account,"open","","","","","","",r.amount,"",r.id,r.age,reason].join(","));
  }
  return new Response("\uFEFF"+lines.join("\r\n")+"\r\n",{headers:{"Content-Type":"text/csv;charset=utf-8","Cache-Control":"no-store",
    "Content-Disposition":'attachment; filename="carry-microUSDT-'+month+'.csv"'}});
}

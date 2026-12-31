import {statementFallback} from "./continuity.js";
import {sharedStyle,money as amount} from "./presentation.js";
import {sessionId,uid,requireCondition as check} from "../../apps/worker/auth/http.js";

const safe=x=>String(x??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const date=x=>new Date(x*1000).toISOString().replace("T"," ").slice(0,19)+" UTC";
function page(title,body,en,back){
  return new Response(`<!doctype html><html lang="${en?"en":"zh"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
  <title>${title} · S2</title><style>body{background:#f1f6f8;color:#193448;max-width:800px;margin:3% auto;padding:16px;font:16px/1.65 system-ui;overflow-wrap:anywhere}
  article,section{padding:16px;margin:12px 0;background:white;border-radius:14px}a,summary{color:#00655e}summary{cursor:pointer}h1{font-size:26px}small{color:#526779}b{font-variant-numeric:tabular-nums}${sharedStyle}</style>
  <a href="${back}?lang=${en?"en":"zh"}">← S2</a> · ${en?"Isolated rehearsal · No transfers":"隔离演练 · 禁止转账"}<h1>${title}</h1>${body}</html>`,
    {headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'"}});
}
export async function statement(ctx){
  const {db,request,url}=ctx;
  check(request.method==="GET",405,"read_only");
  const id=await sessionId(ctx,"user");
  check(id,401,"login_required");
  const p=Number(url.searchParams.get("page")??1);
  check(Number.isSafeInteger(p)&&p>=1&&p<=100000,400,"page");
  const en=url.searchParams.get("lang")==="en";
  const [balance,entries,refunds,notices]=await db.batch([
    db.prepare(`SELECT cast(f.available AS TEXT) free,cast(f.reserved AS TEXT) held FROM funds f JOIN users u ON f.id=u.id
      WHERE u.frozen=0 AND f.id=?1 AND (${statementFallback} OR (f.id IN (SELECT id FROM launch_members) AND EXISTS(SELECT 1 FROM launch_current WHERE stage='S2')))`).bind(id),
    db.prepare(`SELECT e.kind,e.ref,e.ts,cast(e.delta AS TEXT) delta,cast(e.held AS TEXT) held,w.status,w.fee,w.amount
      FROM s2_entries e LEFT JOIN withdrawals w ON e.kind IN ('reserve','paid','released') AND w.id=e.ref AND w.applicant=e.account
      WHERE e.account=? ORDER BY e.ts DESC,e.kind IN ('paid','released') DESC,e.kind DESC,e.ref DESC LIMIT 21 OFFSET ?`).bind(id,(p-1)*20),
    db.prepare(`SELECT d.id,d.order_id,d.decision,d.opened,s.posted,s.credit FROM disputes d JOIN orders o ON d.order_id=o.id
      LEFT JOIN settlements s ON s.order_id=o.id AND s.reason='refund' AND d.decision='refund' AND s.beneficiary=o.buyer
      WHERE o.buyer=? AND (d.kind='refund' OR d.decision='refund') ORDER BY d.id DESC LIMIT 10`).bind(id),
    db.prepare("SELECT kind,created FROM s2_notices WHERE account=? ORDER BY id DESC LIMIT 10").bind(id)
  ]);
  const a=balance.results[0];check(a,403,"ineligible");
  return statementPage({id,p,en,a,entries,refunds,notices});
}
export function statementPage({id,p,en,a,entries,refunds,notices}){
  const t=(zh,eng)=>en?eng:zh;
  const kinds={sale:t("销售结算入账","Sale proceeds"),refund:t("订单退款入账","Buyer refund"),credit:t("核查后补记","Reviewed credit"),
    reserve:t("转入提现冻结","Reserved for withdrawal"),released:t("冻结退回可用","Released to available"),paid:t("冻结转为已提现","Withdrawal paid"),fixture:t("模拟入账","Test credit")};
  const states={paid:t("已出款","Paid"),released:t("已释放","Released"),approved:t("已审批","Approved"),pending:t("待审核","Awaiting review"),processing:t("处理中","Processing"),broadcast:t("等待确认","Awaiting confirmation"),checking:t("人工核查","Under review")};
  const events={changed:t("地址已变更","Address changed"),removed:t("地址已解绑","Address removed"),locked:t("验证已锁定","Verification locked"),new_device:t("新设备特征","New device signal")};
  const empty=t("暂无记录","No records");
  const link=n=>`?lang=${en?"en":"zh"}&amp;page=${n}`;
  return page(t("我的资金账单","My statement"),`<article>${uid(id)} · USDT<br>${t("可用","Available")} <b>${amount(a.free)}</b> · ${t("冻结","Held")} <b>${amount(a.held)}</b></article>
  ${entries.results.slice(0,20).map(r=>`<article><details open><summary>${kinds[r.kind]} #${r.ref}</summary>
  <small>${date(r.ts)}</small><br>${t("可用变动","Available change")} ${amount(r.delta)} · ${t("冻结变动","Held change")} ${amount(r.held)}
  ${r.status?`<br>${t("当前进度","Current status")} · ${safe(states[r.status])} · BEP20
  ${r.kind==="paid"?`<br>${t("手续费","Fee")} ${amount(r.fee)} · ${t("净出款","Net payout")} ${amount(r.amount-r.fee)}`:""}`:""}
  </details></article>`).join("")||empty}
  ${p>1?`<a href="${link(p-1)}">←</a>`:""} ${p} ${entries.results.length>20?`<a href="${link(p+1)}">→</a>`:""}
  <section><h2>${t("最近退款进度","Recent refund requests")}</h2>${refunds.results.map(r=>`<p>${t("订单","Order")} #${r.order_id} · ${date(r.opened)}<br>
    ${r.posted?t("已退至账户余额","Credited to balance")+" "+amount(r.credit)+" USDT · "+date(r.posted):
      r.decision==="reject"?t("已驳回","Rejected"):r.decision==="redeliver"?t("重新交付","Redelivery"):t("待核查","Under review")}</p>`).join("")||empty}</section>
  <section><h2>${t("最近安全记录","Recent security events")}</h2>${notices.results.map(r=>`<p>${safe(events[r.kind])} · ${date(r.created)}</p>`).join("")||empty}</section>`,en,"/my");
}

export async function lookup(db,url){
  const en=url.searchParams.get("lang")==="en",t=(zh,eng)=>en?eng:zh;
  const key=url.searchParams.get("find")?.trim();
  if(/^(?:refund|withdrawal|deposit|timeout|missing)\/\d{1,15}(?:\/\d{1,8})?$/.test(key)){
    const [ticket,history]=await db.batch([
      db.prepare("SELECT detail,state,version FROM s2_tickets WHERE ref=?").bind(key),
      db.prepare("SELECT status,version,created FROM s2_notes WHERE ref=? ORDER BY version DESC LIMIT 20").bind(key)
    ]);
    const row=ticket.results[0];
    const linked=/^(withdrawal|timeout)\/\d+$/.test(key)?`<a href="?find=W${key.split("/")[1]}&amp;lang=${en?"en":"zh"}">${t("关联提现","Withdrawal")}</a>`:"";
    const guidance=key.startsWith("missing/")?t("比对扫描区间，核实缺失日志后再复核","Verify missing logs before review"):
      key.startsWith("deposit/")?t("核对金额与归属，勿直接补记","Check amount and attribution before credit"):
      t("核查回执，禁止重复出款","Verify receipt, never pay twice");
    return page(t("工单查询","Ticket lookup"),`<section>${safe(key)} · ${row?safe(row.detail)+" · "+safe(row.state):t("无当前工单","No current ticket")} ${linked}
      ${row?"<p>"+guidance+"</p>":""}</section>${history.results.map(r=>`<article>v${r.version} · ${safe(r.status)} · ${date(r.created)}</article>`).join("")}`,en,"/admin/s2");
  }
  check(/^(?:[UuOoWwDd])?\d{1,15}$/.test(key),400,"reference");
  const id=Number(key.replace(/^[a-z]/i,"")),prefix=key[0].toUpperCase();
  check(id>0,400,"reference");
  const [orders,withdrawals,cases,accounts]=await db.batch([
    db.prepare(`SELECT o.id,o.buyer,o.seller,o.state,o.payable_amount,s.reason,s.credit,
      (SELECT group_concat(id) FROM disputes WHERE order_id=o.id) cases
      FROM orders o LEFT JOIN settlements s ON s.order_id=o.id WHERE
      (?2='U' AND ?1 IN (o.buyer,o.seller)) OR (?2='D' AND o.id=(SELECT order_id FROM disputes WHERE id=?1))
      OR (?2 NOT IN ('D','U','W') AND o.id=?1) ORDER BY o.id DESC LIMIT 20`).bind(id,prefix),
    db.prepare("SELECT id,status,applicant,amount FROM withdrawals WHERE (?2='U' AND applicant=?1) OR (?2 NOT IN ('O','D','U') AND id=?1) ORDER BY id DESC LIMIT 20").bind(id,prefix),
    db.prepare("SELECT id,order_id,kind,decision FROM disputes WHERE (?2='O' AND order_id=?1) OR (?2 NOT IN ('W','U','O') AND id=?1) ORDER BY id DESC LIMIT 20").bind(id,prefix),
    db.prepare("SELECT id,mismatch FROM s2_balances WHERE id=?1 AND ?2 NOT IN ('O','D','W')").bind(id,prefix)
  ]);
  const ref=(kind,n)=>`<a href="?find=${kind}${n}&amp;lang=${en?"en":"zh"}">${kind}${n}</a>`;
  const html=[
    ...accounts.results.map(r=>`${ref("U",r.id)} · <a href="?ledger=1&amp;account=${r.id}">${t("账户流水","Ledger")}</a> · ${r.mismatch?t("账差待核查，暂停出款","Mismatch, hold payouts"):t("账内一致","Balanced")}`),
    ...orders.results.map(r=>`${ref("O",r.id)} · ${ref("U",r.buyer)} → ${ref("U",r.seller)} · ${safe(r.state)} · ${r.payable_amount==null?"—":amount(r.payable_amount)+" USDT"}
      ${r.reason?" · "+safe(r.reason)+" · "+amount(r.credit)+" USDT":""} ${r.cases?r.cases.split(",").map(n=>ref("D",n)).join(" "):""}
      ${r.state==="pending"?t("核实链上确认，勿重复付款","Verify receipt, do not repay"):""}`),
    ...withdrawals.results.map(r=>`${ref("W",r.id)} · ${ref("U",r.applicant)} · ${safe(r.status)} · ${amount(r.amount)} USDT ·
      ${["checking","processing","broadcast"].includes(r.status)?t("核查回执，禁止重复出款","Verify receipt, never pay twice"):t("核对审批与冻结流水","Check approval and reserve")}`),
    ...cases.results.map(r=>`${ref("D",r.id)} → ${ref("O",r.order_id)} · ${safe(r.kind)} · ${safe(r.decision||t("核对举证与交付轮次","Check evidence and delivery cycle"))}`)
  ];
  return page(t("关联查询","Linked records"),`<p>${safe(key)} · ${t("每类最多显示最近 20 条","Latest 20 per type")}</p>${html.map(v=>"<article>"+v+"</article>").join("")||t("无匹配记录","No matches")}`,en,"/admin/s2");
}

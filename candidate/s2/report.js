import {money} from "./presentation.js";
import {requireCondition as ensure} from "../../apps/worker/auth/http.js";

// Each aggregate is evaluated within one D1 batch. Cast to text before transport
// so that a sum above JS's safe-integer boundary is never rounded.
const sums=(source,fields)=>"SELECT count(*) n,"+Object.entries(fields)
  .map(([key,value])=>"CAST(coalesce(sum("+value+"),0) AS TEXT) AS "+key).join(",")+" FROM "+source;
export async function dailyReport(db,day){
  const monthly=/^\d{4}-\d\d$/.test(day);
  const period=day;
  if(monthly)day+="-01";
  ensure(/^\d{4}-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&
    new Date(day).toISOString().slice(0,10)===day,400,"invalid_day");
  const start=Date.parse(day)/1000;
  const end=new Date(day);
  if(monthly)end.setUTCMonth(end.getUTCMonth()+1);
  else end.setUTCDate(end.getUTCDate()+1);
  const range=field=>field+">=?1 AND "+field+"<?2";
  const queries=[
    sums("orders WHERE state='paid' AND "+range("paid_at"),{received:"payable_amount"}),
    sums("settlements s JOIN orders o ON s.order_id=o.id WHERE s.reason<>'refund' AND "+range("s.posted"),
      {sellerCredit:"s.credit",contractFee:"o.fee",netRevenue:"s.revenue",settled:"o.payable_amount"}),
    sums("settlements WHERE reason='refund' AND "+range("posted"),{buyerRefund:"credit"}),
    sums("deposit_actions WHERE state='refunded' AND "+range("posted"),{chainRefund:"micros"}),
    sums(`withdrawals w JOIN (SELECT withdrawal,min(occurred) ts FROM withdrawal_events
      WHERE status='paid' GROUP BY withdrawal) e ON e.withdrawal=w.id WHERE w.status='paid' AND ${range("e.ts")}`,
      {grossWithdrawal:"w.amount",withdrawalFee:"w.fee",netWithdrawal:"w.amount-w.fee"}),
    "SELECT count(*) n FROM disputes WHERE "+range("opened"),
    "SELECT count(*) n FROM disputes WHERE "+range("decided")
  ];
  const rows=await db.batch(queries.map(q=>db.prepare(q).bind(start,end.getTime()/1000)));
  const metrics={};
  rows.forEach(({results},i)=>{
    const {n,...values}=results[0];
    metrics[["payments","settlements","refunds","returns","withdrawals","casesOpened","casesDecided"][i]]=n;
    Object.assign(metrics,values);
  });
  metrics.revenuePlusFees=String(BigInt(metrics.netRevenue)+BigInt(metrics.withdrawalFee));
  ensure(BigInt(metrics.sellerCredit)+BigInt(metrics.netRevenue)===BigInt(metrics.settled),409,"settlement_difference");
  return {day:period,metrics};
}
const labels={
  payments:["到账订单","Paid orders"],received:["订单到账","Received"],settlements:["结算笔数","Settled orders"],
  settled:["结算订单实付","Settled gross"],sellerCredit:["卖方入账","Seller credit"],contractFee:["约定担保费","Agreed escrow fees"],
  netRevenue:["结算净收入","Settlement revenue"],refunds:["订单退款笔数","Order refunds"],buyerRefund:["退回买方余额","Buyer refunds"],
  returns:["原路退款笔数","On-chain returns"],chainRefund:["异常款原路退回","Returned deposits"],
  withdrawals:["提现完成笔数","Completed withdrawals"],grossWithdrawal:["提现总额","Gross withdrawals"],
  withdrawalFee:["提现手续费","Withdrawal fees"],netWithdrawal:["提现净额","Net withdrawals"],
  revenuePlusFees:["结算净收入与提现手续费合计","Settlement revenue plus withdrawal fees"],
  casesOpened:["新增争议","Cases opened"],casesDecided:["已裁决","Decisions"]
};
const format=value=>typeof value==="number"?String(value):money(value);
export function renderReport({day,metrics},en,preview=false){
  const t=(zh,eng)=>en?eng:zh;
  return `<section id="report"><h2>${day.length===7?t("资金月报","Monthly funds report"):t("资金日报","Daily funds report")} · ${day} UTC</h2>
  <p>${t("单位为 USDT，笔数除外。按各自发生日统计，到账与结算不相加。","Amounts in USDT. Payments and settlements use separate event dates and are not additive.")}</p>
  ${preview?"":`<form method="get" data-report><input type="hidden" name="lang" value="${en?"en":"zh"}"><input type="date" required name="day" value="${day.length===7?day+"-01":day}"><button>${t("查看日期","Change date")}</button> <a href="?day=${day}&amp;export=daily">${day.length===7?t("下载月报 CSV","Monthly CSV"):t("下载日报 CSV","Daily CSV")}</a></form>
  <form method="get" data-report><input type="hidden" name="lang" value="${en?"en":"zh"}"><input type="month" name="month" required value="${day.slice(0,7)}"><button>${t("查看月报","Monthly report")}</button></form>`}
  <dl style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,185px),1fr));gap:12px">
  ${Object.entries(metrics).map(([k,v])=>`<div style="background:#eff6f7;padding:12px;border-radius:10px"><dt>${labels[k][+en]}</dt><dd style="margin:0;font-size:18px;font-weight:650">${format(v)}</dd></div>`).join("")}</dl></section>`;
}
export function reportCSV({day,metrics}){
  const list=Object.entries(metrics);
  return new Response("\uFEFFUTC,metric,unit,value\r\n"+list.map(([k,v])=>
    [day,k,typeof v==="number"?"count":"USDT",format(v)].join(",")).join("\r\n")+"\r\n",
    {headers:{"Content-Type":"text/csv;charset=utf-8","Cache-Control":"no-store",
      "Content-Disposition":'attachment; filename="'+(day.length===7?"monthly-":"daily-")+day+'.csv"'}});
}

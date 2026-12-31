import {fallback,supportStage} from "./continuity.js";
import {sharedStyle,money} from "./presentation.js";
import {progress,bindActions} from "./journey.js";
import {uid,sessionId,requireCondition as check} from "../../apps/worker/auth/http.js";

const escape=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
export function userPage({account,orders,archive=false,older=false,withdrawals,listings=[],preview=false,now=Math.floor(Date.now()/1000)},en){
  const t=(zh,eng)=>en?eng:zh;
  const risk=t("如果未经平台下单完成交易，私底下交易将失去所有售后保障和合法权益，所有风险由用户本身承担。","Off-platform deals lose after-sales support and legal protections. You bear all risks.");
  const status={ready:"待确认",pay:"待付款",pending:"确认中",paid:"已付款",cancelled:"已撤销",closed:"已关闭",approved:"已审核",processing:"处理中",broadcast:"待链上确认",checking:"人工核查中",released:"已释放"};
  const state=s=>escape(en?s:status[s]||s);
  const available=BigInt(account.available??0);
  const limit=Math.max(0,Math.min(Number(available>500000000n?500000000n:available<0n?0n:available),1000000000-account.used));
  const allowed=account.enabled&&limit>account.fee;
  return `<!doctype html><html lang="${en?"en":"zh-CN"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${t("我的交易","My orders")} · S2</title><style>
  *{box-sizing:border-box}body{max-width:800px;margin:0 auto;background:#f4f7f9;color:#173444;font:16px/1.65 system-ui;padding:18px}
  header,section{background:white;border-radius:18px;margin-bottom:18px;padding:20px}header{background:#10334a;color:white}header a{float:right;color:inherit}
  small{letter-spacing:.06em}h1{font-size:28px;margin:8px 0}h2{font-size:19px}b,output{font-variant-numeric:tabular-nums}
  article{border-top:1px solid #dae3eb;padding:14px 0}aside{padding:14px;background:#fff1db;color:#733d06;border-radius:10px}
  input{padding:12px;max-width:100%;border:1px solid #acbbc3;border-radius:8px;font:inherit}output{display:block;color:#006c62;padding:12px 0}
  html{scroll-behavior:smooth;scroll-padding-top:74px}body{padding-bottom:88px;overflow-wrap:anywhere}
  nav{position:sticky;top:0;z-index:2;display:flex;justify-content:space-around;background:#fff;border-radius:12px;margin:12px 0;box-shadow:0 3px 14px #16344b12}
  nav a,summary,button{min-height:44px;padding:11px 8px;cursor:pointer;font:inherit}nav a{text-decoration:none;color:#075e59}
  .steps{display:grid;grid-template-columns:repeat(5,1fr);list-style:none;padding:0;gap:4px;text-align:center;font-size:13px}
  .steps li{border-top:4px solid #dae3eb;padding-top:6px;color:#526674}.steps .done{border-color:#0d8279;color:#075e59}
  .steps [aria-current]{font-weight:bold}summary{color:#075e59}details{background:#f3f8fa;padding:0 8px;margin:8px 0;border-radius:9px}
  textarea{width:100%;min-height:76px;font:inherit}button{background:#086660;border:0;border-radius:9px;color:#fff;margin:4px}
  button:disabled{opacity:.6}article{scroll-margin-top:68px}section:target{outline:2px solid #0d8279}
  @media(max-width:480px){body{padding:10px 10px 90px}header,section{padding:14px}h1{font-size:23px}nav{font-size:14px}input,button{width:100%;margin:4px 0}.steps{font-size:12px}}
  @media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
  ${sharedStyle}</style><body data-user="${account.uid||""}"><header><a href="?lang=${en?"zh":"en"}">${en?"中文":"English"}</a>
  <small>S2 · ${t("隔离预览，禁止转账","Isolated preview. Do not transfer funds.")}</small>
  ${preview?"":`<a style="float:none" href="/my?lang=${en?"en":"zh"}">${t("个人中心","My account")}</a>`}
  ${archive?`<h1>${t("存量订单与售后","Existing orders and support")}</h1></header>`:`<h1>${t("我的交易","My orders")}</h1>${t("可用","Available")} <b>${money(account.available)} USDT</b> · ${t("冻结","Reserved")} ${money(account.reserved)}</header>
  <nav><a href="#orders">${t("交易进度","Orders")}</a><a href="#service">${t("售后","Support")}</a><a href="#withdraw">${t("提现","Withdrawals")}</a></nav>${preview?"":`<div class="shortcuts"><a href="/s2/statement?lang=${en?"en":"zh"}">${t("资金账单","Statement")}</a><a href="/s2/security?lang=${en?"en":"zh"}">${t("资金安全中心","Funds security")}</a><a href="/s2/history?lang=${en?"en":"zh"}">${t("存量订单与售后","Existing orders and support")}</a></div>`}`}
  ${listings.map(l=>`<section><h2>${l.kind==="buy-app"?t("需求","Request"):t("商品","Listing")} · ${escape(l.title)}</h2><aside>${risk}</aside></section>`).join("")}
  <section id="orders"><h2>${t("订单与付款","Orders and payments")}</h2><aside>${risk}</aside>
  ${orders.map(o=>`<article id="order-${o.id}"><b>#${o.id} · ${o.buying?t("买方","Buyer"):t("卖方","Seller")} · ${o.source==="escrow"?t("担保","Escrow"):o.source==="demand"?t("需求","Demand"):t("商品","Product")} · ${state(o.state)}</b>
    <br>${t("订单总额","Total")} ${money(o.original_amount)} USDT · ${t("担保费","Escrow fee")} ${money(o.fee)}
    <br>${archive?t("订单金额","Order amount"):t("应付","Due")} ${o.payable_amount==null?"—":money(o.payable_amount)} USDT · ${escape(o.network||"—")}
    ${!archive&&o.deadline&&o.state==="pay"?"<br>"+t("截止时间","Deadline")+" "+new Date(o.deadline*1000).toISOString():""}
    <p>${archive&&o.state!=="paid"?t("仅供追踪，请勿付款。","Tracking only. Do not pay."):o.state==="pending"?t("已检测到付款，请勿重复支付。","Payment detected. Do not pay again."):o.state==="pay"?t("请核对网络、金额与时限。本页无法付款。","Check network, amount and deadline. Payment is disabled."):""}</p>${progress(o,en,now,preview,account.recovery)}</article>`).join("")||t("暂无订单","No orders")}</section>
  <section id="service"><h2>${t("售后中心","Support")}</h2>
  <p>${t("交付后有 24 小时验收。重新交付会开启新一轮验收。裁决退款退至买方余额，结算后在质保期内可投诉。","Each delivery opens a 24-hour review. Refunds go to the buyer balance. Warranty complaints are available after settlement.")}</p>
  ${orders.filter(o=>o.state==="paid").map(o=>`<p><a style="float:none" href="#order-${o.id}">#${o.id} · ${o.hold?t("仲裁中","In arbitration"):t("查看售后记录","View case history")}</a></p>`).join("")}</section>
  ${older?`<a href="?before=${orders.at(-1).id}&amp;lang=${en?"en":"zh"}">${t("更早订单","Older orders")}</a>`:""}
  ${archive?"":`<section id="withdraw"><h2>${t("提现试算","Withdrawal estimate")} · BEP20</h2>
  <p>${t("单笔上限 500，每日上限 1,000。按 UTC 日计算，释放不返还额度。","500 per request, 1,000 per UTC day. Release does not restore quota.")}</p>
  <p>${t("本次最高","Maximum")} ${money(allowed?limit:0)} USDT · ${t("手续费","Fee")} ${money(account.fee)}</p>
  <label>${t("申请额（含手续费）","Amount including fee")}<br><input id="amount" inputmode="decimal" maxlength="10" ${allowed?"":"disabled"}></label>
  <output id="net" aria-live="polite">${allowed?t("仅试算，不会提交申请。","Estimate only. No submission."):t("当前不可提现。","Withdrawals unavailable.")}</output>
  ${withdrawals.map(w=>`<article>#${w.id} · ${w.status==="paid"?t("已出款","Paid"):state(w.status)} · ${money(w.amount)} USDT
    ${w.status==="checking"?t("保留冻结，等待核查，请勿重复申请。","Funds held for review. Do not resubmit."):""}</article>`).join("")}</section>
  <script>const amount=document.querySelector("#amount"),net=document.querySelector("#net");
  amount.oninput=()=>net.textContent=(${estimate.toString()})(amount.value,${account.fee},${allowed?limit:0},${en});</script>`}
  ${!preview&&orders.some(o=>o.state==="paid")?`<script>(${bindActions.toString()})()</script>`:""}
</body></html>`;
}
export function estimate(value,fee,limit,en){
  const invalid=en?"Check amount, fee and limits.":"请核对金额、手续费和可用额度。";
  if(typeof value!=="string"||!Number.isSafeInteger(fee)||fee<0||!Number.isSafeInteger(limit)||limit<0||!/^(0|[1-9]\d{0,2})(\.\d{1,6})?$/.test(value))return invalid;
  const [whole,fraction=""]=value.split(".");
  const n=Number(whole+fraction.padEnd(6,"0"));
  if(n<=fee||n>limit||n>500000000)return invalid;
  const result=String(n-fee).padStart(7,"0");
  return (en?"Estimated net ":"预计到账 ")+result.slice(0,-6)+"."+result.slice(-6)+" USDT";
}
export async function userView(ctx){
  check(ctx.request.method==="GET",405,"read_only");
  const id=await sessionId(ctx,"user");
  check(id,401,"login_required");
  const listing=ctx.url.searchParams.get("listing");
  check(listing===null||/^[1-9][0-9]{0,14}$/.test(listing),400,"listing");
  const archive=ctx.url.pathname==="/s2/history";
  const queries=[`SELECT cast(f.available AS TEXT) available,cast(f.reserved AS TEXT) reserved,p.withdraw_fee fee,
    (p.enabled AND NOT EXISTS(SELECT 1 FROM launch_stops WHERE operation IN ('withdraw','payout'))
    AND EXISTS(SELECT 1 FROM s2_current_destination WHERE account=?1 AND recipient IS NOT NULL AND until_ts<=unixepoch())
    AND NOT EXISTS(SELECT 1 FROM s2_hold)) enabled,
    coalesce((SELECT sum(amount) FROM withdrawals WHERE applicant=?1 AND created>=unixepoch()/86400*86400),0) used
    FROM funds f JOIN system_parameters p ON p.id=1 JOIN launch_current l ON l.stage='S2'
    WHERE f.id=?1 AND EXISTS(SELECT 1 FROM users WHERE id=?1 AND frozen=0) AND f.id IN (SELECT id FROM s2_eligible)`,
    `SELECT f.id,CASE WHEN f.invitation_id IS NOT NULL THEN 'escrow' WHEN json_extract(f.terms,'$.kind')='buy-app' THEN 'demand' ELSE 'product' END source,f.buyer=?1 buying,f.original_amount,f.payable_amount,f.fee,f.network,f.state,f.deadline,
      f.cycle,f.submitted,f.review_until,f.hold,f.result,f.posted,f.warranty_seconds,f.due,f.proof,
      (SELECT json_group_array(json_object('id',d.id,'kind',d.kind,'phase',d.phase,'cycle',d.cycle,'decision',d.decision,'opened',d.opened,'decided',d.decided,'files',(SELECT count(*) FROM s2_seals s WHERE s.batch=d.upload_batch AND s.order_id=d.order_id AND s.cycle=d.cycle)))
       FROM (SELECT * FROM disputes WHERE order_id=f.id ORDER BY opened,id) d) history FROM fulfillment f
      WHERE (f.buyer=?1 OR f.seller=?1) ${archive?"AND f.id<?2":""} ORDER BY f.id DESC LIMIT ${archive?31:30}`,
    "SELECT id,status,amount FROM withdrawals WHERE applicant=?1 ORDER BY id DESC LIMIT 30"];
  const before=ctx.url.searchParams.get("before")??"9007199254740991";
  check(/^[1-9]\d{0,15}$/.test(before)&&Number.isSafeInteger(Number(before)),400,"before");
  if(archive){
    check(!listing,403,"history_only");
    queries[0]=`SELECT id,${fallback} recovery FROM users WHERE id=?1 AND frozen=0 AND ${supportStage}`;
    queries.pop();
  }
  const statements=queries.map((sql,i)=>ctx.db.prepare(sql).bind(id,...(archive&&i===1?[Number(before)]:[])));
  if(listing)statements.push(ctx.db.prepare("SELECT kind,title FROM listings WHERE id=? AND status='open' AND kind IN ('sell-app','buy-app','service') AND owner_id IN (SELECT id FROM s2_eligible)").bind(Number(listing)));
  const [a,o,w,l]=await ctx.db.batch(statements);
  if(!a.results[0]){
    const en=ctx.url.searchParams.get("lang")==="en";
    const history=!archive&&await ctx.db.prepare(`SELECT 1 FROM users WHERE id=?1 AND frozen=0 AND ${supportStage}`).bind(id).first();
    const path=history?"/s2/history":"/my";
    const label=history?(en?"Existing orders and support":"存量订单与售后"):(en?"My account":"个人中心");
    const title=en?"Page unavailable":"页面暂不可用";
    return new Response(`<!doctype html><html lang="${en?"en":"zh-CN"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      <title>${title}</title><main><h1>${title}</h1><p>${en?"This page is unavailable for this account.":"当前账号暂时无法访问此页面。"}</p>
      <a href="${path}?lang=${en?"en":"zh"}">${label}</a></main></html>`,
      {status:403,headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'"}});
  }
  if(listing)check(l.results.length,404,"not_found");
  return new Response(userPage({account:{...a.results[0],uid:uid(id)},archive,older:archive&&o.results.length>30,orders:o.results.slice(0,30),withdrawals:w?.results,listings:l?.results},ctx.url.searchParams.get("lang")==="en"),{
    headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'"}});
}

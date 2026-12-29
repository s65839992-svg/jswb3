import { candidates,sampleTitle,stagingHost } from "./staging.js";
import { parameters,units } from "../admin/parameters.js";
import { escape, form, hidden, input, submit, words } from "../ui/layout.js";
import { listingId } from "../listings/service.js";
import { orderWhere, tradePageSize, tradePager } from "./filters.js";
import { listingFields, select } from "../listings/views.js";
import { kinds, choices, labels } from "../listings/schema.js";
import { randomToken } from "../worker/auth/crypto.js";
import { now, requireCondition, uid } from "../worker/auth/http.js";
import { currentUser } from "../worker/auth/users.js";
import { configurations, displayAddress } from "./chain.js";

const types={...kinds,"sell-app":["APP出售","Sell an app"],service:["APP代上架","App publishing service"],"buy-app":["购买APP","Buy an app"],escrow:["担保交易","Escrow"]};
const channels=Object.fromEntries(["Telegram","WhatsApp","Wechat","QQ"].map(k=>[k,[k,k]]));
function contactFields(side,label){
  return '<div data-case-contact>'+select(side+"Type",[label[0]+"类型",label[1]+" type"],channels,"",undefined,false)+input(side+"Contact",label)+'</div>';
}
const roles = {buyer:["买家","Buyer"], seller:["商家","Seller"]};
const services = {app:["APP 交易","App sale"],service:["APP 代上架","Publishing"],account:["开发者账户交易","Developer account"]};
const platforms = {apple:["App Store","App Store"],google:["Google Play","Google Play"],other:["其他","Other"]};
const states = {
  ready:["等待买家选择网络","Awaiting network selection"],
  pay:["待付款","Awaiting payment"], pending:["待链上确认","Awaiting finality"],
  paid:["已核销，待交付","Paid, awaiting delivery"], closed:["超时关闭","Closed"],
  cancelled:["已取消","Cancelled"],
};
function stamp(value) {
  const date=new Date(value*1000);
  return Number.isFinite(date.getTime())?date.toISOString().slice(0,19).replace("T"," ")+" UTC":"—";
}
function money(value) {
  const digits = String(value).padStart(7,"0");
  return digits.slice(0,-6)+"."+digits.slice(-6).replace(/0+$/,"").padEnd(2,"0");
}
const page = (title,content) => ({title,heading:title,content});
const fieldRow = (zh,en,html,style="") =>
  '<div class="record-field '+style+'">'+words(zh,en)+'<div>'+html+'</div></div>';
const fact = (zh,en,value,style) => fieldRow(zh,en,escape(value),style);
const line = (zh,en,value) => "<p>"+words(zh,en)+" · "+escape(value)+"</p>";

export function invitationPage(user,config) {
  const fee=units(config.escrow_fee);
  return page(["发起担保交易","Invite to escrow"],'<a href="/escrow">← '+words("担保交易","Escrow")+'</a>'+form("/api/orders/invite",
    hidden("revision",config.revision)+hidden("submission",randomToken(16)) +
    select("role",["我的角色","My role"],roles,"buyer") +
    select("kind",["服务类型","Service"],services) +
    select("platform",["平台","Platform"],platforms) +
    (config.escrow_discount?words("商家结算时扣除平台优惠，最低结算为零。","Discount deducted from merchant proceeds, down to zero."):"")+
    `<label>${words("担保本金（测试 USDT）","Principal (test USDT)")}<input name="amount" type="text" required>
      <small class="escrow-floor">${words("担保交易发布最低金额","Minimum escrow principal")} ${units(config.escrow_min)} USDT</small></label>` +
    select("payer",labels.payer,choices("","payer")) +
    input("buyer",["买家邮箱","Buyer email"],"email",{value:user.email}) +
    input("seller",["商家邮箱","Seller email"],"email") +
    input("buyerContact",["买家联系方式","Buyer contact"]) +
    input("sellerContact",["商家联系方式","Seller contact"]) +
    input("delivery",["交付期限（如 3 天或 12 小时）","Delivery period (e.g. 3 days or 12 hours)"]) +
    select("warranty",labels.warranty,choices("","warranty"),"no") +
    '<div data-warranty-days hidden>'+input("warrantyDays",labels.warrantyDays,"text",{optional:true})+'</div>'+
    '<label class="wide">'+words("担保条款","Escrow terms")+'<textarea name="conditions" required maxlength="1200" rows="4"></textarea></label>' +
    "<p>"+words("担保费为本金的 "+config.escrow_rate/100+"%，最低 "+fee+" 测试 USDT。邀请发出后条款固定，60 分钟内有效。",
    "Fee is "+config.escrow_rate/100+"%, minimum "+fee+" test USDT. Terms are fixed for this 60-minute invitation.")+"</p>"+
    '<p role="note">'+words("请在平台内完成交易，私下交易无法获得平台售后保障。","Complete the trade on the platform to keep after-sales protection.")+'</p>'+
    submit("发送担保邀请","Send invitation"),'data-listing-form data-invite data-floor="'+units(config.escrow_min)+'" data-minimum="'+fee+'"'));
}

function invitationDetails(terms, buyer, showPrincipal=true) {
  return fieldRow("交易类型","Type",words(...services[terms.kind])+" · "+words(...platforms[terms.platform]))+
    (buyer===undefined ? fact("买家","Buyer",terms.buyer+" · "+terms.buyerContact)+
    fact("商家","Seller",terms.seller+" · "+terms.sellerContact) :
      fact("对方联系方式","Counterparty contact",buyer?terms.sellerContact:terms.buyerContact))+
    (showPrincipal ? fact("担保本金","Principal",terms.amount+" USDT","principal") : "")+
    (buyer===undefined&&terms.sellerDiscount?words("商家结算时扣除平台优惠，最低结算为零。","Discount deducted from merchant proceeds, down to zero."):"")+
    (buyer===undefined&&terms.agreedFee!=null?fact("担保费","Escrow fee",money(terms.agreedFee)+" USDT"):"")+
    fieldRow(...labels.payer,words(...roles[terms.payer]))+
    fact("交付期限","Delivery deadline",terms.delivery)+fact("担保条款","Terms",terms.conditions,"narrative")+
    fact("质保天数","Warranty days",terms.warrantyDays);
}

export async function invitations(db,user,before,{role,status,q,query,invites},route="/my/orders",launch={}) {
  const {results} = await db.prepare(`
    SELECT count(*) OVER() AS filtered_total, i.*,o.id AS order_id,o.principal AS current_principal,o.created_at AS ordered_at,o.paid_at,o.deadline,o.state,o.result,o.hold,o.submitted,o.cycle,o.review_until FROM invitations i LEFT JOIN fulfillment o ON o.invitation_id=i.id
    WHERE ?1 IN (creator,recipient) ${orderWhere(true)}
    ORDER BY max(i.created_at*1000,CASE WHEN i.accepted_at IS NULL AND i.created_at+3600<=unixepoch()
      THEN (i.created_at+3600)*1000 ELSE 0 END,
      coalesce((SELECT changed FROM trade_activity WHERE source='order' AND ref=o.id),0)) DESC,i.id DESC
    LIMIT ${tradePageSize} OFFSET coalesce(?2,0)
  `).bind(user.id,before,role,status,q).all();
  if (!results.length && before) return invitations(db,user,null,{role,status,q,query,invites},route,launch);
  const items = results.map(item=>{
    const until = item.created_at+3600;
    let action = words("等待对方确认","Awaiting acceptance");
    if (item.order_id && ["ready","pay"].includes(item.state) && item.deadline && item.deadline<=now()) action = words("付款已到期，等待核对","Payment window ended, checking")+orderLink(item.order_id);
    else if (item.order_id) action = orderLink(item.order_id);
    else if (now()>=until) action = words("邀请已超时关闭","Invitation expired");
    else if (launch.orders===false) action=words("新订单已暂停","New orders paused");
    else if (item.recipient===user.id) action = form("/api/orders/accept",
      hidden("id",item.id)+submit("确认上述条款","Accept these terms"));
    const terms = JSON.parse(item.terms);
    if(item.order_id) terms.amount=money(item.current_principal);
    const email = item.buyer===user.id ? terms.seller : terms.buyer;
    return '<article class="trade invite-card"><div class="between"><h2>'+words("担保邀请","Invitation")+" #"+item.id+" · "+words(...roles[item.buyer===user.id?"buyer":"seller"])+'</h2><strong class="state-tag" data-tone="'+
      (item.order_id?orderTone(item):until<=now()?"closed":"ready")+'">'+
      (item.order_id?words(...(item.state==="paid"?progress(item):states[item.state])):
        until<=now()?words("已过期","Expired"):words("待确认","Pending"))+'</strong></div>'+
      fact("担保本金","Principal",terms.amount+" USDT","principal")+
      '<div class="invite-body"><div><h3>'+words("时间信息","Timeline")+'</h3>'+fact("发起时间","Published",stamp(item.created_at))+
      (item.order_id ? fact("订单创建","Order created",stamp(item.ordered_at))+
        (item.paid_at ? fact("付款时间","Paid at",stamp(item.paid_at)) : words(...(item.state==="pending"?states.pending:["未支付","Unpaid"]))) : countdown(until,"邀请剩余","Invitation time left"))+
      fact("邀请截止","Expires",stamp(until))+
      (item.order_id ? fact("对方邮箱","Counterparty",email) : "")+'</div><div><h3>'+words("担保条款","Escrow terms")+'</h3>'+invitationDetails(terms,item.order_id ? item.buyer===user.id : undefined,false)+'</div></div><div class="invite-action">'+action+"</div></article>";
  });
  if (!items.length && route === "/my/orders" && !invites) return "";
  return (items.join("") || words("暂无担保订单或邀请。","No escrow orders or invitations yet."))+
    tradePager(route,"invites",before || 0,results[0]?.filtered_total || 0,query);
}

export function orderLink(id) {
  return '<p><a href="/orders/'+id+'">'+words("查看订单与付款状态","Order and payment status")+" #"+id+"</a></p>";
}

export function detailFields(kind,details) {
  let content = "";
  for (const [key,value] of Object.entries(details)) {
    if(key==="regions"){
      content+='<dl class="order-regions">'+listingFields(kind,details,["regions"],8)+'</dl>';
      continue;
    }
    const options = choices(kind,key);
    const values = Array.isArray(value)?value:[value];
    content += "<p>"+words(...labels[key])+" · "+values.map(v=>options?.[v]?words(...options[v]):escape(v)).join(", ")+"</p>";
  }
  return content;
}

export function countdown(until,zh,en) {
  const server = now();
  return until>server ? `<p>${words(zh,en)} <strong class="trade-clock" data-payment-until="${until}" data-server="${server}"></strong></p>` : "";
}

function steps(o) {
  const stage = o.result ? 4 : o.submitted ? 3 : o.state==="paid" ? 2 : o.state==="pending" ? 1 : 0;
  if (["closed","cancelled"].includes(o.state)) return "";
  return '<div class="steps">'+[["付款","Payment"],["核验","Verification"],["交付","Delivery"],["验收","Review"],["结算","Settlement"]]
    .map(([zh,en],i)=>`<span class="${i<=stage?"done":""}">${words(zh,en)}</span>`).join("")+"</div>";
}

export async function orderPage(context,id) {
  const user = await currentUser(context);
  requireCondition(user,401,"login_required");
  const order = await context.db.prepare(`
    SELECT o.*,i.created_at AS invited_at,u.email,m.matcher_id,m.matcher_contact,m.quote_deadline,m.payment_evidence_at FROM fulfillment o LEFT JOIN listing_matches m ON m.id=o.match_id LEFT JOIN invitations i ON i.id=o.invitation_id JOIN users u ON u.id=CASE WHEN o.buyer=?1 THEN o.seller ELSE o.buyer END
    WHERE o.id=?2 AND ?1 IN (o.buyer,o.seller)
  `).bind(user.id,id).first();
  requireCondition(order,404,"not_found");
  const terms = JSON.parse(order.terms);
  if(order.invitation_id) terms.amount=money(order.principal);
  const buyer = user.id===order.buyer;
  const drill=stagingHost(context.url) && order.state==="pay" && await context.db.prepare(
    "SELECT EXISTS(SELECT 1 FROM chain_events WHERE order_id=?1 AND status='manual') seen FROM staging_corrections WHERE order_id=?1").bind(id).first();
  if(drill?.seen) order.state="pending";
  const timed = (order.state==="ready" || order.state==="pay") && order.deadline!=null;
  const due = timed && now()>=order.deadline;
  let content = '<a href="/my/orders?tab='+(order.invitation_id?"invites":"matches")+'">← '+words("我的订单","My orders")+'</a>'+steps(order)+
    '<div class="listing-detail"><section><strong class="phase state-tag" data-tone="'+orderTone(order)+'">'+words(...roles[buyer?"buyer":"seller"])+" · "+words(...(order.state==="paid"?progress(order):due && order.state==="ready"?["付款超时，等待关闭","Expired, awaiting closure"]:due?["已到期，等待扫链核对","Expired, checking chain coverage"]:states[order.state]))+"</strong>"+
    fieldRow("发布类型","Listing type",words(...types[order.invitation_id?"escrow":terms.kind]))+
    fact("发布时间","Published",stamp(terms.published??order.invited_at??order.created_at))+
    fact("订单创建","Created",stamp(order.created_at))+fact("对方邮箱","Counterparty",order.email);
  if (order.invitation_id) content += '<h2>'+words("担保条款","Escrow terms")+'</h2>'+invitationDetails(terms,buyer);
  else {
    content += "<h2>"+escape(terms.title)+"</h2>";
    content += detailFields(terms.kind,terms.details);
    content += fact("对方联系方式","Counterparty contact",order.matcher_id===user.id
      ? terms.channel+" · "+terms.contact : order.matcher_contact || order.email);
  }
  content += "</section><aside><h2>"+words("金额明细","Amount breakdown")+"</h2>"+(order.price_version?'<p class="notice">'+words("订单金额已调整，原付款信息已作废。请核对最新金额及截止时间。","Order repriced. Previous payment details are void. Check the latest amount and deadline.")+'</p>':"")+
    fact("本金","Principal",money(order.principal)+" USDT")+
    fact("担保费","Escrow fee",money(order.fee)+" USDT"+(order.price_version?"":" ("+order.rate_percent+"%)"))+
    fieldRow(...labels.payer,words(...roles[order.payer]))+
    fact("基准金额","Original amount",money(order.original_amount)+" USDT")+
    fieldRow("平台优惠承担方","Discount payer",order.discount_payer==="seller"?words("商家","Merchant"):words("平台","Platform"));
  if (timed && !due) content += countdown(order.deadline,"付款剩余","Time left");
  if (context.launch?.orders!==false && order.state==="ready" && buyer && !due) {
    const configs = configurations(context.env).filter(c=>!context.launch||context.launch.networks.includes(c.network));
    content += timed ? "<p>"+words("仅限测试网。选择网络不会重置付款倒计时。","Testnet only. Choosing a network does not reset the timer.")+"</p>" : "<p>"+words("仅限测试网。选择网络后生成固定金额并开始 45 分钟付款计时。",
      "Testnet only. Selecting a network fixes the amount and starts a 45-minute window.")+"</p>";
    if (!configs.length) content += words("测试网配置待补齐","Testnet configuration pending");
    for (const {network} of configs) {
      const label = network==="TRC20"?"TRC20 · Nile":"BEP20 · BSC Testnet";
      content += form("/api/orders/reserve",hidden("id",id)+hidden("network",network)+hidden("version",order.price_version)+submit(label,label));
    }
  }
  if (order.deadline) content += fact("付款截止","Payment deadline",stamp(order.deadline));
  if (order.network) {
    content += fact("网络","Network",order.network==="TRC20"?"TRC20 · Nile":"BEP20 · BSC Testnet")+
      fact("平台优惠","Platform discount",money(order.coupon_discount))+
      '<div class="due-amount">'+fact("应付测试 USDT","Test USDT due",money(order.payable_amount))+"</div>";
    if(drill) content+='<p class="notice">'+(drill.seen?
      words("已检测到测试付款，等待人工补单，请勿重复支付。","Payment seen. Awaiting manual correction. Do not pay again."):
      words("本单已启用预发补单验收。仅支付一次，确认后由管理员补单。","Staging correction enabled. Pay once and wait for admin approval."))+'</p>';
    const awaitingArm=stagingHost(context.url) && order.state==="pay" && order.network==="BEP20" &&
      terms.kind==="sell-account" && terms.title===sampleTitle && !drill;
    if(awaitingArm) content+='<p class="notice">'+words("预发样本尚未启用，请先联系超级管理员，暂勿转账。","Staging sample not armed. Contact the super admin before sending.")+'</p>';
    if ((!context.launch||context.launch.networks.includes(order.network)) && buyer && order.state==="pay" && !due && !awaitingArm) {
      const address = await displayAddress(order.network,order.address);
      content += fact("测试代币合约","Test token contract",await displayAddress(order.network,order.token))+
        fact("测试收款地址","Test recipient",address)+
        `<p><button type="button" data-copy="${escape(address)}">${words("复制地址","Copy address")}</button><output role="status"></output></p>`+
        '<strong class="payment-warning">'+words("请严格按应付金额转账，金额不符无法自动入账。","Send the exact amount for automatic credit.")+"</strong>";
    }
  }
  if(!drill?.seen) content += order.paid_at?fact("付款时间","Paid at",stamp(order.paid_at)):"<p>"+(order.state==="pending"?words("已检测到付款，等待链上确认，请勿重复支付。","Payment detected. Awaiting finality. Do not pay again."):words("未支付","Unpaid"))+"</p>";
  if (buyer && timed && !due && order.quote_deadline && !order.payment_evidence_at) {
    content += form("/api/matches/cancel",hidden("id",order.match_id)+submit("取消求购并下架","Cancel and unlist request"));
  }
  if(!due && ["ready","pay"].includes(order.state)) {
    content+='<output role="status" data-watch-order="'+id+'" data-armed="'+(drill?1:0)+'" data-version="'+order.price_version+'" data-state="'+order.state+'"></output>';
  }
  content += "</aside></div>";
  if (order.state==="paid") content+="<section>"+await fulfillmentPanel(context.db,order,buyer)+"</section>";
  content='<div class="escrow-order">'+(order.invitation_id?'<p class="notice">'+words("请在平台内下单并按订单付款，私下交易不享受平台售后保障。","Pay through the platform. Private deals have no platform after-sales protection.")+'</p>':'')+content+'</div>';
  return page(["订单 #"+id,"Order #"+id],content);
}

function correctionPanel(row) {
  const fields=hidden("network",row.network)+hidden("tx",row.tx)+hidden("index",row.event_index);
  if(row.approved) return line("申请人","Applicant",uid(row.applicant,"A")+" · "+stamp(row.requested))+line("核对依据","Verification",row.proof)+line("补单批准","Correction approved",stamp(row.approved)+" · "+uid(row.approver,"A"));
  if(row.requested) return line("已申请补单","Requested",stamp(row.requested)+" · "+uid(row.applicant,"A")+" → #"+row.target)+
    line("核对依据","Verification",row.proof)+(row.eligible?form("/api/admin/correction",fields+hidden("action","approve")+hidden("target",row.target)+
      submit("批准核销并开始交付","Approve credit and start delivery"),"data-refresh"):words("已不符合补单条件","No longer eligible"));
  if(!row.eligible) return row.status==="manual"?words("尚不符合补单条件，请核对最终性及其他付款线索。","Check finality and other evidence before correction."):"";
  return form("/api/admin/correction",fields+hidden("action","request")+input("target",["目标订单号","Target order"],"number")+
    input("proof",["付款人及凭证核对说明","Payer and proof verification"])+submit("申请补单","Request correction"),"data-refresh");
}

function transferAmount(row) {
  const digits=row.amount.padStart(row.decimals+1,"0");
  return digits.slice(0,-row.decimals)+"."+digits.slice(-row.decimals).replace(/0+$/,"").padEnd(2,"0")+" USDT";
}

export async function ledger({db,url,manager}) {
  const status=url.searchParams.get("status")||"";
  const id=url.searchParams.get("id")||"";
  const q=(url.searchParams.get("q")||"").trim().slice(0,100);
  const from=` FROM chain_events e LEFT JOIN orders o ON o.id=e.order_id
    LEFT JOIN users u ON u.id=o.buyer LEFT JOIN payment_reviews r ON r.network=e.network AND r.tx=e.tx AND r.event_index=e.event_index
    LEFT JOIN payout_links l ON l.network=e.network AND l.tx=e.tx
    LEFT JOIN payment_corrections c ON c.network=e.network AND c.tx=e.tx AND c.event_index=e.event_index
    WHERE (?1='' OR (?1='returned' AND l.recovered=1) OR e.status=?1 OR (?1='requested' AND c.requested IS NOT NULL AND c.approved IS NULL) OR (?1='exception' AND e.status NOT IN ('credited','pending') AND r.reviewed IS NULL AND l.withdrawal IS NULL))
    AND (?2='' OR e.rowid=?2)
    AND (?3='' OR e.rowid=?3 OR e.order_id=?3 OR instr(lower(e.tx),lower(?3))
      OR (e.status='credited' AND (upper(?3)=printf('U%05d',u.id) OR instr(lower(u.username),lower(?3)) OR instr(lower(u.email),lower(?3)))))`;
  const {total}=await db.prepare("SELECT count(*) total"+from).bind(status,id,q).first();
  const n=Math.min(pageNumber(url),Math.max(1,Math.ceil(total/20)));
  const {results}=await db.prepare("SELECT e.*,e.rowid ref,l.withdrawal,l.recovered,r.reviewed,r.reviewer,r.note,c.target,c.approved,c.requested,c.applicant,c.approver,c.proof,EXISTS(SELECT 1 FROM "+candidates(url)+" a WHERE a.network=e.network AND a.tx=e.tx AND a.event_index=e.event_index) eligible,o.payable_amount,u.id buyer,u.username,u.email"+from+
    " ORDER BY e.block_time DESC,e.network,e.tx,e.event_index LIMIT 20 OFFSET ?4").bind(status,id,q,(n-1)*20).all();
  const names={manual:["预发验收 · 待人工补单","Staging · Manual correction"],returned:["出款异常回流","Returned payouts"],requested:["补单待批准","Awaiting approval"],exception:["待复核异常","Open exceptions"],credited:["已核销","Credited"],pending:["待确认","Pending"],late:["迟付","Late"],
    duplicate:["重复付款","Duplicate"],early:["提前付款","Early"],unassigned:["金额不符或归属不明","Unassigned or wrong amount"]};
  const filters='<form method="get">'+input("q",["入账编号、订单号、交易哈希或买家","Deposit, order, hash or buyer"],"search",{optional:true,value:q})+select("status",["核销状态","Status"],names,status,["全部","All"],false)+submit("查询","Filter")+'</form>';
  const rows=results.map(row=>"<article><h2><a href='?id="+row.ref+"'>#"+row.ref+"</a> · "+(row.withdrawal?words(...(row.recovered?names.returned:["提现异常核查中","Payout under investigation"])):words(...names[row.status]))+"</h2>"+
    line("入账时间","Transfer time",stamp(row.block_time))+
    line("网络与交易","Network and transaction",row.network+" · "+row.tx+" #"+row.event_index)+
    (row.decimals==null?words("代币精度未知，仅展示原始单位","Token precision unknown. Raw units only."):line("金额","Amount",transferAmount(row)))+
    line("最小单位","Raw units",row.amount)+
    line("订单","Order",row.order_id??"—")+
    (row.buyer&&row.status==="credited"?line("买家 UID","Buyer UID",uid(row.buyer))+line("买家用户名","Buyer username",row.username||"—")+line("买家邮箱","Buyer email",row.email||"—"):"")+
    (row.withdrawal?(manager.permissions.includes("finance.read")?
      '<a href="/admin/withdrawals?id='+row.withdrawal+'">'+words("关联提现","Withdrawal")+" #"+row.withdrawal+"</a>":
      line("关联提现","Withdrawal","#"+row.withdrawal)):manager.owner && manager.permissions.includes("payments.correct")?correctionPanel(row):"")+
    (row.reviewed&&manager.permissions.includes("finance.read")&&!row.withdrawal&&row.status!=="credited"?
      '<a class="btn" href="/admin/deposits?id='+row.ref+'">'+words("异常款处置","Deposit actions")+"</a>":"")+
    (row.reviewed?line("复核时间","Reviewed at",stamp(row.reviewed))+line("复核人","Reviewer",uid(row.reviewer,"A"))+line("复核备注","Review note",row.note||"—"):
      !row.withdrawal&&manager.permissions.includes("payments.review")&&!["credited","pending"].includes(row.status)?
        form("/api/admin/review",hidden("network",row.network)+hidden("tx",row.tx)+hidden("index",row.event_index)+
        input("note",["复核说明","Review notes"])+submit("仅记录复核，不入账","Record review only, no credit"),"data-refresh"):"")+"</article>");
  return {...page(["链上入账","On-chain transfers"],filters+(rows.join("")||words("暂无记录","No records"))+pager(url,n,total)),admin:true};
}

const decisions={redeliver:["订单从新交付","Redelivery required"],refund:["全额退款","Full refund"],reject:["驳回","Rejected"],handled:["质保已处理","Warranty handled"]};
const resolution={confirmed:["买家确认放款","Buyer confirmed"],timeout:["验收到期放款","Auto release"],refund:decisions.refund};
const kindsOfCase={refund:["申请退款","Refund request"],complaint:["投诉","Complaint"]};
const phases={overdue:["交付逾期","Overdue"],review:["验收期","Acceptance"],warranty:["质保期","Warranty"]};
function progress(o) {
  if(o.hold) return ["售后处理中","Under review"];
  if(o.result) return resolution[o.result];
  if(o.submitted) return o.review_until>now()?["待买家验收","Awaiting acceptance"]:["验收结束，等待结算","Awaiting settlement"];
  return o.cycle?decisions.redeliver:states.paid;
}
function orderTone(o) {
  if(o.state!=="paid") return o.state;
  if(o.hold) return "review";
  if(o.result) return o.result;
  if(o.submitted) return o.review_until>now()?"accept":"settling";
  return "paid";
}
function caseStatus(c, detail=false) {
  const row=detail?fact:line;
  return '<div class="case-summary"><span>'+words(...phases[c.phase])+" · "+words(...kindsOfCase[c.kind])+"</span>"+
    '<strong class="state-tag" data-tone="'+(c.decision||"review")+'">'+words(...(decisions[c.decision]??["待裁决","Pending"]))+"</strong></div>"+
    row("提交时间","Submitted",stamp(c.opened))+row("理由","Reason",c.reason,"narrative")+
    (c.decided?row("裁决时间","Decided",stamp(c.decided))+row("处理说明","Decision",c.note,"narrative"):"");
}
async function fulfillmentPanel(db,o,buyer) {
  const {results}=await db.prepare("SELECT * FROM disputes WHERE order_id=? ORDER BY id DESC").bind(o.id).all();
  const id=hidden("id",o.id)+hidden("cycle",o.cycle);
  let html="<h2>"+words("交付与验收","Delivery and acceptance")+"</h2>";
  if(o.due) html+=fact("约定交付截止","Deliver by",stamp(o.due));
  if(o.submitted) html+=fact("交付时间","Delivered",stamp(o.submitted))+fact("完工说明与凭证","Proof of completion",o.proof,"narrative")+
    fact("验收截止","Review by",stamp(o.review_until));
  if(o.submitted && !o.result && !o.hold && o.review_until>now()) {
    html+=countdown(o.review_until,"24 小时验收 · 自动放款剩余","24-hour review · Auto release in")+
      words("验收期间如有争议，暂停放款。","An open case pauses release.");
    if(!buyer) html+="<p>"+words("等待买家验收，未发生争议时到期自动放款。","Awaiting buyer acceptance. Undisputed orders release automatically at expiry.")+"</p>";
  }
  if(o.result) {
    html+=fact("结算时间","Settled",stamp(o.posted))+fact(o.result==="refund"?"买家退款":"商家净额",
      o.result==="refund"?"Refund":"Merchant net",money(o.credit)+" USDT")+
      '<a href="/my/balance">'+words("查看测试余额","Test balance")+'</a>';
    if(o.result!=="refund") {
      const end=o.posted+o.warranty_seconds;
      html+="<p>"+words(...(!o.warranty_seconds ? ["无质保","No warranty"] : end>now() ?
        ["质保中","Under warranty"] : ["质保已结束","Warranty ended"]))+"</p>";
      if(o.warranty_seconds) html+=fact("质保截止","Warranty ends",stamp(end));
    }
  }
  for(const c of results) html+="<article class=\"case-panel\"><h3>"+words("售后申请","Case")+" #"+c.id+"</h3>"+caseStatus(c,true)+"</article>";
  if(o.hold) return html+words("等待平台处理，期间不发生资金划转。","Awaiting platform review. No funds will move.");
  if(!o.result&&!o.submitted&&!buyer) html+=form("/api/orders/deliver",id+
    input("proof",["完工说明与交付凭证（请勿填写密码）","Completion and proof of delivery (no passwords)"])+
    submit("提交完工并开始 24 小时验收","Deliver and start 24-hour review"));
  if(!buyer) return html;
  if(!o.result&&o.review_until>now()) html+="<p>"+words("无待处理申请时，到期自动放款。确认后立即放款。","Funds release at expiry unless disputed. Confirmation releases immediately.")+"</p>"+
    form("/api/orders/confirm",id+submit("确认验收并立即放款","Accept and release now"),"data-release");
  let phase;
  if(o.result) {
    if(o.result!=="refund"&&o.posted+o.warranty_seconds>now()) phase="warranty";
  } else if(o.submitted) {
    if(o.review_until>now()) phase="review";
  } else if(o.due&&o.due<=now()) {
    phase="overdue";
    html+="<p>"+words("交付已超期，可以继续等待或申请退款。","Delivery overdue. Wait or request a refund.")+"</p>";
  }
  if(!phase||results.some(c=>c.phase===phase&&c.cycle===o.cycle)) return html;
  const warranty=phase==="warranty";
  return html+"<h2>"+words("售后申请","Open a case")+"</h2>"+form("/api/orders/dispute",id+
    (warranty?hidden("kind","complaint")+words("质保投诉不涉及赔付。","Warranty complaints do not change balances."):
      select("kind",["申请类型","Request"],kindsOfCase,""))+
    input("reason",["理由","Reason"])+contactFields("buyer",["本人联系方式","Your contact"])+
    contactFields("seller",["商家联系方式","Merchant contact"])+
    '<label>'+words("证明截图（选填，最多 10 张，每张 5 MB）","Optional screenshots (up to 10, 5 MB each)")+
    '<input type="file" multiple accept="image/png,image/jpeg,image/webp"></label><div class="previews" aria-live="polite"></div>'+submit("提交申请","Submit case"));
}

function pager(url,n,total,size=20) {
  const pages=Math.max(1,Math.ceil(total/size));
  const link=(p,label)=>{
    const q=new URLSearchParams(url.searchParams);
    q.set("page",p);
    return '<a href="?'+escape(q.toString())+'">'+words(...label)+'</a>';
  };
  return '<p>'+(n>1?link(n-1,["上一页","Previous"]):"")+" "+n+" / "+pages+" "+
    (n<pages?link(n+1,["下一页","Next"]):"")+"</p>";
}
const pageNumber=url=>Math.max(1,Math.min(1000000,parseInt(url.searchParams.get("page"),10)||1));
export async function casesPage({db,url}) {
  const search=(url.searchParams.get("q")||"").trim().slice(0,100);
  const status=url.searchParams.get("status")||"";
  const from=` FROM disputes c JOIN fulfillment o ON o.id=c.order_id LEFT JOIN returned_deliveries r ON r.case_id=c.id
    JOIN users b ON b.id=o.buyer JOIN users s ON s.id=o.seller
    WHERE (?1='' OR coalesce(c.decision,'pending')=?1) AND (?3='' OR c.id=?3)
    AND (?2='' OR c.id=?2 OR c.order_id=?2 OR instr(lower(b.email),lower(?2)) OR instr(lower(s.email),lower(?2))
      OR instr(lower(b.username),lower(?2)) OR instr(lower(s.username),lower(?2))
      OR upper(?2) IN (printf('U%05d',b.id),printf('U%05d',s.id),cast(b.id as text),cast(s.id as text)))`;
  const {total}=await db.prepare("SELECT count(*) total"+from).bind(status,search,url.searchParams.get("id")||"").first();
  const n=Math.min(pageNumber(url),Math.max(1,Math.ceil(total/20)));
  const {results}=await db.prepare(`SELECT c.*,o.due,o.payable_amount,o.terms,o.invitation_id,
    (SELECT matcher_contact FROM listing_matches WHERE id=o.match_id) matcher_contact,
    (SELECT matcher_id FROM listing_matches WHERE id=o.match_id) matcher_id,
    CASE WHEN c.phase!='overdue' THEN coalesce(r.proof,o.proof) END proof,
    CASE WHEN c.phase!='overdue' THEN coalesce(r.submitted,o.submitted) END submitted,
    coalesce(r.review_until,o.review_until) review_until,
    o.buyer,o.seller,b.username bn,b.email be,s.username sn,s.email se,
    (SELECT group_concat(slot) FROM evidence WHERE case_id=c.id AND part=0) slots`+
    from+" ORDER BY c.opened DESC,c.id DESC LIMIT 20 OFFSET ?4").bind(status,search,url.searchParams.get("id")||"",(n-1)*20).all();
  const filters='<form method="get">'+input("q",["申请号、订单号、UID、用户名或邮箱","Case, order, UID, name or email"],"search",{optional:true,value:search})+
    select("status",["状态","Status"],{pending:["待裁决","Pending"],...decisions},status,["全部","All"],false)+submit("查询","Search")+"</form>";
  const rows=results.map(c=>{
    const terms=JSON.parse(c.terms);
    const original=side=>c.invitation_id?terms[side+"Contact"]:
      c.matcher_id===c[side]?c.matcher_contact:[terms.channel,terms.contact].filter(Boolean).join(" · ");
    const actions=c.phase==="warranty"?{handled:decisions.handled}:{...(c.phase==="review"?{redeliver:decisions.redeliver}:{}),refund:decisions.refund,reject:["驳回申请","Reject"]};
    return '<article><h2><a href="?id='+c.id+'">'+words("仲裁","Case")+" #"+c.id+'</a> · '+words("订单","Order")+" #"+c.order_id+"</h2>"+caseStatus(c)+
      (c.phase==="warranty"?words("质保投诉不赔付，不改变原结算。","Warranty complaints do not change settlement or issue compensation."):"")+
      line("买家 UID","Buyer UID",uid(c.buyer))+line("买家用户名","Buyer username",c.bn||"—")+line("买家邮箱","Buyer email",c.be||"—")+line("买家联系方式","Buyer contact",c.buyer_contact)+
      line("商家 UID","Merchant UID",uid(c.seller))+line("商家用户名","Merchant username",c.sn||"—")+line("商家邮箱","Merchant email",c.se||"—")+line("商家联系方式","Merchant contact",c.seller_contact)+
      line("订单原留买家联系方式","Original buyer contact",original("buyer")||"—")+
      line("订单原留商家联系方式","Original merchant contact",original("seller")||"—")+
      line("实付","Paid",money(c.payable_amount)+" USDT")+
      line("交付截止","Delivery deadline",c.due?stamp(c.due):"—")+
      line("交付凭证","Delivery proof",c.proof||"—")+
      (c.submitted?line("交付时间","Submitted",stamp(c.submitted))+line("验收截止","Acceptance deadline",stamp(c.review_until)):"")+
      (c.slots?c.slots.split(",").map(slot=>'<a target="_blank" rel="noopener" href="/admin/evidence/'+c.id+'/'+slot+'">'+words("截图","Image")+" "+(Number(slot)+1)+"</a> ").join(""):"")+
      (c.decision?"":form("/api/admin/decide",hidden("id",c.id)+select("decision",["裁决","Decision"],actions,"")+
        input("note",["说明","Explanation"])+submit("提交裁决","Resolve"),"data-release"))+"</article>";
  });
  return {...page(["退款与投诉","Refunds and complaints"],filters+(rows.join("")||words("暂无记录","No records"))+pager(url,n,total)),admin:true};
}

export {money,stamp,pager,pageNumber};

export async function adminOrders({db,url},manager) {

  const statuses={...states,review:["待验收或结算","Acceptance"],hold:["争议中","Disputed"],...resolution};
  const [id,q,status,kind]=["id","q","status","kind"].map(k=>(url.searchParams.get(k)||"").trim().slice(0,120));
  const args=[id,q,status,kind];
  const from=` FROM (SELECT f.*,CASE WHEN invitation_id IS NOT NULL THEN 'escrow' ELSE json_extract(terms,'$.kind') END category,
    CASE WHEN hold IS NOT NULL THEN 'hold' WHEN result IS NOT NULL THEN result WHEN submitted IS NOT NULL THEN 'review' ELSE state END stage
    FROM fulfillment f) o JOIN users b ON b.id=o.buyer JOIN users s ON s.id=o.seller
    WHERE (?1='' OR o.id=?1) AND (?2='' OR instr(lower(b.username),lower(?2)) OR instr(lower(s.username),lower(?2))
    OR instr(lower(b.email),lower(?2)) OR instr(lower(s.email),lower(?2)) OR upper(?2) IN (printf('U%05d',b.id),printf('U%05d',s.id),cast(b.id as text),cast(s.id as text)))
    AND (?3='' OR stage=?3) AND (?4='' OR category=?4)`;
  const {total}=await db.prepare("SELECT count(*) total"+from).bind(...args).first();
  const n=Math.min(pageNumber(url),Math.max(1,Math.ceil(total/20)));
  const {results}=await db.prepare(`SELECT o.*,(SELECT listing_id FROM listing_matches WHERE id=o.match_id) listing_id,b.username bn,s.username sn,b.email be,s.email se,
    (SELECT tx FROM chain_events WHERE order_id=o.id AND status='credited') hash`+from+
    " ORDER BY o.created_at DESC,o.id DESC LIMIT 20 OFFSET ?5").bind(...args,(n-1)*20).all();
  let html='<form method="get">'+input("id",["订单编号","Order ID"],"search",{optional:true,value:id})+
    input("q",["UID、用户名或邮箱","UID, name or email"],"search",{optional:true,value:q})+
    select("kind",["类型","Type"],types,kind,["全部","All"],false)+select("status",["状态","Status"],statuses,status,["全部","All"],false)+submit("查询","Search")+"</form>";
  for(const o of results) {
    html+='<article><h2><a href="?id='+o.id+'">#'+o.id+' · '+words(...types[o.category])+'</a> · '+words(...statuses[o.stage])+'</h2>'+
      "<p>"+words("发布类型","Listing type")+" · "+words(...types[o.category])+"</p>"+
      line("关联发布订单号","Listing ID",o.listing_id?"#"+o.listing_id:"—")+
      line("创建","Created",stamp(o.created_at))+line("买家 UID","Buyer UID",uid(o.buyer))+line("买家用户名","Buyer username",o.bn||"—")+line("买家邮箱","Buyer email",o.be||"—")+
      line("商家 UID","Merchant UID",uid(o.seller))+line("商家用户名","Merchant username",o.sn||"—")+line("商家邮箱","Merchant email",o.se||"—")+line("本金 / 费用","Principal / fee",money(o.principal)+" / "+money(o.fee)+" USDT");
    if(id){
      html+=fieldRow("平台优惠承担方","Discount payer",o.discount_payer==="seller"?words("商家","Merchant"):words("平台","Platform"));
      html+=line("交易","Transaction",JSON.parse(o.terms).title||"—")+line("应付","Due",money(o.payable_amount??o.original_amount)+" USDT")+
        line("付款网络","Network",o.network||"—")+line("交易哈希","Transaction hash",o.hash||"—");
      for(const [field,zh,en] of [["deadline","付款截止","Payment deadline"],["paid_at","核销","Credited"],["due","交付截止","Delivery due"],["submitted","交付","Delivered"],["review_until","验收截止","Review deadline"],["posted","结算","Settled"]])
        if(o[field]) html+=line(zh,en,stamp(o[field]));
      const drill=stagingHost(url) && o.state==="pay" && o.network==="BEP20" && JSON.parse(o.terms).title===sampleTitle && o.category==="sell-account";
      const armed=drill && await db.prepare("SELECT 1 FROM staging_corrections WHERE order_id=?").bind(o.id).first();
      if(armed) html+='<p class="notice">'+words("已启用预发补单验收。付款后等待最终确认，勿再次付款。","Staging correction enabled. After sending, wait for finality and do not resend.")+
        ' <a href="/admin/payments?status=manual">'+words("查看待补单流水","View manual receipts")+'</a></p>';
      else if(drill && manager.owner && manager.permissions.includes("payments.correct") && o.deadline>now()+300 && !o.price_version)
        html+='<h3>'+words("仅此订单 · BSC Testnet","This order only · BSC Testnet")+'</h3>'+
          words("仅在尚未转账时启用。启用后禁止改价，到账需人工核销。","Enable before payment only. Repricing will be locked and manual approval required.")+
          form("/api/admin/staging-correction",hidden("expectedAdmin",manager.uid)+hidden("id",o.id)+hidden("micros",o.payable_amount)+
          input("confirm",["输入 B16-MANUAL 确认","Type B16-MANUAL to confirm"])+submit("启用预发补单验收","Enable staging correction"),"data-release data-refresh");
      if(!armed && manager.permissions.includes("orders.reprice")) {
        if(await db.prepare("SELECT 1 FROM repriceable WHERE id=?").bind(o.id).first()) {
          html+='<h3>'+words("订单改价","Reprice order")+'</h3><p>'+words("费用承担方","Fee payer")+" · "+words(...roles[o.payer])+'</p>'+
            form("/api/admin/reprice",hidden("id",o.id)+hidden("state",o.state)+hidden("version",o.price_version)+
              input("principal",["本金（USDT）","Principal (USDT)"],"text",{value:money(o.principal)})+
              input("fee",["费用（USDT）","Fee (USDT)"],"text",{value:money(o.fee)})+
              input("reason",["改价原因（必填）","Reason (required)"])+
              '<p>'+words("保留承担方与原付款截止时间。待付款订单将生成新付款金额，旧金额不可再使用。","Fee payer and deadline stay unchanged. A new payment amount replaces any previous one.")+'</p>'+
              submit("确认改价","Confirm changes"),"data-sensitive data-refresh");
        } else html+='<p>'+words("当前状态不可改价，或付款数据需核对。","Pricing locked. Check order and payment status.")+'</p>';
        const history=await db.prepare("SELECT * FROM order_price_changes WHERE order_id=? ORDER BY version DESC LIMIT 20").bind(o.id).all();
        for(const row of history.results){
          html+='<section><h3>'+words("改价记录","Price change")+' · V'+row.version+'</h3>'+
            line("操作","Changed",uid(row.admin_id,"A")+" · "+stamp(row.changed_at))+
            line("本金","Principal",money(row.old_principal)+" → "+money(row.principal)+" USDT")+
            line("费用","Fee",money(row.old_fee)+" → "+money(row.fee)+" USDT")+
            (row.retired_amount?line("原付款金额（已作废）","Voided payment",money(row.retired_amount)+" USDT"):"")+
            line("原因","Reason",row.reason)+'</section>';
        }
      }
      if(o.proof) html+=line("完工凭证","Proof",o.proof);
      const cases=await db.prepare("SELECT * FROM disputes WHERE order_id=? ORDER BY opened DESC,id DESC").bind(o.id).all();
      for(const c of cases.results) html+="<section>"+caseStatus(c)+(manager.permissions.includes("disputes.manage")?
        '<a href="/admin/disputes?id='+c.id+'">'+words("查看仲裁","View case")+'</a>':"")+"</section>";
    }
    html+="</article>";
  }
  return {...page(["交易订单","Orders"],html+(total?"":words("暂无记录","No records"))+pager(url,n,total)),admin:true};
}

export async function escrowPage({db,url,launch={}},user,overview) {
  const cursor=url.searchParams.get("invites");
  const list=await invitations(db,user,cursor?listingId(cursor):null,
    {role:"",status:"",q:"",query:""},url.pathname,launch);
  const intro=overview?words("双方确认条款后付款，凭证验收后放款。","Agree on terms before payment. Release follows acceptance."):
    '<a href="/my">← '+words("个人中心","My account")+'</a>';
  const config=await parameters(db);
  const rules='<aside><h2>'+words("费用规则","Fees and deadlines")+'</h2><dl>'+
    [["担保费率","Escrow fee",config.escrow_rate/100+"%"],["最低担保费","Minimum fee",units(config.escrow_fee)+" USDT"],
      ["邀请确认","Invitation",words("60 分钟","60 min")],["付款时限","Payment",words("45 分钟","45 min")]]
      .map(([zh,en,value])=>'<dt>'+words(zh,en)+'</dt><dd>'+value+'</dd>').join("")+'</dl></aside>';
  return page(overview?["担保交易","Escrow"]:["担保邀请","Invitations"],
    '<div class="between detail-meta">'+intro+(launch.orders===false?"":'<a class="btn primary" href="/escrow?new=1">+ '+words("发起担保","New escrow")+'</a>')+'</div>'+
    '<div class="listing-detail escrow"><section id="invites">'+
    (overview?'<h2>'+words("我的担保订单与邀请","My escrow orders and invitations")+'</h2>':"")+
    (list||words("暂无担保订单或邀请。","No escrow orders or invitations yet."))+'</section>'+rules+'</div>');
}

export async function personalCases({db,url},user) {
  const from=" FROM disputes d JOIN fulfillment o ON o.id=d.order_id WHERE o.buyer=? OR o.seller=?";
  const {total}=await db.prepare("SELECT count(*) total"+from).bind(user.id,user.id).first();
  const n=Math.min(pageNumber(url),Math.max(1,Math.ceil(total/20)));
  const {results}=await db.prepare("SELECT d.*,o.state,o.hold,o.result,o.submitted,o.review_until"+from+" ORDER BY d.opened DESC,d.id DESC LIMIT 20 OFFSET ?")
    .bind(user.id,user.id,(n-1)*20).all();
  return page(["售后记录","My cases"],'<a href="/my">← '+words("个人中心","My account")+'</a><div class="case-list">'+
    (results.map(c=>'<article class="trade"><div class="between"><h2>'+words("申请","Case")+' #'+c.id+'</h2>'+
       '<strong class="state-tag" data-tone="'+orderTone(c)+'">'+words(...(c.state==="paid"?progress(c):states[c.state]))+
      '</strong></div>'+caseStatus(c,true)+orderLink(c.order_id)+'</article>').join("")||'<p>'+words("暂无售后记录","No cases yet")+'</p>')+
    pager(url,n,total)+'</div>');
}

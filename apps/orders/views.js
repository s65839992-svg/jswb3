import { escape, form, hidden, input, submit, words } from "../ui/layout.js";
import { select } from "../listings/views.js";
import { choices, labels } from "../listings/schema.js";
import { randomToken } from "../worker/auth/crypto.js";
import { now, requireCondition, uid } from "../worker/auth/http.js";
import { currentUser } from "../worker/auth/users.js";
import { configurations, displayAddress } from "./chain.js";

const roles = {buyer:["买家","Buyer"], seller:["商家","Seller"]};
const services = {app:["APP 交易","App sale"],service:["APP 代上架","Publishing"],account:["开发者账户交易","Developer account"]};
const platforms = {apple:["App Store","App Store"],google:["Google Play","Google Play"],other:["其他","Other"]};
const states = {
  ready:["等待买家选择网络","Awaiting network selection"],
  pay:["待付款","Awaiting payment"], pending:["待链上确认","Awaiting finality"],
  paid:["已核销，待交付","Paid, awaiting delivery"], closed:["超时关闭","Closed"],
  cancelled:["已取消","Cancelled"],
};
const stamp = value => new Date(value*1000).toISOString().slice(0,19).replace("T"," ")+" UTC";
function money(value) {
  const digits = String(value).padStart(7,"0");
  return digits.slice(0,-6)+"."+digits.slice(-6).replace(/0+$/,"").padEnd(2,"0");
}
const page = (title,content) => ({title,heading:title,content});
const line = (zh,en,value) => "<p>"+words(zh,en)+" · "+escape(value)+"</p>";

export function invitationPage(user) {
  return page(["发起担保交易","Invite to escrow"],form("/api/orders/invite",
    hidden("submission",randomToken(16)) +
    select("role",["我的角色","My role"],roles,"buyer") +
    input("buyer",["买家邮箱","Buyer email"],"email",{value:user.email}) +
    input("seller",["商家邮箱","Seller email"],"email") +
    input("buyerContact",["买家联系方式","Buyer contact"]) +
    input("sellerContact",["商家联系方式","Seller contact"]) +
    select("kind",["服务类型","Service"],services) +
    select("platform",["平台","Platform"],platforms) +
    input("amount",["担保本金（测试 USDT）","Principal (test USDT)"]) +
    select("payer",labels.payer,choices("","payer")) +
    input("delivery",["交付期限","Delivery deadline"]) +
    input("conditions",["担保条款","Escrow terms"]) +
    select("warranty",labels.warranty,choices("","warranty"),"no") +
    '<div data-warranty-days hidden>'+input("warrantyDays",labels.warrantyDays,"text",{optional:true})+'</div>'+
    "<p>"+words("担保费为本金的 3%，最低 30 测试 USDT。邀请发出后条款固定，60 分钟内有效。",
    "Fee is 3%, minimum 30 test USDT. Terms are fixed for this 60-minute invitation.")+"</p>"+
    submit("发送邀请","Send invitation"),"data-listing-form data-invite"));
}

function invitationDetails(terms) {
  return "<p>"+words(...services[terms.kind])+" · "+words(...platforms[terms.platform])+"</p>"+
    line("买家","Buyer",terms.buyer+" · "+terms.buyerContact)+
    line("商家","Seller",terms.seller+" · "+terms.sellerContact)+
    line("担保本金","Principal",terms.amount+" USDT")+
    "<p>"+words(...labels.payer)+" · "+words(...roles[terms.payer])+"</p>"+
    line("交付期限","Delivery deadline",terms.delivery)+line("担保条款","Terms",terms.conditions)+
    line("质保天数","Warranty days",terms.warrantyDays);
}

export async function invitations(db,user,before) {
  const {results} = await db.prepare(`
    SELECT i.*,o.id AS order_id FROM invitations i LEFT JOIN orders o ON o.invitation_id=i.id
    WHERE ?1 IN (creator,recipient) AND (?2 IS NULL OR i.id<?2) ORDER BY i.id DESC LIMIT 21
  `).bind(user.id,before).all();
  const items = results.slice(0,20).map(item=>{
    const until = item.created_at+3600;
    let action = words("等待对方确认","Awaiting acceptance");
    if (item.order_id) action = orderLink(item.order_id);
    else if (now()>=until) action = words("邀请已超时关闭","Invitation expired");
    else if (item.recipient===user.id) action = form("/api/orders/accept",
      hidden("id",item.id)+submit("确认上述条款","Accept these terms"));
    return "<article><h2>"+words("担保邀请","Invitation")+" #"+item.id+"</h2>"+
      invitationDetails(JSON.parse(item.terms))+line("邀请截止","Expires",stamp(until))+action+"</article>";
  });
  if (results.length>20) items.push('<a href="/my/orders?invites='+results[19].id+'">'+words("更早邀请","Older invitations")+"</a>");
  return items.join("");
}

export function orderLink(id) {
  return '<p><a href="/orders/'+id+'">'+words("查看订单与付款状态","Order and payment status")+" #"+id+"</a></p>";
}

export async function orderPage(context,id) {
  const user = await currentUser(context);
  requireCondition(user,401,"login_required");
  const order = await context.db.prepare(`
    SELECT o.*,i.created_at AS invited_at,u.email FROM orders o LEFT JOIN invitations i ON i.id=o.invitation_id JOIN users u ON u.id=CASE WHEN o.buyer=?1 THEN o.seller ELSE o.buyer END
    WHERE o.id=?2 AND ?1 IN (o.buyer,o.seller)
  `).bind(user.id,id).first();
  requireCondition(order,404,"not_found");
  const terms = JSON.parse(order.terms);
  const buyer = user.id===order.buyer;
  const due = order.state==="pay" && now()>=order.deadline;
  let content = "<p>"+words(...(due?["已到期，等待扫链核对","Expired, checking chain coverage"]:states[order.state]))+"</p>"+
    line("发布时间","Published",stamp(terms.published??order.invited_at??order.created_at))+
    line("订单创建","Created",stamp(order.created_at))+line("对方邮箱","Counterparty",order.email);
  if (order.invitation_id) content += invitationDetails(terms);
  else {
    content += "<h2>"+escape(terms.title)+"</h2>";
    for (const [key,value] of Object.entries(terms.details)) {
      const options = choices(terms.kind,key);
      const values = Array.isArray(value)?value:[value];
      content += "<p>"+words(...labels[key])+" · "+values.map(v=>options?.[v]?words(...options[v]):escape(v)).join(", ")+"</p>";
    }
    content += line("发布联系方式","Listing contact",terms.channel+" · "+terms.contact);
  }
  content += line("本金","Principal",money(order.principal))+
    line("担保费","Escrow fee",money(order.fee)+" ("+order.rate_percent+"%)")+
    "<p>"+words(...labels.payer)+" · "+words(...roles[order.payer])+"</p>"+
    line("基准金额","Original amount",money(order.original_amount)+" USDT");
  if (order.state==="ready" && buyer) {
    const configs = configurations(context.env);
    content += "<p>"+words("仅限测试网。选择网络后生成固定金额并开始 45 分钟付款计时。",
      "Testnet only. Selecting a network fixes the amount and starts a 45-minute window.")+"</p>";
    if (!configs.length) content += words("测试网配置待补齐","Testnet configuration pending");
    for (const {network} of configs) {
      const label = network==="TRC20"?"TRC20 · Nile":"BEP20 · BSC Testnet";
      content += form("/api/orders/reserve",hidden("id",id)+hidden("network",network)+submit(label,label));
    }
  }
  if (order.network) {
    content += line("网络","Network",order.network==="TRC20"?"TRC20 · Nile":"BEP20 · BSC Testnet")+
      line("平台优惠","Platform discount",money(order.coupon_discount))+
      line("应付测试 USDT","Test USDT due",money(order.payable_amount))+
      line("付款截止","Payment deadline",stamp(order.deadline));
    if (buyer && order.state==="pay" && !due) {
      content += line("测试代币合约","Test token contract",await displayAddress(order.network,order.token))+
        line("测试收款地址","Test recipient",await displayAddress(order.network,order.address))+
        "<strong>"+words("请严格按应付金额转账，金额不符无法自动入账。","Send the exact amount for automatic credit.")+"</strong>";
    }
  }
  content += order.paid_at?line("付款时间","Paid at",stamp(order.paid_at)):words("未支付","Unpaid");
  return page(["订单 #"+id,"Order #"+id],content);
}

export async function ledger({db,url}) {
  const status = url.searchParams.get("status") || "";
  const offset = Math.max(0,parseInt(url.searchParams.get("offset"),10)||0);
  const {results} = await db.prepare(`
    SELECT e.*,u.id AS buyer,u.username,u.email FROM chain_events e LEFT JOIN orders o ON o.id=e.order_id
    LEFT JOIN users u ON u.id=o.buyer WHERE ?1='' OR e.status=?1
    ORDER BY block_time DESC,tx,event_index LIMIT 51 OFFSET ?2
  `).bind(status,offset).all();
  const names = {credited:["已核销","Credited"],pending:["待确认","Pending"],late:["迟付","Late"],
    duplicate:["重复付款","Duplicate"],early:["提前付款","Early"],unassigned:["金额不符或归属不明","Unassigned or wrong amount"]};
  const filters = '<form method="get">'+select("status",["核销状态","Status"],names,status,["全部","All"],false)+submit("查询","Filter")+'</form>';
  const rows = results.slice(0,50).map(row=>"<article>"+words(...names[row.status])+
    line("入账时间","Transfer time",stamp(row.block_time))+
    line("网络与交易","Network and transaction",row.network+" · "+row.tx+" #"+row.event_index)+
    line("金额（代币最小单位）","Amount (token units)",row.amount)+
    line("订单","Order",row.order_id??"—")+
    (row.buyer?line("买家","Buyer",[uid(row.buyer),row.username,row.email].join(" · ")):"")+"</article>");
  if (results.length>50) rows.push('<a href="?status='+encodeURIComponent(status)+'&amp;offset='+(offset+50)+'">'+words("下一页","Next")+"</a>");
  return {...page(["链上入账","On-chain transfers"],filters+rows.join("")),admin:true};
}

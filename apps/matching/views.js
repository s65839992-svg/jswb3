import { tradePager } from "../orders/filters.js";
import { select } from "../listings/views.js";
import { orderLink, detailFields, countdown } from "../orders/views.js";
import { escape, form, hidden, input, submit, words } from "../ui/layout.js";

export function matchControl(item, user,policy) {
  if (item.status !== "open" || user?.id === item.owner_id) return "";
  if (!user) {
    return '<p><a href="/login?next=/listings/' + item.id + '">' + words("登录后匹配", "Sign in to match") + "</a></p>";
  }
  if (!user.email) return '<p><a href="/my">' + words("先绑定邮箱", "Bind your email first") + "</a></p>";
  return (policy.market_discount?"<p>"+words("商家结算时扣除平台优惠，最低结算为零。","Discount deducted from merchant proceeds, down to zero.")+"</p>":"")+
    form("/api/matches/start", hidden("id", item.id)+hidden("revision",policy.revision) +
    select("contactType",["联系方式类型","Contact type"],Object.fromEntries(["Telegram","WhatsApp","Wechat","QQ"].map(v=>[v,[v,v]])),"")+input("contact",["联系方式（必填）","Contact (required)"]) + (item.role === "buyer" ? submit("商家拍下需求","Accept request") : submit("买家拍下商品","Buy listing")),"data-match");
}

export function matchPage(item,user,launch) {
  const heading = ["匹配 #"+item.id,"Match #"+item.id];
  return { title:heading, heading, content:`<a href="/my/orders">← ${words("我的订单","My orders")}</a>
    <div class="listing-detail"><section>${matchCard(item,user,true,launch)}</section>
    <aside><h2>${words("交易概览","Trade overview")}</h2>
    ${words("挂单编号","Listing")} #${item.listing_id}
    ${detailFields(item.kind,JSON.parse(item.details))}</aside></div>` };
}

function matchCard(item, user, detail=false,launch={}) {
  const ownsListing = user.id === item.owner_id;
  const demand = item.quote_deadline != null;
  const active = item.expired_at == null && item.cancelled_at == null;
  const canCancel = active && (!item.deadline || item.deadline>Date.now()/1000) && demand && ownsListing && item.paid_at == null && item.payment_evidence_at == null;
  const buyer = demand === ownsListing;
  let state = ["已匹配", "Matched"];
  if (item.order_state==="closed") state = ["付款超时","Payment expired"];
  else if (item.hold) state=["售后处理中","Under review"];
  else if (item.result) state=item.result==="refund"?["已退款","Refunded"]:["已放款","Released"];
  else if (item.submitted) state=["等待验收","Awaiting acceptance"];
  else if(item.cycle) state=["订单从新交付","Redelivery required"];
  else if (item.paid_at) state = ["待交付","Awaiting delivery"];
  else if (item.expired_at) state = ["报价已超时", "Quote expired"];
  else if (item.cancelled_at) state = ["已取消", "Cancelled"];
  else if (item.manual_receipt) state=["等待人工补单，请勿重复支付","Manual correction pending. Do not pay again."];
  else if (item.order_state==="pending") state=["待链上确认，请勿重复支付","Confirming, do not pay again"];
  else if (item.deadline && item.deadline<=Date.now()/1000) state=["付款已到期，等待核对","Payment window ended, checking"];
  else if (item.order_state==="ready") state=["等待买家选择网络","Awaiting network selection"];
  else if (item.order_state==="pay") state=["待付款","Awaiting payment"];
  else if (item.confirmed_at) state = ["报价已确认", "Quote confirmed"];
  else if (demand && item.quote_revision) state = ["等待商家确认", "Awaiting seller confirmation"];
  else if (demand) state = ["等待买家报价", "Awaiting buyer quote"];

  const quote=item.quote_cents==null ? item.quote_usdt : item.quote_cents/100;
  const controls = item.order_id ? [orderLink(item.order_id)] : [];
  const id = hidden("id", item.id);
  if (launch.orders!==false && !item.order_id && active && buyer && (!demand || item.confirmed_at) && !item.payment_evidence_at && !item.paid_at) {
    controls.push(form("/api/orders/resume",id+submit("生成订单","Create order")));
  }
  if (launch.quotes!==false && active && demand && !item.confirmed_at) {
    if (ownsListing) {
      controls.push(form("/api/matches/quote", id +
        `<label>${words("协商价（USDT，最多两位小数）","Agreed price (USDT, up to two decimals)")}<input name="price" type="number" required min="0.01" max="999999999.99" step="0.01" value="${escape(quote??"")}"></label>` +
        (item.quote_revision ? submit("修改报价","Update quote") : submit("提交报价", "Submit quote"))));
    } else if (item.quote_revision) {
      controls.push(form("/api/matches/confirm", id + hidden("revision", item.quote_revision) +
        submit("确认当前报价", "Confirm current quote")));
    }
  }
  if(launch.orders!==false && canCancel && item.confirmed_at && item.order_id && ["ready","pay"].includes(item.order_state))
    controls.push('<a class="btn primary" href="/orders/'+item.order_id+'">'+words("去付款","Pay now")+'</a>');
  if (canCancel) controls.push(form("/api/matches/cancel", id + submit("取消求购并下架", "Cancel and unlist request")));
  const deadline = active && demand && !item.confirmed_at
    ? "<p>" + words("报价截止", "Quote deadline") + " · " + timestamp(item.quote_deadline) + "</p>" + countdown(item.quote_deadline,"报价剩余","Quote time left") : "";
  return `<article class="trade"><div class="between"><h2>${escape(item.title)}</h2>
    ${detail ? "" : `<a class="btn" href="/my/orders?match=${item.id}">${words("查看匹配","View match")}</a>`}</div>
    <p>${words("匹配号","Match")} #${item.id} · ${buyer ? words("买家", "Buyer") : words("商家", "Seller")} · <strong class="phase">${words(...state)}</strong></p>
    <div class="facts">
    <p>${words("挂单发布", "Listing published")} · ${timestamp(item.published_at)}</p>
    <p>${words("匹配时间", "Matched at")} · ${timestamp(item.created_at)}</p>
    ${item.ordered_at ? "<p>"+words("订单创建","Order created")+" · "+timestamp(item.ordered_at)+"</p>" : ""}
    <p>${words("付款时间", "Payment time")} · ${item.paid_at ? timestamp(item.paid_at) : item.order_state==="pending" ? words("待链上确认","Awaiting finality") : words("未支付", "Unpaid")}</p>
    <p>${words("对方邮箱", "Other party's email")} · ${escape(item.contact_email || "—")}</p>
    ${item.contact ? "<p>" + words("对方联系方式", "Other party's contact") + " · " + (item.contact_channel ? escape(item.contact_channel) + " · " : "") + escape(item.contact) + "</p>" : ""}
    </div>
    ${quote ? "<p>" + words("协商价", "Agreed price") + " · " + quote + " USDT · V" + item.quote_revision + "</p>" : ""}
    ${deadline}${controls.join("")}</article>`;
}

function timestamp(seconds) {
  const iso = new Date(seconds * 1000).toISOString();
  return '<time datetime="' + iso + '">' + iso.slice(0, 16).replace("T", " ") + " UTC</time>";
}

export function ordersPage(items, user, invitations, filters,launch={}) {
  const pagination = tradePager("/my/orders","matches",filters.offset,items[0]?.filtered_total || 0,filters.query);
  return {
    title: ["我的订单", "My orders"],
    heading: ["我的订单", "My orders"],
    content: `<nav class="trade-tabs">
      <a aria-current="${filters.invites}" href="?tab=invites&amp;${escape(filters.query)}">${words("担保邀请","Invitations")}</a>
      <a aria-current="${!filters.invites}" href="?tab=matches&amp;${escape(filters.query)}">${words("挂单交易","Marketplace trades")}</a>
    </nav>`+filters.form.replace(">",">"+hidden("tab",filters.invites?"invites":"matches"))+
      (filters.invites?'<section id="invites">'+(launch.orders===false?"":'<a class="btn primary" href="/escrow?new=1">+ '+words("发起担保","New escrow")+'</a>')+
        (invitations||words("暂无邀请","No invitations"))+'</section>':
        '<section>'+(items.map(item=>matchCard(item,user,false,launch)).join("")||words("暂无匹配记录。","No matches yet."))+pagination+'</section>'),
  };
}

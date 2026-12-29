import { card } from "./card.js";
import { escape, form, hidden, input, submit, words } from "../ui/layout.js";
import { randomToken } from "../worker/auth/crypto.js";
import { choices, contactLink, fields, isBuyer, kinds, labels, multiples, statuses } from "./schema.js";

const titles = {
  market: ["APP 应用市场", "App Marketplace"], demand: ["需求大厅", "Requests"],
  mine: ["我的发布", "My listings"], admin: ["发布管理", "Listing management"],
  publish: ["发布中心", "Publish"],
};

const page = (name, content) => ({ title: titles[name], heading: titles[name], content, admin: name === "admin" });

function option(id, labels, selected = false) {
  const [zh,en] = labels;
  return `<option value="${escape(id)}" data-zh="${escape(zh)}" data-en="${escape(en)}"${selected ? " selected" : ""}>${escape(zh)}</option>`;
}

export function select(name, label, options, selected, prompt = ["请选择", "Choose an option"], required = true) {
  const items = Object.entries(options).map(([id, label]) => option(id,label,id===selected)).join("");
  return `<label>${words(...label)}<select name="${name}"${required ? " required" : ""}>${option("",prompt,!selected)}${items}</select></label>`;
}

function checkboxGroup(name, label, options) {
  const regionButtons = name !== "regions" ? "" : [
    ["all","全选","Select all"], ["invert","反选","Invert selection"], ["none","清空","Clear"],
  ].map(([action,zh,en]) => `<button type="button" data-selection="${action}">${words(zh,en)}</button>`).join(" ");
  const entries = Object.entries(options).map(([id,label]) =>
    `<label><input type="checkbox" name="${name}" value="${id}"> ${words(...label)}</label>`).join("");
  return `<fieldset data-multiple="${name}"><legend>${words(...label)} · <span data-selected-count aria-live="polite">0</span></legend>
    ${name === "custom" ? words("可不选。更换 H5 链接与原生包上架最多选择一项。","Optional. Choose either H5 URL changes or native publishing, or neither.") : ""}
    ${name==="regions"?'<label class="region-search">'+words("搜索国家或地区（中文、英文或地区代码）","Find a country or region by name or code")+'<input type="search" data-country-search autocomplete="off"></label><small data-matches role="status"></small>':""}
    ${regionButtons}<div class="listing-options">${entries}</div></fieldset>`;
}

const opposite = {
  "sell-app": "buy-app", service: "buy-app", "sell-account": "buy-account",
  "buy-app": "sell-app", "buy-account": "sell-account",
};

function publishField(kind, name) {
  const options = choices(kind, name);
  if (multiples.has(name)) return checkboxGroup(name, labels[name], options);
  if (options) return select(name, labels[name], options, name === "warranty" ? "no" : "");
  const decimal = ["price","min","max"].includes(name) && !["sell-app","buy-app","buy-account"].includes(kind);
  const pattern = decimal ? "(?:[1-9][0-9]{0,8}(?:[.][0-9]{1,2})?|0[.](?:[1-9][0-9]?|0[1-9]))" : "[1-9][0-9]{0,8}";
  const hint = decimal ? words("正数，最多两位小数","Positive, up to two decimals") : words("正整数","Positive integer");
  const warranty = name === "warrantyDays";
  return `<label${warranty ? " data-warranty-days hidden" : ""}>${words(...labels[name])}
    <input name="${name}" inputmode="${decimal ? "decimal" : "numeric"}" pattern="${pattern}" ${warranty ? "disabled" : "required"}>
    <small>${hint}</small></label>`;
}

export function publishPage(kind,config,launch={accounts:true,orders:true}) {
  const fee=config.escrow_fee/1000000;
  if (!kind) {
    const cards = [...Object.entries(kinds), ["escrow", ["担保交易","Escrow"]]]
      .filter(([id])=>id==="escrow"?launch.orders:launch.accounts||!id.endsWith("-account")).map(([id,label]) =>
      `<a class="tile" href="${id === "escrow" ? "/escrow?new=1" : "/publish?kind="+id}">
        <strong>${words(...label)}</strong><small>${id === "escrow" ? words("发起担保交易","Start escrow") : words("填写发布信息","Enter listing details")} →</small></a>`).join("");
    return page("publish", `<div class="between"><p>${!launch.orders?words("选择发布类型。","Choose a listing type."):words("选择发布类型或发起担保交易。","Choose a listing type or start escrow.")}</p>
      <a class="btn" href="/my/listings">${words("我的发布","My listings")}</a></div><div class="shelf">${cards}</div>`);
  }
  const target = opposite[kind];
  const title = kind === "sell-app" ? ["应用名称","App name"] : labels.title;
  const role = isBuyer(kind) ? words("我是买家。商家请发布","I am buying. To sell, choose") : words("我是商家。买家请发布","I am selling. To buy, choose");
  const names = fields(kind);
  const terms = ["price","min","max","days","hours","payer","warranty","warrantyDays"];
  const group = trade => names.filter(name => terms.includes(name) === trade).map(name => publishField(kind,name)).join("");
  const controls = `${hidden("kind",kind)}${hidden("submission",randomToken(16))}
    <div class="notice">${role} <a href="/publish?kind=${target}">${words(...kinds[target])} →</a></div>
    <p>${words("挂单交易发布最低金额","Minimum listing price or budget")} · ${config.market_min/1000000} USDT</p>
    ${config.market_discount?words("商家结算时扣除平台优惠，最低结算为零。","Discount deducted from merchant proceeds, down to zero."):""}
    <div class="pairs"><label>${words(...title)}<input name="title" maxlength="80" required pattern=".*\\S.*"></label>${group(false)}</div>
    ${launch.stage==="S1"?`<h2>${words("展示信息","Listing information")}</h2>
    <p>${words("发布仅供展示，不会生成订单或收取费用。","Publishing displays your listing only. No order is created or fee charged.")}</p>`:`<h2 class="rule-title">${words("交付与担保","Delivery and escrow")} <button type="button" class="rule-toggle" aria-expanded="false" aria-controls="trade-rules" aria-label="担保交易说明 / Escrow rules">!</button></h2>
    <section id="trade-rules" hidden>
      <h3>${words("挂单交易与独立担保","Marketplace and standalone escrow")}</h3>
      <p>${words("商品与求购按成交价收取 "+config.market_rate/100+"% 担保费，由所选一方承担。独立担保按本金的 "+config.escrow_rate/100+"% 收取，最低 "+fee+" USDT。","Marketplace trades charge "+config.market_rate/100+"% to the selected party. Standalone escrow charges "+config.escrow_rate/100+"%, with a "+fee+" USDT minimum.")}</p>
      <p>${words("求购报价和确认共用 45 分钟。独立担保邀请 60 分钟内有效。商品生成付款信息、求购确认或担保接受后，买家有 45 分钟付款。请按页面金额支付，切换网络不延时。","Requests share 45 minutes for quoting and confirmation. Escrow invitations expire after 60 minutes. Payment is due within 45 minutes of receiving payment instructions, confirming a quote or accepting escrow. Pay the exact amount. Network selection never extends the deadline.")}</p>
      <p>${words("核销后商家交付。提交完工凭证后，买家有 24 小时验收，可提前确认。无争议到期自动放款。未结争议暂停放款，交付逾期可申请退款。质保期投诉仅记录处理，不赔付。","Deliver after payment verification. Buyers can accept early during the 24-hour review after delivery. Funds release automatically unless a dispute is open. Late delivery allows a refund request. Warranty complaints do not trigger compensation.")}</p>
    </section>`}<div class="pairs">${group(true)}</div>
    <label>${words(...labels.note)}<textarea name="note" rows="4" required maxlength="600"></textarea></label>
    <div class="pairs">${select("channel",labels.channel,choices(kind,"channel"))}
    <label>${words(...labels.contact)}<input name="contact" required maxlength="200" pattern=".*\\S.*"></label></div>
    <p>${words("交易对方仅凭此联系方式与你咨询沟通，请认真填写。","This is how others will reach you. Check it before publishing.")}</p>
    ${submit("提交发布","Publish")}`;
  const heading = [kinds[kind][0]+"发布", kinds[kind][1]];
  return { title: heading, heading, content: `<a href="/publish">← ${words(...titles.publish)}</a>
    ${form("/api/listings",controls,'data-listing-form data-floor="'+config.market_min/1000000+'"')}` };
}

function routeFor(scope) {
  return { market: "/market", demand: "/demand", mine: "/my/listings", admin: "/admin/listings" }[scope];
}

function paging(scope, list) {
  return `<nav aria-label="Pagination">${words(`第 ${list.page} / ${list.totalPages} 页`,`Page ${list.page} of ${list.totalPages}`)}
    ${[[-1,["上一页","Previous"]],[1,["下一页","Next"]]].map(([offset, label]) => {
      const number = list.page + offset;
      if (number < 1 || number > list.totalPages) return "";
      const params = new URLSearchParams({ page: String(number) });
      for (const name of ["number","q","kind","status","platform"]) if (list[name]) params.set(name,list[name]);
      return `<a href="${routeFor(scope)}?${escape(params.toString())}">${words(...label)}</a>`;
    }).join("")}</nav>`;
}

function actions(scope, row) {
  if (scope === "mine" && ["open","hidden"].includes(row.status)) {
    return form("/api/listings/cancel", hidden("id",row.id) + submit("取消发布","Cancel listing"), 'data-confirm-listing');
  }
  if (scope === "admin" && ["open","hidden"].includes(row.status)) {
    const open = row.status === "open";
    return form("/api/admin/listing", hidden("id",row.id) + hidden("status",open ? "hidden" : "open") +
      (open ? submit("下架","Hide listing") : submit("恢复上架","Restore listing")), 'data-refresh');
  }
  return "";
}

export function listingIndex(scope, list,launch={}) {
  const isPublic = scope === "market" || scope === "demand";
  const types = Object.fromEntries(Object.entries(kinds).filter(([id]) =>
    (launch.accounts!==false||!id.endsWith("-account"))&&(!isPublic||(scope === "demand") === isBuyer(id))));
  if (isPublic) {
    const buying = scope === "demand";
    const intro = buying && launch.matches===false?words("浏览应用需求与参考预算。","Browse app requests and estimated budgets."):
      !buying && launch.accounts===false?words("浏览应用与代上架服务。","Browse apps and publishing services."):
      buying ? words("浏览需求与参考预算，拍下后与买家确认成交价。","Browse requests and agree on a price with the buyer.") :
      words("浏览应用、APP 代上架与开发者账户。","Browse apps, publishing services and developer accounts.");
    const body = `<div class="between"><p>${intro}</p>${launch.publish===false?"":`<a class="btn primary" href="/publish?kind=${buying ? "buy-app" : "sell-app"}">
      + ${buying ? words("发布需求","Post request") : words("发布商品","Sell an app")}</a>`}</div>
      <form class="filters" action="${routeFor(scope)}" method="get">
        ${input("q",["搜索编号、标题或类型","Number, title or type"],"search",{optional:true,value:list.q})}
        ${select("platform",labels.platform,choices("sell-account","platform"),list.platform,["全部平台","All platforms"],false)}
        ${select("kind",["发布类型","Listing type"],types,list.kind,["全部类型","All types"],false)}
        ${submit("查询","Search")}</form>
      <div id="results" aria-live="polite"><div class="shelf">${list.records.map(card).join("") ||
        `<p>${words("没有匹配的挂单","No matching listings")} · <a href="${routeFor(scope)}">${words("清空筛选","Clear filters")}</a></p>`}</div>
      ${paging(scope,list)}</div>`;
    return page(scope,body);
  }
  const queryLabel = scope === "admin" ? ["搜索发布者 UID、用户名或邮箱","Search publisher UID, name or email"] : ["搜索编号或标题","Search number or title"];
  const filters = `<form ${scope==="mine" ? 'class="filters"' : ""} method="get" action="${routeFor(scope)}">
    ${scope==="admin"?input("number",["发布编号","Listing ID"],"search",{optional:true,value:list.number}):""}
    ${input("q",queryLabel,"search",{ optional:true,value:list.q })}
    ${select("kind",["发布类型","Listing type"],types,list.kind,["全部类型","All types"],false)}
    ${select("status",["状态","Status"],statuses,list.status,["全部状态","All statuses"],false)}
    ${submit("查询","Search")}</form>`;
  const records = list.records.map(row => {
    const link = scope === "admin" && row.status !== "open" ? escape(row.title) : `<a href="/listings/${row.id}">${escape(row.title)}</a>`;
    const owner = scope === "admin" ? `<p>${words("发布者 UID","Publisher UID")} ${escape(row.ownerUid)} · ${words("用户名","Username")} ${escape(row.owner_name || "—")} · ${words("邮箱","Email")} ${escape(row.owner_email || "—")}</p>` : "";
    return `<article><h2>${link}</h2><p>${words("发布编号","Listing ID")} ${escape(row.number)} · ${words("类型","Type")} ${words(...kinds[row.kind])} · ${words("状态","Status")} ${words(...statuses[row.status])}
      · ${words("创建时间","Created")} ${new Date(row.created_at*1000).toISOString().slice(0,16).replace("T"," ")} UTC</p>${owner}${scope==="admin"?'<details><summary>'+words("详情","Details")+'</summary><dl>'+listingFields(row.kind,JSON.parse(row.details))+'</dl></details>':""}${actions(scope,row)}</article>`;
  }).join("");
  return page(scope,`${scope === "mine" && launch.publish!==false ? '<p><a href="/publish">' + words("前往发布中心","Open publish center") + "</a></p>" : ""}
    ${filters}<section class="records">${records || "<p>" + words("暂无发布记录","No listings") + "</p>"}</section>${paging(scope,list)}`);
}

function contactRow(channel, contact) {
  const label = choices("", "channel")[channel];
  const link = contactLink(channel,contact);
  return `<p class="contact-line"><span>${words(...label)} · ${escape(contact)}</span> <button type="button" data-copy="${escape(contact)}">${words("复制","Copy")}</button>
    ${link ? '<a href="' + escape(link) + '" rel="noreferrer">' + words("联系","Contact") + "</a>" : ""}<output role="status"></output></p>`;
}

export function supportPage(value) {
  const heading = ["投诉与客服","Complaints and support"];
  const contacts = supportRows(value);
  return { title:heading, heading, content:
    '<section class="support"><p>'+words("请通过下方官方渠道说明问题、发生时间及相关发布编号。请勿发送密码、验证码或私钥。",
      "Use an official channel below to describe the issue, when it happened and the listing ID if applicable. Never share passwords, verification codes or private keys.")+
    '</p>'+(contacts || '<p role="status">'+words("暂未配置客服渠道，请稍后重试。","Support is unavailable. Please try again later.")+'</p>')+'</section>' };
}

function supportRows(value) {
  const channels = choices("", "channel");
  let index = 0;
  function row(key, raw) {
    if (!Object.hasOwn(channels,key) || typeof raw !== "string" || !raw.trim() || raw.length > 200) return "";
    const account = raw.trim();
    const link = contactLink(key,account) ||
      (key==="wechat" && /^https:\/\/(?:work\.weixin\.qq\.com\/kf|weixin\.qq\.com\/r)\/[a-zA-Z0-9_-]+$/.test(account) ? account : null);
    const id = "contact-help-"+(++index);
    const label = words("联系","Contact");
    const help = key==="wechat" ? words("请复制微信号，在微信中搜索添加。","Copy the ID and search for it in WeChat.") :
      words("此账号无法直接跳转，请核对账号或使用其他客服渠道。","No direct link is available. Verify the account or use another support channel.");
    const action = link ? `<a href="${escape(link)}" rel="noreferrer" target="_blank">${label}</a>` :
      `<button type="button" popovertarget="${id}">${label}</button>
       <span id="${id}" popover class="contact-help">${help}<button type="button" popovertarget="${id}" popovertargetaction="hide">${words("关闭","Close")}</button></span>`;
    return `<div class="contact-line"><span>${words(...channels[key])}<b>${escape(account)}</b></span>
      <button type="button" data-copy="${escape(account)}">${words("复制","Copy")}</button>${action}<output role="status"></output></div>`;
  }
  const grid = rows => rows ? '<div class="support-grid">'+rows+'</div>' : "";
  if (Array.isArray(value)) return value.map((group,i)=>{
    const rows = Object.entries(group).map(([k,v])=>row(k,v)).join("");
    return rows ? "<h3>"+words("平台客服","Support")+" "+(i+1)+"</h3>"+grid(rows) : "";
  }).join("");
  let contacts;
  try { contacts = JSON.parse(value ?? "[]"); } catch { return ""; }
  return Array.isArray(contacts) ? grid(contacts.slice(0,20).map(item=>row(item?.channel,item?.value)).join("")) : "";
}

export function listingFields(kind,details,names=fields(kind),limit=Infinity) {
  if(kind==="buy-app" && details.days && !details.hours) names=names.map(key=>key==="hours"?"days":key);
  return names.filter(name => Object.hasOwn(details,name)).map(name => {
    const value = details[name];
    const options = choices(kind,name);
    const entries = Array.isArray(value) ? value : [value];
    if(name==="regions") {
      const grid = codes => '<div class="country-set">'+codes.map(code=>
        '<span><b>'+escape(code)+'</b>'+words(...options[code])+'</span>').join("")+'</div>';
      const more = entries.length>limit ? '<details class="more-regions"><summary><span>'+
        words("查看更多","Show more")+' (+'+(entries.length-limit)+')</span><span>'+words("收起","Show less")+
        '</span></summary>'+grid(entries.slice(limit))+'</details>' : "";
      return '<dt class="region-heading">'+words(...labels.regions)+' · '+entries.length+'</dt><dd class="countries">'+
        grid(entries.slice(0,limit))+more+'</dd>';
    }
    return `<dt>${words(...labels[name])}</dt><dd>${entries.map(entry => options ? words(...options[entry]) : escape(entry)).join(" · ") || "—"}</dd>`;
  }).join("");
}

export function detailPage(item, support, control, owner, rate,launch={}) {
  const preview=launch.matches===false||launch.orders===false;
  const buying = isBuyer(item.kind);
  const scope = buying ? "demand" : "market";
  const amount = buying ? item.details.min + "–" + item.details.max : item.details.price;
  const note = item.details.note ? '<p class="description">' + escape(item.details.note) + "</p>" : "";
  const { kind } = item;
  const role = item.role === "buyer" ? ["买家","Buyer"] : ["商家","Seller"];
  const data=item.details;
  const duration=data.hours ? [data.hours+" 小时",data.hours+" h"] : [data.days+" 天",data.days+" days"];
  const warranty=data.warranty==="yes" ? [data.warrantyDays+" 天",data.warrantyDays+" days"] : ["无质保","No warranty"];
  const rows=[
    [labels.platform,choices(kind,"platform")[data.platform]],
    [["类型","Type"],kinds[kind]],
    [["交付周期","Delivery"],duration],
    [labels.warranty,warranty],
    [["担保费","Escrow fee"],["成交价的 "+rate+"%",rate+"% of the agreed price"]],
    [labels.payer,choices(kind,"payer")[data.payer]],
  ].map(([label,value])=>'<div><dt>'+words(...label)+'</dt><dd>'+words(...value)+'</dd></div>').join("");
  const extra=fields(kind).filter(name=>!["platform","days","hours","warranty","warrantyDays","payer","price","min","max"].includes(name));
  const specs=listingFields(kind,data,extra,8);
  return {
    title: [item.title,item.title], heading: [item.title,item.title], customHeading:true,
    content: `<a class="offer-back" href="${routeFor(scope)}">← ${words(...titles[scope])}</a>
      <div class="offer-head"><div><h1>${escape(item.title)}</h1>
      <p>${escape(item.number)} · ${words(...role)}</p></div>
      <strong class="phase">${item.status==="open"?(preview?words("仅展示","View only"):words("可交易","Available")):words(...statuses[item.status])}</strong></div>
      <div class="listing-detail offer"><div class="offer-stack">
      <div class="notice" role="note"><strong>${words("交易安全提示","Trade safely")}</strong><br>${words("如果未经平台下单完成交易，私底下交易将失去所有售后保障和合法权益，所有风险由用户本身承担。",
        "If you trade privately without placing an order through the platform, you lose platform after-sales protections and legal safeguards and assume the risks.")}</div>
      <section><h2>${words("交易内容","Listing details")}</h2>${note}<dl class="offer-rows">${rows}</dl>
      ${specs?'<dl class="offer-specs">'+specs+'</dl>':""}</section>
      <section><h2>${words("交易对方联系方式","Listing contact")}</h2>${contactRow(item.channel,item.contact)}</section>
      <section class="support"><h2><small class="verified">${words("官方客服","Official")}</small> ${words("平台客服联系方式","Platform support")}</h2>${supportRows(support) || "<p>" + words("暂未配置客服联系方式。","Support contact information is currently unavailable.") + "</p>"}</section></div>
      <aside><h2>${buying ? words("参考预算","Indicative budget") : words("商品售价","Price")}</h2>
      <div class="amount">${escape(amount)}</div><p class="unit">USDT</p>
      <p>${preview?words("暂不开放交易，请勿转账。","Trading is closed. Do not send funds."):buying ? words("预算仅供参考，最终金额由双方协商。","Agree on the final price together.") :
        words("拍下后锁定商品，生成付款信息后请在 45 分钟内支付。","Matching locks the listing. Pay within 45 minutes of receiving payment instructions.")}</p>
      ${owner ? actions("mine",item) : preview?"":control}</aside></div>`,
  };
}

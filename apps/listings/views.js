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
    ${regionButtons}<div class="listing-options">${entries}</div></fieldset>`;
}

export function publishPage(kind) {
  const nav = `<nav><a href="/escrow">${words("担保交易","Escrow")}</a>${Object.entries(kinds).map(([id,label]) => `<a href="/publish?kind=${id}"${id===kind ? ' aria-current="page"' : ""}>${words(...label)}</a>`).join("")}</nav>`;
  if (!kind) return page("publish", nav);
  const title = kind === "sell-app" ? ["应用名称", "App name"] : labels.title;
  const selector = select("channel", labels.channel, choices(kind, "channel"));
  const dataFields = fields(kind).map(name => {
    const options = choices(kind,name);
    if (multiples.has(name)) return checkboxGroup(name, labels[name], options);
    if (options) return select(name, labels[name], options, name === "warranty" ? "no" : "");
    if (name === "warrantyDays") return `<div data-warranty-days hidden>${input(name,labels[name],"text",{ optional:true })}</div>`;
    return input(name,labels[name]);
  }).join("");
  const role = isBuyer(kind) ? ["我是买家","I am the buyer"] : ["我是商家","I am the seller"];
  return page("publish", `${nav}<section><h2>${words(...kinds[kind])}</h2><p>${words(...role)}</p>
    ${form("/api/listings", hidden("kind",kind) + hidden("submission",randomToken(16)) +
      input("title",title) + dataFields + selector + input("contact",labels.contact) +
      "<p>" + words("交易对方仅凭此联系方式与你咨询沟通，请认真填写。","Other parties use this contact information to reach you. Please check it before publishing.") + "</p>" +
      submit("提交发布","Publish"), 'data-listing-form')}</section>`);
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
      for (const name of ["q","kind","status"]) if (list[name]) params.set(name,list[name]);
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

export function listingIndex(scope, list) {
  const isPublic = scope === "market" || scope === "demand";
  const types = Object.fromEntries(Object.entries(kinds).filter(([id]) =>
    !isPublic || (scope === "demand") === isBuyer(id)));
  const queryLabel = scope === "admin" ? ["搜索发布者 UID、用户名或邮箱","Search publisher UID, name or email"] : ["搜索编号或标题","Search number or title"];
  const filters = `<form method="get" action="${routeFor(scope)}">
    ${input("q",queryLabel,"search",{ optional:true,value:list.q })}
    ${select("kind",["发布类型","Listing type"],types,list.kind,["全部类型","All types"],false)}
    ${isPublic ? "" : select("status",["状态","Status"],statuses,list.status,["全部状态","All statuses"],false)}
    ${submit("查询","Search")}</form>`;
  const records = list.records.map(row => {
    const link = scope === "admin" && row.status !== "open" ? escape(row.title) : `<a href="/listings/${row.id}">${escape(row.title)}</a>`;
    const owner = scope === "admin" ? `<p>${escape(row.ownerUid)} · ${escape(row.owner_name || "—")} · ${escape(row.owner_email)}</p>` : "";
    return `<article><h2>${link}</h2><p>${escape(row.number)} · ${words(...kinds[row.kind])} · ${words(...statuses[row.status])}
      · ${new Date(row.created_at*1000).toISOString().slice(0,16).replace("T"," ")} UTC</p>${owner}${actions(scope,row)}</article>`;
  }).join("");
  return page(scope,`${isPublic || scope === "mine" ? '<p><a href="/publish">' + words("前往发布中心","Open publish center") + "</a></p>" : ""}
    ${filters}<section class="records">${records || "<p>" + words("暂无发布记录","No listings") + "</p>"}</section>${paging(scope,list)}`);
}

function contactRow(channel, contact) {
  const label = choices("", "channel")[channel];
  const link = contactLink(channel,contact);
  return `<p>${words(...label)} · <span>${escape(contact)}</span> <button type="button" data-copy="${escape(contact)}">${words("复制","Copy")}</button>
    ${link ? '<a href="' + escape(link) + '" rel="noreferrer">' + words("联系","Contact") + "</a>" : ""}<output role="status"></output></p>`;
}

function supportRows(value) {
  let contacts;
  try {
    contacts = JSON.parse(value ?? "[]");
  } catch {
    contacts = [];
  }
  if (!Array.isArray(contacts)) return "";
  return contacts.slice(0,20).filter(item => item && Object.hasOwn(choices("", "channel"),item.channel) &&
    typeof item.value === "string" && item.value.trim() && item.value.length <= 200)
    .map(item => contactRow(item.channel,item.value)).join("");
}

export function detailPage(item, support) {
  const { kind } = item;
  const role = item.role === "buyer" ? ["买家","Buyer"] : ["商家","Seller"];
  const details = fields(kind).filter(name => Object.hasOwn(item.details,name)).map(name => {
    const value = item.details[name];
    const options = choices(kind,name);
    const entries = Array.isArray(value) ? value : [value];
    return `<dt>${words(...labels[name])}</dt><dd>${entries.map(entry => options ? words(...options[entry]) : escape(entry)).join(" · ") || "—"}</dd>`;
  }).join("");
  return {
    title: [item.title,item.title], heading: [item.title,item.title],
    content: `<p>${escape(item.number)} · ${words(...kinds[kind])} · ${words(...role)} · ${words(...statuses[item.status])}</p>
      <p role="note"><strong>${words("如果未经平台下单完成交易，私底下交易将失去所有售后保障和合法权益，所有风险由用户本身承担。",
        "If you trade privately without placing an order through the platform, you lose platform after-sales protections and legal safeguards and assume the risks.")}</strong></p>
      <dl>${details}</dl><section><h2>${words("交易对方联系方式","Listing contact")}</h2>${contactRow(item.channel,item.contact)}</section>
      <section><h2>${words("平台客服","Platform support")}</h2>${supportRows(support) || "<p>" + words("暂未配置客服联系方式。","Support contact information is currently unavailable.") + "</p>"}</section>`,
  };
}

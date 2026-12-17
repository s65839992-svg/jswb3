import { escape, words } from "../ui/layout.js";
import { choices, kinds } from "../listings/schema.js";

function card({ id, kind, title, details }) {
  const data = JSON.parse(details);
  const buying = kind.startsWith("buy-");
  const amount = buying ? data.min + "–" + data.max : data.price;
  const platforms = choices(kind, "platform");
  const tags = [data.platform].flat().map(key => words(...platforms[key])).join(" · ");
  const badge = buying ? words("求","W") : kind === "service" ? "G" : kind === "sell-account" ? "ID" : "A";
  return `<a class="tile" href="/listings/${id}">
    <div class="intro"><b aria-hidden="true">${badge}</b><div><strong>${escape(title)}</strong>
    <small>${buying ? words("需求方","Buyer") : words("商家","Seller")}</small></div></div>
    <div><em>${words(...kinds[kind])}</em> <em>${tags}</em></div>
    <div class="between"><div><strong>${escape(amount)}</strong> <small>USDT</small></div>
    <span class="btn">${words("查看详情","Details")} →</span></div></a>`;
}

function shelf(rows, title, path, more) {
  return `<section><div class="between"><h2>${words(...title)}</h2>
    <a class="btn" href="${path}">${words(...more)} →</a></div>
    <div class="shelf">${rows.map(card).join("") || "<p>" + words("暂无发布记录","No listings yet") + "</p>"}</div></section>`;
}

export async function homePage(db) {
  const latest = "SELECT id,kind,title,details FROM listings WHERE status='open' AND ";
  const order = " ORDER BY created_at DESC,id DESC LIMIT ";
  const results = await db.batch([
    ...["sell-app","service","sell-account"].map(kind => db.prepare(latest + "kind=?" + order + "1").bind(kind)),
    db.prepare(latest + "kind IN ('buy-app','buy-account')" + order + "3"),
  ]);
  const requests = results.pop().results;
  return {
    home: true, title: ["JSwb3 首页","JSwb3 Home"],
    heading: ["应用上架需求发布与交易担保平台","App publishing and escrow"],
    content: `<section class="hero"><div><div class="eyebrow">APP STORE / GOOGLE PLAY</div>
      <h1>App Store &amp; Google Play<br>${words("应用上架需求发布与交易担保平台","App publishing and escrow")}</h1>
      <p>${words("发布上架需求，求购苹果和谷歌应用商店的 APP 或开发者账户。","Post a publishing request or find apps and developer accounts.")}</p>
      <a class="btn lime" href="/market">${words("浏览商品","Browse apps")} →</a>
      <a class="btn" href="/demand">${words("查看需求","Requests")}</a></div>
      <div class="hero-art"><a class="art-card" href="/escrow">${words("担保交易","Escrow")} ↗
      <strong>${words("发起担保","Start escrow")}</strong>
      <div>${words("双方确认条款，验收后放款","Agree on terms. Release funds after acceptance.")}</div></a></div></section>
      ${shelf(results.flatMap(result => result.results),["APP应用市场","App Marketplace"],"/market",["查看全部","View all"])}
      ${shelf(requests,["最新求购需求","Latest requests"],"/demand",["进入需求大厅","All requests"])}`,
  };
}

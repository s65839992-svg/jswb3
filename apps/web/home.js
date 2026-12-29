import { words } from "../ui/markup.js";
import { card } from "../listings/card.js";

function shelf(rows, title, path, more) {
  return `<section><div class="between"><h2>${words(...title)}</h2>
    <a class="btn" href="${path}">${words(...more)} →</a></div>
    <div class="shelf">${rows.map(card).join("") || "<p>" + words("暂无发布记录","No listings yet") + "</p>"}</div></section>`;
}

export async function homePage(db,launch={accounts:true,orders:true}) {
  const latest = "SELECT id,kind,title,details FROM listings WHERE status='open' AND "+(launch.accounts?"":"kind NOT IN ('sell-account','buy-account') AND ");
  const order = " ORDER BY created_at DESC,id DESC LIMIT ";
  const results = await db.batch([
    ...["sell-app","service","sell-account"].map(kind => db.prepare(latest + "kind=?" + order + "1").bind(kind)),
    db.prepare(latest + "kind IN ('buy-app','buy-account')" + order + "3"),
  ]);
  const requests = results.pop().results;
  const heading=launch.orders?["应用上架需求发布与交易担保平台","App publishing and escrow"]:["应用发布与需求平台","App listings and requests"];
  return {
    home: true, title: ["JSwb3 首页","JSwb3 Home"],
    heading,
    content: `<section class="hero"><div><div class="eyebrow">APP STORE / GOOGLE PLAY</div>
      <h1>App Store &amp; Google Play<br>${words(...heading)}</h1>
      <p>${!launch.accounts?words("发布上架需求，求购 APP。","Post publishing requests or find apps."):words("发布上架需求，求购苹果和谷歌应用商店的 APP 或开发者账户。","Post a publishing request or find apps and developer accounts.")}</p>
      <a class="btn lime" href="/market">${words("浏览商品","Browse apps")} →</a>
      <a class="btn" href="/demand">${words("查看需求","Requests")}</a></div>
      ${launch.orders?`<div class="hero-art"><a class="art-card" href="/escrow">${words("担保交易","Escrow")} ↗
      <strong>${words("发起担保","Start escrow")}</strong>
      <div>${words("双方确认条款，验收后放款","Agree on terms. Release funds after acceptance.")}</div></a></div>`:""}</section>
      ${shelf(results.flatMap(result => result.results),["APP应用市场","App Marketplace"],"/market",["查看全部","View all"])}
      ${shelf(requests,["最新求购需求","Latest requests"],"/demand",["进入需求大厅","All requests"])}`,
  };
}

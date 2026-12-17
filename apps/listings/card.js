import { escape, words } from "../ui/markup.js";
import { choices, kinds } from "./schema.js";

export function card({ id, kind, title, details, number }) {
  const data = JSON.parse(details);
  const buying = kind.startsWith("buy-");
  const amount = buying ? data.min + "–" + data.max : data.price;
  const platforms = choices(kind, "platform");
  const tags = [data.platform].flat().map(key => words(...platforms[key])).join(" · ");
  const badge = buying ? words("求","W") : kind === "service" ? "G" : kind === "sell-account" ? "ID" : "A";
  return `<a class="tile" href="/listings/${id}">
    <div class="intro"><b aria-hidden="true">${badge}</b><div><strong>${escape(title)}</strong>
    <small>${buying ? words("需求方","Buyer") : words("商家","Seller")}${number ? " · " + escape(number) : ""}</small></div></div>
    <div><em>${words(...kinds[kind])}</em> <em>${tags}</em></div>
    <div class="between"><div><strong>${escape(amount)}</strong> <small>USDT</small></div>
    <span class="btn">${words("查看详情","Details")} →</span></div></a>`;
}

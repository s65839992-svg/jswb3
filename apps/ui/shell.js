import { escape, words } from "./markup.js";
import { kinds } from "../listings/schema.js";
import { logo } from "./logo.js";

const main = [["/","首页","Home"],["/market","APP 应用市场","App Marketplace"],["/demand","需求大厅","Requests"],["/escrow","担保交易","Escrow"]];
const account = [["/my","个人中心","Profile"],["/my/listings","我的发布","Listings"],["/my/orders","我的订单","Orders"],["/my/balance","资金中心","Balance"],["/my/invitations","担保邀请","Invitations"],["/my/cases","售后记录","My cases"]];
const publish = ["/publish","发布","Publish"];
const support = ["/support","投诉与客服","Complaints and support"];
const admin = ["/admin/","管理后台","Admin"];

export function shell(path, signedIn, english, partners=[], launch={}) {
  const policies=[["/terms","用户协议","Terms of Use"],[launch.production?"/legal/privacy":"/privacy","隐私政策","Privacy Notice"]];
  const personal=launch.production?account.slice(0,2):account;
  const navigation=main.filter(([path])=>path!=="/escrow"||launch.orders!==false);
  const publishing=launch.publish!==false;
  const link = ([href, zh, en], style = "") =>
    `<a class="${style}" href="${href}"${path === href ? ' aria-current="page"' : ""}>${words(zh,en)}</a>`;
  const links = items => items.map(item => link(item)).join("");
  const session = signedIn ? "" : link(["/login","登录","Sign in"],"btn");
  const menu = `<details id="personal"><summary>${words("我的","My")}</summary><div>${links(personal)}</div></details>`;
  const header = `<div class="top"><header>
    <a class="brand" href="/"><span class="mark"><img src="${logo}" alt=""></span>JSwb3</a>
    <nav aria-label="JSwb3">${links(navigation)}${menu}</nav>
    <div class="tools"><button id="language" lang="${english?"zh-CN":"en"}">${english?"中文":"EN"}</button>
    ${session}${publishing?link(publish,"btn primary"):""}</div></header></div>`;
  const map = links([...navigation,...personal,...(publishing?[publish,...Object.entries(kinds).filter(([id])=>launch.accounts!==false||!id.endsWith("-account")).map(([id,label])=>["/publish?kind="+id,...label])]:[]),support,...policies,...(launch.production?[]:[admin])]);
  const footer = `<footer><div class="between">
    <nav>${link(["/sitemap","网站地图","Site map"])}${link(support)}${links(policies)}${launch.production?"":link(admin)}</nav>
    ${partners.map(link=>'<a href="'+escape(link.url)+'" target="_blank" rel="noopener noreferrer">'+escape(link.name)+' ↗</a>').join(" ")}
    <small>${launch.production?words("仅限信息发布，交易与资金功能关闭","Listings only. Trading and funds are disabled."):words("预发环境 · 请勿转入真实资金","Staging · No real transfers")}</small></div></footer>`;
  return { header, footer, map: '<nav class="map">'+map+'</nav>' };
}

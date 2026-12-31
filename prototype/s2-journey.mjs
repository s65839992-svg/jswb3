// Offline demonstration. All transitions change the document only.
import {progress} from "../candidate/s2/journey.js";
export function tour(en){
  const t=(a,b)=>en?b:a;
  const now=Date.UTC(2026,11,31,8)/1000;
  const base={id:31,buying:true,cycle:0,state:"paid",due:now+86400};
  const review={submitted:now-3600,review_until:now+82800,proof:t("交付清单与验收记录 · 样例","Sample handover record")};
  const dispute={id:12,phase:"review",kind:"refund",cycle:0};
  const settled={...review,result:"confirmed",posted:now,warranty_seconds:604800};
  const scenes=[
    [t("核对订单","Review order"),{state:"ready"},t("买方 · 确认服务范围、交付期限和费用。","Buyer · Check scope, due date and fees."),[1]],
    [t("待付款","Awaiting payment"),{state:"pay"},t("BEP20 · 应付 99.850000 USDT。仅供演练，无收款地址。","BEP20 · 99.850000 USDT due. No deposit address."),[2]],
    [t("链上确认中","Confirming"),{state:"pending"},t("检测到模拟回执，不要重复付款。","Synthetic receipt detected. Do not pay again."),[3]],
    [t("等待交付","Awaiting delivery"),{buying:false},t("卖方 · 准备交付资料。","Seller · Prepare delivery."),[4]],
    [t("验收交付","Review delivery"),review,t("买方 · 选择确认验收或申请售后。","Buyer · Confirm delivery or request support."),[5,6]],
    [t("确认结算","Confirm settlement"),settled,t("卖方余额增加 70 USDT。进入示例质保期。","Seller credited 70 USDT. Sample warranty started."),[9,0]],
    [t("申请仲裁","Request arbitration"),{...review,hold:12,history:JSON.stringify([dispute])},t("争议处理中暂停结算。选择模拟裁决。","Settlement held. Choose a simulated decision."),[7,8]],
    [t("重新交付","Redelivery"),{...review,cycle:1,submitted:now,review_until:now+86400,history:JSON.stringify([{...dispute,decision:"redeliver"}])},t("新一轮验收为 24 小时，旧页面已失效。","New 24-hour review. Earlier actions are invalid."),[5,10]],
    [t("退款结案","Refund buyer"),{...review,result:"refund",history:JSON.stringify([{...dispute,decision:"refund"}])},t("退回买方余额 99.850000 USDT，无链上补转。","99.850000 USDT credited to buyer balance. No transfer."),[0]],
    [t("质保投诉","Warranty complaint"),{...settled,history:JSON.stringify([{id:13,kind:"complaint",cycle:0,decision:"handled"}])},t("投诉已处理，原结算不变。","Complaint resolved. Settlement unchanged."),[0]],
    [t("再次申请售后","Open another case"),{...review,cycle:1,hold:13,history:JSON.stringify([{...dispute,decision:"redeliver"},{...dispute,id:13,cycle:1}])},t("保留上一轮裁决，第二轮独立审核。","First decision preserved. Second review pending."),[11]],
    [t("第二轮退款","Refund in cycle two"),{...review,cycle:1,result:"refund",history:JSON.stringify([{...dispute,decision:"redeliver"},{...dispute,id:13,cycle:1,decision:"refund"}])},t("仅退回一次，原结算不能重放。","Single refund. Replay blocked."),[0]]
  ];
  return `<section id="tour"><small>${t("交互演练 · 固定样例，不改变账户数据","Interactive sample · No account changes")}</small>
  ${scenes.map(([title,patch,copy,links],i)=>`<div data-scene="${i}" ${i?"hidden":""}>
    <h2 tabindex="-1">${title}</h2>${progress({...base,...patch},en,now,true).split('<details class="service">')[0]}
    <p>${copy}</p>${links.map(n=>`<button data-next="${n}">${n===0?t("重新开始","Restart"):scenes[n][0]}</button>`).join("")}
    ${i&&!links.includes(0)?'<button style="background:#425b68" data-next="0">'+t("重置","Reset")+'</button>':""}</div>`).join("")}
  <script>document.querySelector("#tour").addEventListener("click",event=>{
    const id=event.target.dataset.next;
    if(!id)return;
    const next=document.querySelector('[data-scene="'+id+'"]');
    if(!next)return;
    event.target.closest("[data-scene]").hidden=true;
    next.hidden=false;
    next.querySelector("h2").focus();
  })</script></section>`;
}

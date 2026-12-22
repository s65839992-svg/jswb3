import { input, submit, words, escape } from "../ui/layout.js";
import { select } from "../listings/views.js";

const statuses = {
  invite:["待接受邀请","Invitation pending"], quote:["待报价","Awaiting quote"],
  confirm:["待确认报价","Confirm quote"], ready:["待选网络","Choose network"],
  pay:["待付款","Awaiting payment"], pending:["链上核验","Confirming"],
  delivery:["待交付","Delivery"], review:["待验收","Acceptance"],
  cases:["售后记录","All cases"], hold:["售后处理中","Under review"],
  refund:["已退款","Refunded"], released:["已放款","Released"], closed:["已关闭或取消","Closed or cancelled"]
};
const roles = {buyer:["买家","Buyer"],seller:["商家","Seller"]};

export function orderFilters(params) {
  const q = (params.get("q") || "").trim().slice(0,100);
  const role = Object.hasOwn(roles,params.get("role")) ? params.get("role") : "";
  const status = Object.hasOwn(statuses,params.get("status")) ? params.get("status") : "";
  const query = new URLSearchParams({q,role,status}).toString();
  const form = `<form action="/my/orders" class="filters" method="get">
    ${input("q",["订单号、匹配号、邀请号或标题","Number or title"],"search",{optional:true,value:q})}
    ${select("role",["角色","Role"],roles,role,["全部角色","All roles"],false)}
    ${select("status",["状态","Status"],statuses,status,["全部状态","All states"],false)}
    ${submit("查询","Search")}</form>`;
  return {q,role,status,query,form};
}

// Both participant queries bind role, status and search as ?3 through ?5 before pagination.
export function orderWhere(invite) {
  const buyer = invite ? "i.buyer=?1" : "(m.quote_deadline IS NOT NULL)=(l.owner_id=?1)";
  const initial = invite ? "WHEN o.id IS NULL THEN CASE WHEN i.created_at+3600<=unixepoch() THEN 'closed' ELSE 'invite' END" :
    `WHEN m.expired_at IS NOT NULL OR m.cancelled_at IS NOT NULL THEN 'closed'
     WHEN o.id IS NULL AND m.quote_deadline IS NOT NULL AND m.confirmed_at IS NULL
       THEN CASE WHEN m.quote_revision>0 THEN 'confirm' ELSE 'quote' END`;
  return `AND (?3='' OR ?3=CASE WHEN ${buyer} THEN 'buyer' ELSE 'seller' END)
    AND (?4='' OR (?4='cases' AND EXISTS(SELECT 1 FROM disputes d WHERE d.order_id=o.id))
      OR ?4=CASE ${initial}
        WHEN o.hold IS NOT NULL THEN 'hold'
        WHEN o.result='refund' THEN 'refund'
        WHEN o.result IS NOT NULL THEN 'released'
        WHEN o.submitted IS NOT NULL THEN 'review'
        WHEN o.state='paid' THEN 'delivery'
        WHEN o.state='cancelled' THEN 'closed' ELSE o.state END)
    AND (?5='' OR CAST(o.id AS TEXT)=?5 OR ${invite ? "CAST(i.id AS TEXT)=?5" : "CAST(m.id AS TEXT)=?5 OR instr(lower(l.title),lower(?5))>0"})`;
}

export const tradePageSize = 10;

export function tradePager(route, tab, offset, total, query) {
  const pages = Math.max(1, Math.ceil(total / tradePageSize));
  const current = Math.floor(offset / tradePageSize) + 1;
  const step = (page, zh, en) => {
    const label = words(zh,en);
    if (page < 1 || page > pages) return '<span aria-disabled="true">'+label+'</span>';
    const params = new URLSearchParams(query);
    if (route === "/my/orders") params.set("tab",tab);
    if (page > 1) params.set(tab === "invites" ? "invites" : "before", (page-1)*tradePageSize);
    return '<a href="'+escape(route+"?"+params.toString())+'">'+label+'</a>';
  };
  return '<nav class="trade-pager">'+step(current-1,"上一页","Previous")+
    '<span>'+current+' / '+pages+'<small>'+words("共 "+total+" 条",total+" records")+'</small></span>'+
    step(current+1,"下一页","Next")+'</nav>';
}

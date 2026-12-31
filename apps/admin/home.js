import { canAdmin } from "../worker/auth/grants.js";
import { parameters, units } from "./parameters.js";
import { words, escape, form, submit } from "../ui/layout.js";
import { logo } from "../ui/logo.js";
import { stamp, pager, pageNumber } from "../orders/views.js";

export const modules = {
  "":[null,"运营工作台","Dashboard"],
  users:["users.read","用户与商家","Users"],
  listings:["listings.manage","发布管理","Listings"],
  orders:["orders.read","交易订单","Orders"],
  disputes:["disputes.manage","退款与仲裁","Disputes"],
  deposits:["finance.read","异常款处置","Deposit actions"],
  payments:["payments.read","入账记录","Deposits"],
  withdrawals:["finance.read","资金与提现","Withdrawals"],
  words:["settings.manage","敏感词","Restricted words"],
  parameters:["parameters.manage","系统参数","System parameters"],
  settings:["settings.manage","运营配置","Settings"],
  admins:["admins.manage","管理员","Administrators"],
  roles:["owner","角色管理","Roles"],
  audit:["audit.read","操作记录","Audit log"],
};
const allowed=(admin,key)=>!key || canAdmin(admin,modules[key][0]);
const label=key=>words(...modules[key].slice(1));

const permissionNames={
  "launch.review":["独立复核开放策略","Review rollout requests"],
  "payments.correct":["人工补单","Payment corrections"],"users.security":["账号安全","Account security"],
  "orders.reprice":["订单改价","Repricing"],"payments.review":["异常复核","Payment exceptions"],
  "users.write":["编辑和冻结用户","Edit and freeze users"],"withdrawals.review":["审核提现","Review withdrawals"],
  "withdrawals.manage":["处理出款","Process payouts"],"finance.read":["查看资金","View funds"]
};

export function operatorPanel(admin) {
  const modulesByPermission=Object.fromEntries(Object.values(modules).map(([key,...names])=>[key,names]));
  const grants=admin.permissions.filter(key=>canAdmin(admin,key)).map(key=>words(...(permissionNames[key]||modulesByPermission[key]||[key,key])));
  if(admin.owner) grants.push(words("角色管理","Role management"));
  if(admin.owner&&admin.permissions.includes("finance.read")) grants.push(words("出款钱包管理及最终复核","Payout wallets and countersigning"));
  return '<section class="operator-panel"><div><strong>'+escape(admin.username)+'</strong> · '+escape(admin.uid)+
    ' <span class="operator-role">'+escape(admin.role_name)+'</span></div><details><summary>'+
    words("当前账号权限","Current permissions")+' ('+grants.length+')</summary><div>'+grants.join(" · ")+'</div></details></section>';
}

export function workspace(admin,path,page) {
  const links=Object.keys(modules).filter(key=>allowed(admin,key)).map(key=>{
    const href="/admin/"+key;
    return '<a href="'+href+'" '+(path===href?'aria-current="page"':'')+'>'+label(key)+'</a>';
  }).join("");
  return {...page,admin:true,sidebar:'<aside class="rail"><strong><img src="'+logo+'" alt="">JSwb3</strong><small>'+words("管理后台","Administration")+'</small>'+links+(admin.owner?'<a href="/admin/launch">'+words('开放与紧急停用','Rollout controls')+'</a>':admin.permissions.includes('launch.review')?'<a href="/admin/launch-review">'+words('独立复核','Rollout review')+'</a>':'')+'</aside>',
    toolbar:'<b>JSwb3 · '+words("管理后台","Admin")+'</b>'+operatorPanel(admin)+form("/api/admin/logout",submit("退出后台","Sign out"))};
}

export async function dashboard({db,url},admin) {
  const config=await parameters(db);
  const queues=[
    ["disputes","disputes","opened","decision IS NULL","待仲裁","Open disputes","pending"],
    ["payments","chain_events","block_time","status NOT IN ('credited','pending') AND NOT EXISTS (SELECT 1 FROM payment_reviews r WHERE r.network=chain_events.network AND r.tx=chain_events.tx AND r.event_index=chain_events.event_index) AND NOT EXISTS(SELECT 1 FROM payout_links l WHERE l.network=chain_events.network AND l.tx=chain_events.tx)","异常入账","Exceptions",""],
    ["withdrawals","withdrawals","created","status NOT IN ('paid','released')","待处理提现","Active withdrawals",""]
  ].filter(([key])=>allowed(admin,key));
  const statements=queues.map(([key,table,time,condition])=>
    "SELECT '"+key+"' kind,rowid ref,"+time+" moment FROM "+table+" WHERE "+condition);
  const union=statements.join(" UNION ALL ");
  const counts=union?(await db.prepare("SELECT kind,count(*) n FROM ("+union+") GROUP BY kind").all()).results:[];
  const total=counts.reduce((sum,r)=>sum+r.n,0);
  const n=Math.min(pageNumber(url),Math.max(1,Math.ceil(total/6)));
  const rows=total?(await db.prepare(union+" ORDER BY moment DESC,kind,ref DESC LIMIT 6 OFFSET ?").bind((n-1)*6).all()).results:[];
  const cards=queues.map(([key,,,,zh,en,status])=>'<a class="metric" href="/admin/'+key+'?status='+(key==="payments"?"exception":key==="withdrawals"?"active":status)+'">'+words(zh,en)+'<b>'+String(counts.find(r=>r.kind===key)?.n||0).padStart(2,"0")+'</b><small>'+words("查看队列","Open queue")+' →</small></a>' ).join("");
  const items=rows.map(r=>'<a class="task" href="/admin/'+r.kind+'?id='+r.ref+'">'+'<strong>'+label(r.kind)+' #'+r.ref+'</strong><time>'+stamp(r.moment)+'</time><span>→</span></a>').join("");
  return {heading:modules[""].slice(1),title:modules[""].slice(1),content:
    '<p class="intro">'+words("查看待办、订单进度和资金异常。","Review tasks, transaction progress and exceptions.")+'</p><div class="metrics">'+cards+'</div><div class="desk"><section><h2>'+words("优先处理","Priority queue")+'</h2>'+
    (items||words("暂无待办","No tasks"))+pager(url,n,total,6)+'</section><section><h2>'+words("资金概况","Funds overview")+'</h2><dl>'+
    '<dt>'+words("链上付款网络","Networks")+'</dt><dd>TRC20 / BEP20</dd>'+
    (allowed(admin,"payments")?'<dt>'+words("异常队列","Exceptions")+'</dt><dd>'+(counts.find(r=>r.kind==="payments")?.n||0)+'</dd>':"")+
    '<dt>'+words("提现固定费","Withdrawal fee")+'</dt><dd>'+units(config.withdraw_fee)+' USDT</dd><dt>'+words("验收期","Acceptance")+'</dt><dd>24 h</dd></dl>'+
    (allowed(admin,"audit")?'<a href="/admin/audit">'+words("操作记录","Audit log")+' →</a>':"")+'</section></div>'};
}

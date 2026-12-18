import { words, escape, form, submit } from "../ui/layout.js";
import { stamp, pager, pageNumber } from "../orders/views.js";

export const modules = {
  "":[null,"运营工作台","Dashboard"],
  users:["users.read","用户与商家","Users"],
  listings:["listings.manage","发布管理","Listings"],
  orders:["orders.read","交易订单","Orders"],
  disputes:["disputes.manage","退款与仲裁","Disputes"],
  payments:["payments.read","入账记录","Deposits"],
  withdrawals:["finance.read","资金与提现","Withdrawals"],
  settings:["settings.manage","运营配置","Settings"],
  admins:["owner","管理员","Administrators"],
  roles:["owner","角色管理","Roles"],
  audit:["audit.read","操作记录","Audit log"],
};
const allowed=(admin,key)=>!key || (modules[key][0]==="owner"?admin.owner:admin.permissions.includes(modules[key][0]));
const label=key=>words(...modules[key].slice(1));

export function workspace(admin,path,page) {
  const links=Object.keys(modules).filter(key=>allowed(admin,key)).map(key=>{
    const href="/admin/"+key;
    return '<a href="'+href+'" '+(path===href?'aria-current="page"':'')+'>'+label(key)+'</a>';
  }).join("");
  return {...page,admin:true,sidebar:'<aside class="rail"><strong>JSwb3</strong>'+links+'</aside>',
    toolbar:escape(admin.username)+" · "+escape(admin.uid)+form("/api/admin/logout",submit("退出后台","Sign out"))};
}

export async function dashboard({db,url},admin) {
  const queues=[
    ["disputes","disputes","opened","decision IS NULL","待仲裁","Open disputes","pending"],
    ["payments","chain_events","block_time","status NOT IN ('credited','pending') AND NOT EXISTS (SELECT 1 FROM payment_reviews r WHERE r.network=chain_events.network AND r.tx=chain_events.tx AND r.event_index=chain_events.event_index)","异常入账","Exceptions",""],
    ["withdrawals","withdrawals","created","status NOT IN ('paid','released')","待处理提现","Active withdrawals",""]
  ].filter(([key])=>allowed(admin,key));
  const statements=queues.map(([key,table,time,condition])=>
    "SELECT '"+key+"' kind,rowid ref,"+time+" moment FROM "+table+" WHERE "+condition);
  const union=statements.join(" UNION ALL ");
  const counts=union?(await db.prepare("SELECT kind,count(*) n FROM ("+union+") GROUP BY kind").all()).results:[];
  const total=counts.reduce((sum,r)=>sum+r.n,0);
  const n=Math.min(pageNumber(url),Math.max(1,Math.ceil(total/6)));
  const rows=total?(await db.prepare(union+" ORDER BY moment DESC,kind,ref DESC LIMIT 6 OFFSET ?").bind((n-1)*6).all()).results:[];
  const cards=queues.map(([key,,,,zh,en,status])=>'<a class="metric" href="/admin/'+key+'?status='+(key==="payments"?"exception":key==="withdrawals"?"active":status)+'">'+words(zh,en)+'<b>'+(counts.find(r=>r.kind===key)?.n||0)+'</b>→</a>').join("");
  const items=rows.map(r=>'<a class="task" href="/admin/'+r.kind+'?id='+r.ref+'">'+label(r.kind)+' #'+r.ref+' · '+stamp(r.moment)+' →</a>').join("");
  return {heading:modules[""].slice(1),title:modules[""].slice(1),content:
    '<div class="metrics">'+cards+'</div><div class="desk"><section><h2>'+words("优先处理","Priority queue")+'</h2>'+
    (items||words("暂无待办","No tasks"))+pager(url,n,total,6)+'</section><section><h2>'+words("资金规则","Payment terms")+'</h2>TRC20 · BEP20 / '+words("提现手续费","Withdrawal fee")+' 2.50 USDT · '+words("验收期","Review window")+' 24 h</section></div>'};
}

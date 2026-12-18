import { escape,form,hidden,input,submit,words } from "../ui/layout.js";
import { select } from "../listings/views.js";
import { randomToken } from "../worker/auth/crypto.js";
import { uid } from "../worker/auth/http.js";
import { configurations,displayAddress } from "../orders/chain.js";
import { money,stamp,pager,pageNumber,orderLink } from "../orders/views.js";

const states={
  pending:["待审核 · 已预留","Pending · reserved"],approved:["已通过，待领取","Approved"],
  processing:["人工转账中","Processing"],broadcast:["已广播，等待确认","Broadcast"],
  checking:["待核查 · 继续预留","Investigating · held"],paid:["已结清","Settled"],released:["已关闭，已释放","Closed · released"]
};
const networks={TRC20:["TRC20 · Nile","TRC20 · Nile"],BEP20:["BEP20 · BSC Testnet","BEP20 · BSC Testnet"]};
const reasons={
  mismatch:["链上信息不匹配","Transfer mismatch"],configuration:["核对网络配置","Check network configuration"],
  waiting:["等待最终确认","Awaiting finality"],unavailable:["回执暂不可用","Receipt unavailable"],
  confirmed:["链上已确认","Confirmed on chain"],failed:["链上交易失败","Failed on chain"],
  timeout:["未登记交易，需核查","Missing transaction reference"]
};
const item=(zh,en,value)=>"<p>"+words(zh,en)+" · "+escape(value)+"</p>";
const amount=n=>money(n)+" USDT";
const page=(title,content,admin=false)=>({title,heading:title,content,admin});
const identity=(id,name,email)=>[uid(id),name,email].join(" · ");
function summary(r){
  return '<section class="balances">'+item("可提现余额（仅测试记账）","Available (test only)",amount(r.available))+
    item("预留中","Reserved",amount(r.reserved))+item("累计提现（含手续费）","Settled including fees",amount(r.withdrawn))+
    item("累计手续费","Fees",amount(r.fees))+'</section>';
}

function controls(r,admin) {
  const action=(name,zh,en,fields="")=>form("/api/admin/withdrawal",hidden("id",r.id)+hidden("action",name)+
    fields+submit(zh,en),"data-release");
  const note=input("note",["处理依据（请勿填写密钥）","Evidence or reason (no secrets)"]);
  const review=admin.permissions.includes("withdrawals.review");
  const manage=admin.permissions.includes("withdrawals.manage");
  if(r.status==="pending"&&review) return action("approve","审核通过","Approve")+action("reject","驳回并释放","Reject and release",note);
  if(!manage) return "";
  if(r.status==="approved") return action("claim","领取后再转账","Claim before sending");
  let html="";
  if(["processing","checking"].includes(r.status)&&!r.tx&&admin.id===r.handler){
    html+="<strong>"+words("仅核查原交易，切勿重复转账。","Check the original transaction. Never send twice.")+"</strong>"+
      action("register","登记交易哈希","Register hash",input("tx",["原交易哈希","Transaction hash"]));
    if(r.status==="processing") html+=action("uncertain","转入待核查","Flag as uncertain",note);
  }
  if(r.status==="checking"&&(!r.tx||r.note==="failed")) html+=action("resolve","确认未转出并释放","Close and release",note+
    '<label><input type="checkbox" required name="final" value="yes">'+words("已核查原交易或托管记录，确认未转出且已不可能执行","Verified no payout occurred and execution is no longer possible")+'</label>');
  return html;
}

async function history(context,admin,user) {
  const {db,url}=context;
  const search=(url.searchParams.get("q")||"").trim().slice(0,100);
  const status=url.searchParams.get("status")||"";
  const filter=` FROM withdrawals w JOIN users u ON u.id=w.applicant
    WHERE (?1=0 OR w.applicant=?1) AND (?2='' OR w.status=?2 OR (?2='active' AND w.status NOT IN ('paid','released'))) AND (?4='' OR w.id=?4)
    AND (?3='' OR w.id=?3 OR instr(lower(u.email),lower(?3)) OR instr(lower(u.username),lower(?3))
      OR upper(?3)=printf('U%05d',u.id) OR ?3=cast(u.id as text))`;
  const args=[user?.id??0,status,search,admin?url.searchParams.get("id")||"":""];
  const {total}=await db.prepare("SELECT count(*) total"+filter).bind(...args).first();
  const n=Math.min(pageNumber(url),Math.max(1,Math.ceil(total/15)));
  const {results}=await db.prepare("SELECT w.*,u.username,u.email"+filter+
    " ORDER BY w.created DESC,w.id DESC LIMIT 15 OFFSET ?5").bind(...args,(n-1)*15).all();
  let html='<form method="get">'+(admin?input("q",["申请号、UID、用户名或邮箱","Request, UID, name or email"],"text",{optional:true,value:search}):"")+
    select("status",["状态","Status"],admin?{active:["待处理","Active"],...states}:states,status,["全部","All"],false)+submit("筛选","Filter")+"</form>";

  for (const r of results) {
    const address=a=>displayAddress(r.network,a);
    html+="<article><h2>"+(admin?'<a href="?id='+r.id+'">#'+r.id+'</a>':"#"+r.id)+" · "+words(...states[r.status])+"</h2>"+
      item("申请时间","Requested",stamp(r.created))+
      (admin?item("申请人","Applicant",identity(r.applicant,r.username,r.email))+
        "<p>"+words("独立提现，关联买家与商家不适用","Standalone withdrawal. Linked buyer and seller not applicable.")+"</p>":"")+
      "<p>"+words(...networks[r.network])+"</p>"+
      item("申请金额","Requested",amount(r.amount))+item("手续费","Fee",amount(r.status==="released"?0:r.fee))+
      (r.status==="released" ? item("已释放","Released",amount(r.amount)) :
        r.status==="paid" ? item("链上确认到账","Confirmed payout",amount(r.amount-r.fee)) :
        item("预计净到账","Estimated net",amount(r.amount-r.fee)))+item("收款地址","Recipient",await address(r.recipient))+
      item("测试代币合约","Test token contract",await address(r.token))+
      (admin?item("指定出款钱包","Source wallet",await address(r.sender)):"")+
      (r.tx?item("交易哈希","Transaction",r.tx):"")+
      (r.confirmed_block?item("确认区块","Block",r.confirmed_block):"");
    if(Object.hasOwn(reasons,r.note)&&!r.operator) html+="<p>"+words(...reasons[r.note])+"</p>";
    const historyURL=new URL(url);
    historyURL.search=new URLSearchParams({id:r.id,history:"1"});
    const expanded=admin && url.searchParams.get("history")==="1";
    const historyPage=expanded?pageNumber(url):1;
    const events=await db.prepare("SELECT *,count(*) OVER() total FROM withdrawal_events WHERE withdrawal=? ORDER BY occurred DESC,id DESC LIMIT ? OFFSET ?")
      .bind(r.id,admin?10:-1,(historyPage-1)*10).all();
    html+=(expanded?"<details open>":"<details>")+"<summary>"+words("处理记录","History")+"</summary>"+events.results.map(e=>
      "<p>"+stamp(e.occurred)+" · "+words(...states[e.status])+
      (admin?" · "+(e.actor?escape(e.actor_name)+" "+uid(e.actor,"A"):e.actor_name==="系统"?words("系统","System"):escape(e.actor_name))+
        " · "+escape(e.note)+" · "+escape(e.tx):"")+"</p>").join("")+(admin?pager(historyURL,historyPage,events.results[0]?.total||0,10):"")+"</details>";
    if(admin) html+=controls(r,admin);
    html+="</article>";
  }
  return html+(total?"":words("暂无提现记录","No withdrawals"))+pager(url,n,total,15);
}

async function credits({db,url},user) {
  const where=` FROM (SELECT beneficiary,credit,posted,order_id,reason FROM settlements
    UNION ALL SELECT user_id,amount,created,NULL,'fixture' FROM staging_credits) c
    JOIN users u ON u.id=c.beneficiary LEFT JOIN orders o ON o.id=c.order_id
    LEFT JOIN users b ON b.id=o.buyer LEFT JOIN users s ON s.id=o.seller
    WHERE (?1=0 OR c.beneficiary=?1) AND (?2='' OR instr(lower(u.email),lower(?2)) OR instr(lower(u.username),lower(?2))
      OR instr(lower(b.email),lower(?2)) OR instr(lower(s.email),lower(?2))
      OR instr(lower(b.username),lower(?2)) OR instr(lower(s.username),lower(?2))
      OR upper(?2) IN (printf('U%05d',u.id),printf('U%05d',b.id),printf('U%05d',s.id))
      OR ?2 IN (cast(u.id as text),cast(b.id as text),cast(s.id as text)))`;
  const q=user?"":(url.searchParams.get("q")||"").trim().slice(0,100);
  const args=[user?.id??0,q];
  const {total}=await db.prepare("SELECT count(*) total"+where).bind(...args).first();
  const n=Math.min(pageNumber(url),Math.max(1,Math.ceil(total/20)));
  const {results}=await db.prepare(`SELECT c.*,u.username,u.email,o.buyer,o.seller,b.username bn,b.email be,s.username sn,s.email se`+
    where+" ORDER BY posted DESC,order_id DESC,beneficiary DESC LIMIT 20 OFFSET ?3").bind(...args,(n-1)*20).all();
  const names={confirmed:["买家确认放款","Buyer confirmation"],timeout:["到期放款","Auto release"],refund:["全额退款","Refund"],fixture:["预发测试额度","Test fixture"]};
  return (user?"":'<form method="get">'+hidden("view","credits")+input("q",["UID、用户名或邮箱","UID, name or email"],"text",{value:q,optional:true})+submit("查询","Search")+"</form>")+
    (total?"":words("暂无入账","No credits"))+results.map(r=>"<article>"+words(...names[r.reason])+" · "+amount(r.credit)+" · "+stamp(r.posted)+
      (user?(r.order_id?orderLink(r.order_id):""):item("入账人","Beneficiary",identity(r.beneficiary,r.username,r.email))+
        (r.order_id?"#"+r.order_id+item("买家","Buyer",identity(r.buyer,r.bn,r.be))+item("商家","Seller",identity(r.seller,r.sn,r.se)):""))+"</article>").join("")+pager(url,n,total);
}

export async function financePage(context,user,admin) {
  const {db,url,env}=context;
  const row=await db.prepare(user?"SELECT * FROM funds WHERE id=?1":
    "SELECT coalesce(sum(available),0) available,coalesce(sum(reserved),0) reserved,coalesce(sum(withdrawn),0) withdrawn,coalesce(sum(fees),0) fees FROM funds WHERE ?1=0")
    .bind(user?.id??0).first();
  let html=summary(row);
  if(user) {
    const options=Object.fromEntries(configurations(env).map(c=>[c.network,networks[c.network]]));
    html+='<details class="payout"><summary>'+words("申请测试提现","Request test withdrawal")+"</summary>"+
      "<p>"+words("金额须大于 2.5 USDT，整笔预留，内扣 2.5 USDT 手续费。仅限测试网。","Testnet only. Reserve more than 2.5 USDT. A 2.5 USDT fee is deducted.")+"</p>"+
      form("/api/withdrawals",hidden("submission",randomToken(16))+select("network",["网络","Network"],options,"")+
        input("recipient",["测试收款地址","Test recipient"])+input("amount",["申请金额（USDT）","Amount (USDT)"])+
        "<p>"+words("预计净到账","Estimated net")+" <strong data-net>—</strong></p>"+submit("核对并申请","Review and submit"),"data-payout")+"</details>";
  } else if(admin.permissions.includes("payments.read")) {
    html+='<a href="/admin/payments">'+words("链上入账流水","Incoming transfers")+'</a>';
  }
  html+='<p><a href="?view=credits">'+words("收入与退款","Credits and refunds")+'</a> · <a href="?view=requests">'+words("提现记录","Withdrawals")+'</a></p>';
  const showCredits=url.searchParams.get("view")==="credits"||(user&&!url.searchParams.has("view")&&!url.searchParams.has("status"));
  if(showCredits) html+="<h2>"+words("收入与退款","Credits and refunds")+"</h2>"+await credits(context,user);
  if(url.searchParams.get("view")!=="credits") html+="<h2>"+words("提现记录","Withdrawals")+"</h2>"+await history(context,admin,user);
  return page(user?["资金中心","Balance"]:["资金与提现管理","Funds and withdrawals"],html,!!admin);
}

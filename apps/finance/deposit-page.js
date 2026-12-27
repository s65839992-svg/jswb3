import { escape,form,hidden,input,submit,words } from "../ui/layout.js";
import { uid } from "../worker/auth/http.js";
import { money,stamp,pager,pageNumber } from "../orders/views.js";
import { displayAddress } from "../orders/chain.js";
import { select } from "../listings/views.js";

const states={
  ready:["待申请","Ready"],pending:["待超级管理员审批","Awaiting approval"],rejected:["已驳回","Rejected"],
  credited:["已计入可提现余额","Credited"],approved:["已批准，待领取退款","Approved for refund"],
  processing:["已领取，待登记退款","Claimed"],broadcast:["已登记，待核链","Checking receipt"],
  checking:["待核查，禁止重复转账","Investigate. Do not resend."],refunded:["原路退款已核销","Refund confirmed"]
};
const line=(zh,en,value)=>"<p>"+words(zh,en)+" · "+escape(String(value))+"</p>";
export async function depositPage({db,url,manager:a}){
  const title=["异常款处置","Deposit actions"];
  const id=url.searchParams.get("id")||"";
  const status=url.searchParams.get("status")||"";
  const from=` FROM chain_events e LEFT JOIN disposable_deposits v ON e.rowid=v.ref
    LEFT JOIN deposit_actions d ON d.id=(SELECT max(x.id) FROM deposit_actions x
      WHERE x.tx=e.tx AND x.network=e.network AND x.event_index=e.event_index)
    WHERE (v.ref IS NOT NULL OR d.id IS NOT NULL) AND (?1='' OR e.rowid=?1)
      AND (?2='' OR coalesce(d.state,'ready')=?2)`;
  const total=await db.prepare("SELECT count(*) n"+from).bind(id,status).first("n");
  const n=Math.min(pageNumber(url),Math.max(1,Math.ceil(total/15)));
  const {results}=await db.prepare(`SELECT d.*,e.rowid ref,e.network chain,e.tx hash,e.event_index idx,
    e.final_micros amount,e.status original,e.order_id,v.ref eligible`+from+
    " ORDER BY coalesce(d.requested,e.block_time) DESC,e.rowid DESC LIMIT 15 OFFSET ?3").bind(id,status,(n-1)*15).all();
  let content='<form method="get">'+input("id",["入账流水号","Deposit ID"],"number",{value:id,optional:true})+
    select("status",["状态","Status"],states,status,["全部","All"],false)+submit("查询","Filter")+"</form>"+
    words("先复核入账，再核实付款人归属。余额入账和原路退款只能完成一种。","Review the deposit and verify ownership. Choose either credit or refund.");
  const canRequest=!a.owner&&a.permissions.includes("withdrawals.review");
  content+=line("当前角色","Current role",a.role_name);
  if(a.owner) content+='<p>'+words("超级管理员负责审批，不能发起申请。请在顶部退出后台，以提现审核员登录后打开本页。申请提交后，切回超级管理员审批。","Super admins approve requests. Sign out at the top, reopen this page as a withdrawal reviewer to apply, then switch back to approve.")+'</p>';
  else if(!canRequest) content+='<p>'+words("当前角色无申请权限。请退出后台，以提现审核员登录后打开本页。","Sign out and reopen this page as a withdrawal reviewer to request a credit.")+'</p>';
  else content+='<p>'+words("请在待申请流水下填写收款用户 UID 和核查依据，勾选确认后点击「申请计入可提现余额」。","Enter the beneficiary UID and evidence on a ready deposit, confirm and select Request balance credit.")+'</p>';
  for(const r of results){
    const make=(action,fields,label,check)=>form("/api/admin/deposit",hidden("ref",r.ref)+hidden("id",r.id||"")+
      hidden("expectedAdmin",a.uid)+hidden("action",action)+fields+
      '<label><input type="checkbox" name="verified" value="yes" required>'+words(...check)+'</label>'+
      submit(...label),'data-release data-operator="'+escape(a.uid)+'"');
    const evidence=input("reason",["核查依据（勿填密钥）","Evidence (no secrets)"]);
    const verify=["已核实付款归属、处置方向、金额及无重复付款","I verified ownership, destination, amount and no prior payment"];
    content+='<article><h2><a href="?id='+r.ref+'">#'+r.ref+'</a> · '+words(...states[r.state||"ready"])+"</h2>"+
      line("金额","Amount",money(r.amount)+" USDT")+line("链与原交易","Network and transaction",r.chain+" · "+r.hash+" #"+r.idx)+
      line("关联订单","Linked order",r.order_id?"#"+r.order_id:"—");
    if(r.id){
      content+=line("处置单","Action","#"+r.id)+"<strong>"+words(...(r.kind==="credit"?["计入可提现余额","Balance credit"]:["原路退款","Return to sender"]))+"</strong>"+
        line("原转出地址","Original sender",await displayAddress(r.chain,r.source))+
        (r.beneficiary?line("收款用户","Beneficiary",uid(r.beneficiary)):"")+
        line("申请人","Applicant",uid(r.applicant,"A")+" · "+stamp(r.requested))+line("依据","Evidence",r.evidence)+
        (r.approver?line("审批人","Approver",uid(r.approver,"A")+" · "+r.decision):"")+
        (r.handler?line("退款经办人","Operator",uid(r.handler,"A")):"")+
        (r.refund_tx?line("退款交易","Refund transaction",r.refund_tx):"")+
        (r.issue?line("核查原因","Review reason",r.issue):"")+(r.posted?line("完成时间","Completed",stamp(r.posted)):"");
    }
    if(r.eligible&&(!r.id||r.state==="rejected")&&canRequest){
      const source=hidden("previous",r.id||0)+hidden("tx",r.hash)+hidden("index",r.idx);
      content+=make("request",source+hidden("kind","credit")+input("beneficiary",["收款用户 UID（U 开头）","Beneficiary UID (U…)"])+evidence,
        ["申请计入可提现余额","Request balance credit"],verify)+
        '<details><summary>'+words("改用原路退款","Return funds instead")+"</summary>"+
        make("request",source+hidden("kind","refund")+evidence,["申请全额原路退款","Request full refund"],
          ["已确认原地址可直接收款，非交易所或中转地址，未重复付款","Verified direct return address, no exchange or intermediary, no previous payment"])+"</details>";
    }
    if(r.state==="pending"&&a.owner&&a.id!==r.applicant){
      if(r.eligible) content+=make("approve",evidence,r.kind==="credit"?["批准并计入余额","Approve credit"]:["批准原路退款","Approve refund"],verify);
      content+=make("reject",evidence,["驳回","Reject"],["确认驳回，不划转","Reject without moving funds"]);
    }
    if(a.permissions.includes("withdrawals.manage")&&![r.applicant,r.approver].includes(a.id)){
      if(r.state==="approved") content+=make("claim","",["领取退款","Claim refund"],verify);
      if(["processing","checking"].includes(r.state)&&r.handler===a.id&&!r.refund_tx){
        content+=words("仅用授权钱包原链原币退回原转出地址，网络费另付。若已转账只登记原哈希。","Use an authorized wallet, original network and token. Pay gas separately. Never resend.")+
          make("register",input("hash",["退款哈希","Refund hash"]),["登记退款哈希","Register refund"],verify);
      }
    }
    content+="</article>";
  }
  return {title,heading:title,admin:true,content:content+(total?pager(url,n,total,15):words("暂无可处置记录","No eligible deposits"))};
}

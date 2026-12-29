import { remedies,correctableHash } from "./recovery.js";
import { wallets } from "./wallets.js";
import { parameters, units } from "../admin/parameters.js";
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
  returned:["出款异常回流 · 实际收款地址为平台钱包，禁止重转","Returned to platform wallet. Do not resend."],
  external:["外部收款地址不符，须调查损失","Wrong external recipient. Investigate loss."],
  excess:["转账超额，待核查差额","Overpayment under review"],
  short:["转账不足，待核查差额","Shortfall under review"],
  excess_reviewed:["超额已复核，按原申请结清","Excess reviewed, original request settled"],
  corrected:["已补登记，等待重新查链","Reference corrected, awaiting chain check"],
  retry_approved:["已批准重新领取，按本次应付金额操作","Approved for a new claim. Use the outstanding amount."],
  unauthorized:["出款地址未获授权，保持预留，切勿重转","Unauthorized sender. Held for review. Do not resend."],
  reviewed:["已双人复核并链上确认","Confirmed after dual review"],
  mismatch:["链上信息不匹配","Transfer mismatch"],configuration:["核对网络配置","Check network configuration"],
  waiting:["等待最终确认","Awaiting finality"],unavailable:["回执暂不可用","Receipt unavailable"],
  confirmed:["链上已确认","Confirmed on chain"],failed:["链上交易失败","Failed on chain"],
  timeout:["未登记交易，需核查","Missing transaction reference"]
};
const item=(zh,en,value)=>'<p class="money-line">'+words(zh,en)+"<b>"+escape(value)+"</b></p>";
const amount=n=>money(n)+" USDT";
const page=(title,content,admin=false)=>({title,heading:title,content,admin});
const identity=(zh,en,id,name,email)=>
  item(zh+" UID",en+" UID",uid(id))+item(zh+"用户名",en+" username",name||"—")+item(zh+"邮箱",en+" email",email||"—");
function summary(r,admin){
  return '<section class="balances">'+(admin?'<a href="?view=holders">':"")+item("可提现余额（仅测试记账）","Available (test only)",amount(r.available))+(admin?"</a>":"")+
    item("预留中","Reserved",amount(r.reserved))+item("累计提现（含手续费）","Settled including fees",amount(r.withdrawn))+
    item("累计手续费","Fees",amount(r.fees))+'</section>';
}

function financeForm(admin,endpoint,fields) {
  const who=escape(admin.username+" · "+admin.uid+" · "+admin.role_name);
  return form(endpoint,hidden("expectedAdmin",admin.uid)+fields,'data-release data-operator="'+who+'"');
}

async function walletPanel(context,admin,groups) {
  let html="<details><summary>"+words("出款钱包管理","Payout wallets")+"</summary>";
  for(const c of configurations(context.env)){
    const list=await wallets(context.db,c);
    const options={};
    html+="<h3>"+words(...networks[c.network])+"</h3>";
    for(const w of list){
      const address=await displayAddress(c.network,w.address);
      const label=w===list[0]?["默认","Default"]:["已授权","Authorized"];
      options[w.address]=label.map(v=>v+" · "+address);
      html+=item(...label,address);
      if(admin.owner&&w.id) html+=financeForm(admin,"/api/admin/payout-wallet",hidden("network",c.network)+hidden("action","revoke")+
        hidden("id",w.id)+hidden("address",address)+submit("撤销授权","Revoke"));
    }
    groups.set(c.network,{...c,options});
    if(admin.owner) html+=financeForm(admin,"/api/admin/payout-wallet",hidden("network",c.network)+hidden("action","add")+
      input("address",["授权钱包公开地址（勿填私钥）","Public address only (never a private key)"])+
      select("preferred",["用途","Usage"],{"0":["备用","Additional"],"1":["优先作为默认","Prefer as default"]},"0")+
      submit("授权出款钱包","Authorize wallet"));
  }
  return html+"</details>";
}

const labels={
  retry:["申请重新出款","Request another payout"],supplement:["申请补足差额","Request shortfall payment"],
  excess:["提交超额处理","Review excess payment"],replace:["补登记正确哈希","Correct transaction reference"]
};
function caseFields(r){
  return hidden("id",r.id)+hidden("attempt",r.attempt)+hidden("tx",r.tx)+hidden("kind",r.note);
}
function verification(title){
  return input("reason",title)+
    '<label><input type="checkbox" name="verified" value="yes" required>'+
    words("已核对原交易、实际收款人、款项归属及重复付款风险","I verified the original transaction, recipient, ownership and duplicate payment risk")+'</label>';
}
async function recoveryPanel(r,admin,history) {
  const addr=a=>displayAddress(r.network,a);
  let html="";
  for(const c of history){
    const state=c.decision==="approve"?["已批准","Approved"]:c.decision==="reject"?["已驳回，继续预留","Rejected, hold retained"]:["待超级管理员审批","Pending countersignature"];
    html+='<details'+(!c.decision?' open':'')+'><summary>'+words("异常处理","Exception")+" #"+c.id+" · "+words(...labels[c.resolution])+" · "+words(...state)+"</summary>"+
      item("原交易哈希","Original hash",escape(c.tx))+
      (c.block?item("区块及事件","Block and event",c.block+" · "+(c.event_index??"—")):"")+
      item("异常原因","Exception",words(...(reasons[c.kind]||reasons.mismatch)))+item("原出款人","Operator",uid(c.handler,"A"))+
      item("本次应付","Expected",amount(c.expected))+
      (c.sender?item("实际出款地址","Sender",await addr(c.sender)):"")+
      (c.recipient?item("实际收款地址","Recipient",await addr(c.recipient))+item("实际金额","Transferred",amount(c.micros)):"")+
      (c.replacement?item("更正哈希","Corrected hash",escape(c.replacement)):"")+
      item("核查人","Reviewer",uid(c.reviewer,"A")+" · "+stamp(c.requested))+item("核查依据","Evidence",escape(c.evidence))+
      (c.decision?item("审批人","Decision by",uid(c.approver,"A")+" · "+stamp(c.decided))+item("审批说明","Decision note",escape(c.explanation)):"")+"</details>";
  }
  if(r.status!=="checking"||!r.tx) return html;
  if(r.note==="returned"&&r.return_ref){
    html+=item("关联入账流水","Linked deposit",admin.permissions.includes("payments.read")?
      '<a href="/admin/payments?id='+r.return_ref+'">#'+r.return_ref+'</a>':"#"+r.return_ref);
  }
  const pending=history.find(c=>!c.decision);
  const formFor=fields=>financeForm(admin,"/api/admin/payout-case",caseFields(r)+fields);
  if(pending){
    if(admin.owner&&admin.id!==pending.reviewer&&admin.id!==r.handler)
      html+=formFor(hidden("caseId",pending.id)+select("action",["审批结果","Decision"],{
        approve:["批准并复验","Approve and recheck"],reject:["驳回并保持预留","Reject and retain hold"]},"")+
        verification(["审批依据（勿填密钥）","Decision evidence (no secrets)"])+submit("提交异常审批","Submit decision"));
    return html;
  }
  if(r.note==="returned"&&!r.return_ref) return html+
    words("等待唯一未归属入账匹配，禁止重转。","Awaiting a matching unassigned deposit. Do not resend.");
  if(remedies.has(r.note)&&(admin.owner||admin.id===r.handler))
    return html+words("等待独立提现审核员核查。不得重新转账或释放。","Await independent review. Do not resend or release.");
  if(admin.owner||admin.id===r.handler||!admin.permissions.includes("withdrawals.review")||r.attested)return html;
  const remedy=remedies.get(r.note);
  if(remedy){
    const explanation={
      external:["核查损失、追索与重新出款依据","Document loss, recovery and retry justification"],
      returned:["核查回流归属及重新出款依据（不计收入）","Document returned funds and retry justification (not revenue)"],
      short:["核查已付金额及补款依据","Document partial receipt and shortfall"],
      excess:["核查超额差异与处理依据（仅按原申请结清）","Document excess handling (settle only the original request)"],
      failed:["确认交易失败及重试依据","Verify failure and retry justification"]
    };
    html+=formFor(hidden("action","request")+hidden("resolution",remedy)+verification(explanation[r.note])+submit(...labels[remedy]));
  }
  if(correctableHash.has(r.note)) html+='<details><summary>'+words("仅限登记错哈希，禁止重新付款","Wrong hash only. Do not pay again.")+"</summary>"+
    formFor(hidden("action","request")+hidden("resolution","replace")+input("replacement",["正确的原交易哈希","Correct original transaction hash"])+
    verification(["更正依据","Reason for correction"])+submit(...labels.replace))+"</details>";
  return html;
}

function controls(r,admin,group) {
  const action=(name,zh,en,fields="")=>financeForm(admin,"/api/admin/withdrawal",hidden("id",r.id)+hidden("attempt",r.attempt)+hidden("action",name)+
    fields+submit(zh,en));
  const note=input("note",["处理依据（请勿填写密钥）","Evidence or reason (no secrets)"]);
  const review=admin.permissions.includes("withdrawals.review");
  const manage=admin.permissions.includes("withdrawals.manage");
  if(r.status==="approved"&&r.approver===admin.id) return "";
  if(r.status==="pending"&&review) return action("approve","审核通过","Approve")+action("reject","驳回并释放","Reject and release",note);
  if(r.status==="checking"&&r.note==="unauthorized"&&r.handler!==admin.id){
    if(r.attested===admin.id||r.signed) return "";
    if(!r.attested&&admin.owner&&r.approver===admin.id) return words(
      "请等待提现审核员提交核查依据，再由你最终复核。",
      "Wait for the withdrawal reviewer to submit evidence before you countersign.");
    if(r.attested?!admin.owner:!review) return "";
    return financeForm(admin,"/api/admin/payout-review",hidden("id",r.id)+hidden("stage",r.attested?"countersign":"attest")+
      hidden("sender",r.actual_sender)+hidden("tx",r.tx)+hidden("block",r.confirmed_block)+
      input("reason",["平台出款依据（勿填密钥）","Evidence of platform payout (no secrets)"])+
      '<label><input type="checkbox" name="verified" value="yes" required>'+words("已独立核实平台实际出款及收款人到账","Independently verified platform payment and receipt")+'</label>'+
      (r.attested?submit("复核并等待链上复验","Countersign for recheck"):submit("提交核查依据","Submit review")));
  }
  if(!manage) return "";
  if(r.status==="approved") return group?.token===r.token?action("claim","领取出款任务","Claim payout",
    select("suggested",["建议出款钱包","Suggested wallet"],group.options,Object.keys(group.options)[0])):words(...reasons.configuration);
  let html="";
  if(["processing","checking"].includes(r.status)&&!r.tx&&admin.id===r.handler){
    html+="<strong>"+words("仅核查原交易，切勿重复转账。","Check the original transaction. Never send twice.")+"</strong>"+
      action("register","登记交易哈希","Register hash",input("tx",["原交易哈希","Transaction hash"]));
    if(r.status==="processing") html+=action("uncertain","转入待核查","Flag as uncertain",note);
  }
  if(!r.delivered&&r.status==="checking"&&(!r.tx||r.note==="failed")) html+=action("resolve","确认未转出并释放","Close and release",note+
    '<label><input type="checkbox" required name="final" value="yes">'+words("已核查原交易或托管记录，确认未转出且已不可能执行","Verified no payout occurred and execution is no longer possible")+'</label>');
  return html;
}

// Exclude the handler from both exception review stages. Reviewers must be distinct.
async function reviewTeam(db) {
  const {results}=await db.prepare(`SELECT a.id,a.role_id=1 owner,
    EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='withdrawals.review') reviewer
    FROM admins a JOIN admin_roles r ON r.id=a.role_id
    WHERE a.enabled=1 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='finance.read')`).all();
  return results;
}

function operatorNotice(r,admin,team) {
  if(["released","paid"].includes(r.status)) return "";
  const identity=escape(admin.username+" · "+admin.uid+" · "+admin.role_name);
  let html='<p class="operator-line">'+words("当前操作人","Signed in as")+" · "+identity+"</p>";
  if(r.approver) html+='<p>'+words("审核人","Approved by")+" · "+uid(r.approver,"A")+"</p>";
  if(r.handler) html+='<p>'+words("领取人","Claimed by")+" · "+uid(r.handler,"A")+"</p>";
  if(r.status==="approved"&&r.approver===admin.id) return html+
    '<p class="operator-warning" role="note">'+words("你是本单审核人，不能领取。请由其他有出款权限的管理员领取。",
      "You approved this withdrawal. Another authorized payout operator must claim it.")+"</p>";
  const claiming=r.status==="approved"&&admin.permissions.includes("withdrawals.manage");
  if(!claiming&&!r.handler) return html;
  const handler=r.handler||admin.id;
  const others=team.filter(person=>person.id!==handler);
  const canReview=others.some(o=>o.owner&&others.some(a=>a.reviewer&&a.id!==o.id));
  const warn=(zh,en)=>'<p class="operator-warning" role="note">'+words(zh,en)+'</p>';
  if(!canReview) html+=warn(others.some(a=>a.owner)?"没有两名独立管理员可核查、复核。":"领取人不能复核本单，且没有其他超级管理员可最终复核。",
    others.some(a=>a.owner)?"Two independent reviewers are unavailable.":"The handler cannot countersign. No other eligible super administrator is available.")+
    warn("请勿使用未授权钱包。测试例外出款时，请在领取前切换至独立出款账号。",
      "Do not use an unauthorized wallet. For exception tests, switch to a separate payout account before claiming.");
  return html;
}

async function history(context,admin,user,groups) {
  const {db,url}=context;
  const search=(url.searchParams.get("q")||"").trim().slice(0,100);
  const status=url.searchParams.get("status")||"";
  const filter=` FROM withdrawals w JOIN users u ON u.id=w.applicant
    WHERE ${user?"w.applicant=?1":"?1=0"} AND (?2='' OR w.status=?2 OR (?2='active' AND w.status NOT IN ('paid','released'))) AND (?4='' OR w.id=?4)
    AND (?3='' OR w.id=?3 OR instr(lower(u.email),lower(?3)) OR instr(lower(u.username),lower(?3))
      OR upper(?3)=printf('U%05d',u.id) OR ?3=cast(u.id as text))`;
  const args=[user?.id??0,status,search,admin?url.searchParams.get("id")||"":""];
  const {total}=await db.prepare("SELECT count(*) total"+filter).bind(...args).first();
  const n=Math.min(pageNumber(url),Math.max(1,Math.ceil(total/15)));
  const team=admin&&total?await reviewTeam(db):[];
  const {results}=await db.prepare(`SELECT w.*,u.username,u.email,
    (SELECT actor FROM withdrawal_events WHERE withdrawal=w.id AND status='approved' ORDER BY id DESC LIMIT 1) approver,
    (SELECT ref FROM payout_return_events WHERE withdrawal=w.id) return_ref,
    (SELECT actor FROM payout_reviews WHERE withdrawal=w.id AND stage='attest') attested,
    (SELECT actor FROM payout_reviews WHERE withdrawal=w.id AND stage='countersign') signed,
    (SELECT reason FROM payout_reviews WHERE withdrawal=w.id AND stage='attest') evidence`+filter+
    " ORDER BY w.created DESC,w.id DESC LIMIT 15 OFFSET ?5").bind(...args,(n-1)*15).all();
  let html='<form method="get">'+(admin?input("q",["申请号、UID、用户名或邮箱","Request, UID, name or email"],"text",{optional:true,value:search}):"")+
    select("status",["状态","Status"],admin?{active:["待处理","Active"],...states}:states,status,["全部","All"],false)+submit("筛选","Filter")+"</form>";

  const cases=admin&&results.length?(await db.prepare("SELECT * FROM payout_cases WHERE withdrawal IN ("+
    results.map(()=>"?").join(",")+") ORDER BY id DESC").bind(...results.map(r=>r.id)).all()).results:[];
  for (const r of results) {
    const address=a=>displayAddress(r.network,a);
    html+='<article class="payout-record"><h2>'+(admin?'<a href="?id='+r.id+'">#'+r.id+'</a>':"#"+r.id)+' <span class="state-tag" data-tone="'+(r.status==="paid"?"confirmed":r.status==="released"?"closed":"review")+'">'+words(...states[r.status])+"</span></h2>"+
      item("申请时间","Requested",stamp(r.created))+
      (admin?identity("申请人","Applicant",r.applicant,r.username,r.email)+
        "<p>"+words("独立提现，关联买家与商家不适用","Standalone withdrawal. Linked buyer and seller not applicable.")+"</p>":"")+
      "<p>"+words("提现网络","Network")+" · "+words(...networks[r.network])+"</p>"+
      '<div class="payout-amount">'+item("申请金额","Requested",amount(r.amount))+item("手续费","Fee",amount(r.status==="released"?0:r.fee))+
      (r.status==="released" ? item("已释放","Released",amount(r.amount)) :
        r.status==="paid" ? item("链上确认到账","Confirmed payout",amount(r.note==="excess_reviewed"?r.delivered+r.actual_micros:r.amount-r.fee)) :
        item("预计净到账","Estimated net",amount(r.amount-r.fee)))+"</div>"+item("收款地址","Recipient",await address(r.recipient))+
      item("测试代币合约","Test token contract",await address(r.token))+
      (admin&&r.attempt>1?item("出款轮次","Attempt",String(r.attempt)):"")+
      (admin&&["approved","processing"].includes(r.status)?item("本次应付净额","Outstanding net",amount(r.amount-r.fee-r.delivered)):"")+
      (admin&&r.status==="checking"&&r.tx?'<p class="operator-warning">'+words("保持预留，禁止重复转账。核对原交易后按审批结果处理。","Keep funds held. Do not resend. Verify the original transaction before acting.")+"</p>":"")+
      (admin&&r.delivered?item("此前已到账","Previously received",amount(r.delivered)):"")+
      (admin&&r.actual_recipient?item("链上实际收款地址","Actual on-chain recipient",await address(r.actual_recipient)):"")+
      (admin&&r.actual_micros?item("本次链上金额","On-chain amount",amount(r.actual_micros)):"")+
      (admin&&["short","excess"].includes(r.note)?item("金额差异","Difference",amount(Math.abs(r.actual_micros-(r.amount-r.fee-r.delivered)))):"")+
      (admin&&r.suggested?item("领取时建议钱包","Suggested at claim",await address(r.suggested)):"")+
      (admin&&r.actual_sender?item("实际出款钱包","Actual sender",await address(r.actual_sender)):"")+
      (admin&&r.evidence?item("核查依据","Review evidence",escape(r.evidence)):"")+
      (admin&&r.status==="processing"?words("转账前核对上方授权列表。同网络任一有效授权钱包均可，净额只转一次。","Check the authorized list above. Send the net amount once from any active wallet on this network."):"")+
      (r.tx?item("交易哈希","Transaction",r.tx):"")+
      (r.confirmed_block?r.note==="unavailable"?item("上次确认区块（待复验）","Previous block (recheck pending)",r.confirmed_block):item("确认区块","Block",r.confirmed_block):"");
    if(Object.hasOwn(reasons,r.note)&&(!r.operator||["approved","paid","broadcast"].includes(r.status))) html+="<p>"+words(...reasons[r.note])+"</p>";
    const historyURL=new URL(url);
    historyURL.search=new URLSearchParams({id:r.id,history:"1"});
    const expanded=admin && url.searchParams.get("history")==="1";
    const historyPage=expanded?pageNumber(url):1;
    const events=await db.prepare("SELECT *,count(*) OVER() total FROM withdrawal_events WHERE withdrawal=? ORDER BY occurred DESC,id DESC LIMIT ? OFFSET ?")
      .bind(r.id,admin?10:-1,(historyPage-1)*10).all();
    html+=(expanded?"<details open>":"<details>")+"<summary>"+words("处理记录","History")+"</summary>"+events.results.map(e=>
      "<p><time>"+stamp(e.occurred)+"</time>"+words(...states[e.status])+
      (admin?" · "+words("操作人","Operator")+" "+(e.actor?escape(e.actor_name)+" "+uid(e.actor,"A"):e.actor_name==="系统"?words("系统","System"):escape(e.actor_name))+
        (e.note?" · "+words("备注","Note")+" "+escape(e.note):"")+(e.tx?" · "+words("交易哈希","Transaction hash")+" "+escape(e.tx):""):"")+"</p>").join("")+(admin?pager(historyURL,historyPage,events.results[0]?.total||0,10):"")+"</details>";
    if(admin){
      const history=cases.filter(c=>c.withdrawal===r.id);
      html+=operatorNotice(r,admin,team)+await recoveryPanel(r,admin,history);
      if(!history.some(c=>!c.decision)) html+=controls(r,admin,groups.get(r.network));
    }
    html+="</article>";
  }
  return html+(total?"":words("暂无提现记录","No withdrawals"))+pager(url,n,total,15);
}

async function credits({db,url},user) {
  const where=` FROM (SELECT beneficiary,credit,posted,order_id,reason,NULL AS action_id FROM settlements
    UNION ALL SELECT user_id,amount,created,NULL,'fixture',NULL FROM staging_credits
    UNION ALL SELECT beneficiary,micros,posted,NULL,'deposit',id FROM deposit_actions WHERE state='credited') c
    JOIN users u ON u.id=c.beneficiary LEFT JOIN orders o ON o.id=c.order_id
    LEFT JOIN users b ON b.id=o.buyer LEFT JOIN users s ON s.id=o.seller
    WHERE ${user?"c.beneficiary=?1":"?1=0"} AND (?2='' OR instr(lower(u.email),lower(?2)) OR instr(lower(u.username),lower(?2))
      OR instr(lower(b.email),lower(?2)) OR instr(lower(s.email),lower(?2))
      OR instr(lower(b.username),lower(?2)) OR instr(lower(s.username),lower(?2))
      OR upper(?2) IN (printf('U%05d',u.id),printf('U%05d',b.id),printf('U%05d',s.id))
      OR ?2 IN (cast(u.id as text),cast(b.id as text),cast(s.id as text)))`;
  const q=user?"":(url.searchParams.get("q")||"").trim().slice(0,100);
  const args=[user?.id??0,q];
  const {total}=await db.prepare("SELECT count(*) total"+where).bind(...args).first();
  const n=Math.min(pageNumber(url),Math.max(1,Math.ceil(total/20)));
  const {results}=await db.prepare(`SELECT c.*,u.username,u.email,o.buyer,o.seller,b.username bn,b.email be,s.username sn,s.email se`+
    where+" ORDER BY posted DESC,order_id DESC,beneficiary DESC,action_id DESC LIMIT 20 OFFSET ?3").bind(...args,(n-1)*20).all();
  const names={deposit:["异常款转入可提现余额","Deposit credit"],confirmed:["买家确认放款","Buyer confirmation"],timeout:["到期放款","Auto release"],refund:["全额退款","Refund"],fixture:["预发测试额度","Test fixture"]};
  return (user?"":'<form method="get">'+hidden("view","credits")+input("q",["UID、用户名或邮箱","UID, name or email"],"text",{value:q,optional:true})+submit("查询","Search")+"</form>")+
    (total?"":words("暂无入账","No credits"))+results.map(r=>'<article><p>'+words("入账原因","Reason")+" · "+words(...names[r.reason])+"</p><p>"+words("入账金额","Credit")+" · "+amount(r.credit)+"</p><p>"+words("入账时间","Posted")+" · "+stamp(r.posted)+"</p>"+
      (r.action_id?item("处置编号","Action","#"+r.action_id):"")+(user?(r.order_id?orderLink(r.order_id):""):identity("入账人","Beneficiary",r.beneficiary,r.username,r.email)+
        (r.order_id?item("订单编号","Order ID","#"+r.order_id)+identity("买家","Buyer",r.buyer,r.bn,r.be)+identity("商家","Seller",r.seller,r.sn,r.se):""))+"</article>").join("")+pager(url,n,total);
}

async function holders({db,url}){
  const from=" FROM funds f JOIN users u ON u.id=f.id WHERE f.available>0";
  const total=await db.prepare("SELECT count(*)"+from).first("count(*)");
  const n=Math.min(pageNumber(url),Math.max(1,Math.ceil(total/20)));
  const {results}=await db.prepare("SELECT f.id,u.username,u.email,f.available"+from+
    " ORDER BY f.available DESC,f.id LIMIT 20 OFFSET ?").bind((n-1)*20).all();
  return "<h2>"+words("可提现余额持有人","Available balance holders")+" · "+total+"</h2>"+
    results.map(r=>'<article>'+identity("持有人","Holder",r.id,r.username,r.email)+
      item("可用余额","Available",amount(r.available))+'</article>').join("")+pager(url,n,total);
}

async function activity({db,url},user){
  const actions={confirmed:["买家确认放款","Buyer release"],timeout:["到期放款","Auto release"],
    refund:["全额退款","Refund"],fixture:["预发测试额度","Test credit"],pending:["提现预留","Withdrawal hold"],
    released:["预留释放","Hold released"],paid:["提现结清（含手续费）","Withdrawal paid incl. fees"]};
  const kind=url.searchParams.get("kind")||"",ref=(url.searchParams.get("ref")||"").trim().slice(0,30);
  const from=` FROM (
    SELECT posted ts,reason kind,order_id ref,credit delta,0 held,0 seq FROM settlements WHERE beneficiary=?1
    UNION ALL SELECT created,'fixture',NULL,amount,0,0 FROM staging_credits WHERE user_id=?1
    UNION ALL SELECT e.occurred,e.status,w.id,
      CASE e.status WHEN 'pending' THEN -w.amount WHEN 'released' THEN w.amount ELSE 0 END,
      CASE e.status WHEN 'pending' THEN w.amount ELSE -w.amount END,e.id
      FROM withdrawals w JOIN withdrawal_events e ON e.withdrawal=w.id
      WHERE w.applicant=?1 AND e.status IN ('pending','released','paid')
    ) WHERE (?2='' OR kind=?2) AND (?3='' OR cast(ref AS TEXT)=?3)`;
  const args=[user.id,kind,ref];
  const {total}=await db.prepare("SELECT count(*) total"+from).bind(...args).first();
  const n=Math.min(pageNumber(url),Math.max(1,Math.ceil(total/20)));
  const {results}=await db.prepare("SELECT *"+from+" ORDER BY ts DESC,seq DESC,ref DESC LIMIT 20 OFFSET ?4")
    .bind(...args,(n-1)*20).all();
  const signed=v=>(v<0?"−":v>0?"+":"")+amount(Math.abs(v));
  return "<h2>"+words("资金明细","Balance activity")+'</h2><form method="get">'+hidden("view","activity")+
    select("kind",["类型","Type"],actions,kind,["全部","All"],false)+
    input("ref",["订单号或提现申请号","Order or withdrawal ID"],"search",{optional:true,value:ref})+submit("查询","Search")+"</form>"+
    (total?"":words("暂无资金变动","No activity"))+results.map(r=>'<article class="payout-record"><h2>'+words(...actions[r.kind])+
      (r.ref?" · "+(r.seq?words("提现","Withdrawal"):words("订单","Order"))+" #"+r.ref:"")+"</h2>"+
      item("时间","Time",stamp(r.ts))+item("可提现变动","Available change",signed(r.delta))+
      (r.held?item("预留变动","Reserved change",signed(r.held)):"")+"</article>").join("")+pager(url,n,total);
}

// Scope each input before aggregation. The shared funds view groups every account.
export const personalFunds=`SELECT * FROM (WITH income AS (
  SELECT credit FROM settlements WHERE beneficiary=?1
  UNION ALL SELECT amount FROM staging_credits WHERE user_id=?1
  UNION ALL SELECT micros FROM deposit_actions WHERE beneficiary=?1 AND state='credited'
), debits AS (
  SELECT coalesce(sum(CASE WHEN status='paid' THEN amount END),0) withdrawn,
    coalesce(sum(CASE WHEN status='paid' THEN fee END),0) fees,
    coalesce(sum(CASE WHEN status NOT IN ('paid','released') THEN amount END),0) reserved
  FROM withdrawals WHERE applicant=?1
)
SELECT ?1 id,coalesce((SELECT sum(credit) FROM income),0)-withdrawn-reserved available,
  reserved,withdrawn,fees FROM debits)`;

export async function financePage(context,user,admin) {
  const {db,url,env}=context;
  const row=await db.prepare(user?personalFunds:
    "SELECT coalesce(sum(available),0) available,coalesce(sum(reserved),0) reserved,coalesce(sum(withdrawn),0) withdrawn,coalesce(sum(fees),0) fees FROM funds WHERE ?1=0")
    .bind(user?.id??0).first();
  let html=summary(row,admin);
  const groups=new Map();
  if(admin) html+=await walletPanel(context,admin,groups);
  if(user) {
    const config=await parameters(db);
    const fee=units(config.withdraw_fee);
    const options=Object.fromEntries(configurations(env).filter(c=>context.launch?.stage!=="S2"||c.network!=="TRC20"||context.launch.trc).map(c=>[c.network,networks[c.network]]));
    if(!config.enabled||context.launch?.withdraw===false) html+='<p class="notice">'+words("提现申请已暂停，已有申请可继续查询。","New withdrawals paused. Existing requests remain available.")+'</p>';
    else html+='<details class="payout"><summary>'+words("申请测试提现","Request test withdrawal")+"</summary>"+
      "<p>"+words(`金额须大于单笔手续费 ${fee} USDT，整笔预留，手续费内扣。仅限测试网。`,`Testnet only. Enter more than the ${fee} USDT fee, deducted from the amount reserved.`)+"</p>"+
      form("/api/withdrawals",hidden("fee",config.withdraw_fee)+hidden("submission",randomToken(16))+select("network",["网络","Network"],options,"")+
        input("recipient",["测试收款地址","Test recipient"])+input("amount",["申请金额（USDT）","Amount (USDT)"])+
        "<p>"+words("预计净到账","Estimated net")+" <strong data-net>—</strong></p>"+submit("核对并申请","Review and submit"),"data-payout")+"</details>";
  } else if(admin.permissions.includes("payments.read")) {
    html+='<a href="/admin/payments">'+words("链上入账流水","Incoming transfers")+'</a>';
  }
  html+='<p><a href="?view=credits">'+words("收入与退款","Credits and refunds")+'</a> · <a href="?view=requests">'+words("提现记录","Withdrawals")+'</a></p>';
  const view=url.searchParams.get("view");
  if(user) html+='<a class="btn" href="?view=activity">'+words("资金明细","Balance activity")+'</a>';
  if(admin&&view==="holders") return page(["资金与提现管理","Funds and withdrawals"],html+await holders(context),true);
  if(user&&view==="activity") return page(["资金中心","Balance"],html+await activity(context,user));
  const showCredits=url.searchParams.get("view")==="credits"||(user&&!url.searchParams.has("view")&&!url.searchParams.has("status"));
  if(showCredits) html+="<h2>"+words("收入与退款","Credits and refunds")+"</h2>"+await credits(context,user);
  if(url.searchParams.get("view")!=="credits") html+="<h2>"+words("提现记录","Withdrawals")+"</h2>"+await history(context,admin,user,groups);
  return page(user?["资金中心","Balance"]:["资金与提现管理","Funds and withdrawals"],html,!!admin);
}

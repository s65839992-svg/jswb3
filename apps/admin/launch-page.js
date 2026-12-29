import {escape,words,form,hidden,submit,input} from "../ui/markup.js";
import {operations} from "./launch.js";
import {uid} from "../worker/auth/http.js";

const labels={
  register:["注册","Registration"],publish:["发布","Publishing"],match:["匹配","Matching"],
  quote:["报价","Quotes"],order:["新订单与支付指令","Orders and payment instructions"],
  BEP20:["BEP20 收款","BEP20 collection"],TRC20:["TRC20 收款","TRC20 collection"],
  withdraw:["申请提现","Withdrawal requests"],payout:["领取出款与退款","Payout and refund claims"],
  credit:["自动核销","Automatic credit"],settle:["超时结算","Timeout settlement"]
};

export function notice(row){
  if(!row) return words("开放状态未知，请暂停交易。","Status unavailable. Please pause trading.");
  const stopped=JSON.parse(row.stopped);
  const message={
    sandbox:["预发测试，禁止真实转账。","Staging only. No real transfers."],
    S0:["发布准备中，暂不开放。","Pre-launch. Access is closed."],
    S1:["仅开放展示与发布，交易及资金功能关闭。","Browse and publish only. Trading and funds are disabled."],
    S2:["试运营仅限白名单双方，单笔上限 500 测试 USDT。","Pilot for approved pairs only. Maximum 500 test USDT per order."]
  }[row.stage];
  return '<p role="status"><b>'+escape(row.stage)+'</b> · '+words(...message)+
    (stopped.length?" "+words("已暂停","Paused")+" · "+stopped.map(k=>words(...labels[k])).join(" / "):"")+"</p>";
}

export function launchPage(row,admin,requests=[]){
  const review=admin.owner===false;
  const summary=state=>notice(state)+'<p>BEP20 · TRC20 '+(state.trc?"ON":"OFF")+'</p><p style="overflow-wrap:anywhere">'+
    words("名单","Roster")+' · '+JSON.parse(state.members).map(id=>escape(uid(id))).join(" ")+'</p>';
  const queue=requests.map(r=>{
    const decision=(action,button)=>form("/api/admin/launch/review",
      hidden("id",r.id)+hidden("revision",r.base)+hidden("action",action)+hidden("expectedAdmin",admin.uid)+
      input("reason",["复核意见","Review note"])+submit(...button),"data-refresh data-release data-launch");
    return '<article><h2>'+words("待独立复核","Pending review")+' #'+r.id+' · '+escape(uid(r.applicant,"A"))+'</h2><p>'+
      escape(r.reason)+'</p><p>'+words("到期时间","Expires")+' · '+new Date((r.requested+1800)*1000).toISOString()+'</p>'+
      summary(r)+(review?decision("approve",["批准并生效","Approve and apply"])+decision("reject",["驳回","Reject"]):"")+'</article>';
  }).join("");
  if(review){
    const title=["开放策略独立复核","Independent rollout review"];
    return {title,heading:title,content:'<h2>'+words("当前策略","Current policy")+' #'+row.revision+'</h2>'+summary(row)+
      (queue||words("无待复核申请","No pending requests"))};
  }
  const stopped=JSON.parse(row.stopped);
  const title=["开放与紧急停用","Rollout and emergency controls"];
  const check=(key,zh,en,attrs="required")=>'<label><input type="checkbox" name="'+key+'" '+attrs+'>'+words(zh,en)+'</label>';
  function panel(action,controls,button){
    return form("/api/admin/launch/change",hidden("action",action)+hidden("expectedAdmin",admin.uid)+
      hidden("revision",row.revision)+controls+input("reason",["原因或审批记录（最多 200 字）","Reason or approval reference (200 characters)"])+
      submit(...button),"data-refresh data-release data-launch");
  }
  const approvals=check("approved","已核对放行依据，提交独立复核","Evidence checked, submit for independent review");
  const switches=resume=>{
    const choices=operations.filter(key=>stopped.includes(key)===resume);
    if(!choices.length) return "";
    return panel(resume?"resume":"stop",'<fieldset data-multiple="operations"><legend>'+
      (resume?words("已暂停，勾选恢复","Paused · select to resume"):words("勾选需要暂停的入口","Select actions to pause"))+
      '</legend>'+choices.map(key=>check("operations",...labels[key],'value="'+key+'"')).join("")+'</fieldset>'+
      (resume?approvals+check("reconciled","已核对积压和账差","Backlog and discrepancies reviewed"):""),
      resume?["申请恢复所选","Request restart"]:["紧急停用所选","Pause selected"]);
  };
  const options=["S0","S1","S2"].slice(0,["sandbox","S0","S1","S2"].indexOf(row.stage)+1);
  const config='<label>'+words("目标阶段","Target stage")+'<select name="stage">'+options.map(s=>
    '<option '+(row.stage===s?'selected':'')+'>'+s+'</option>').join("")+'</select></label>'+
    '<label>'+words("S2 白名单，20～50 个 UID，其他阶段留空","S2 roster, 20–50 UIDs. Leave empty otherwise.")+
    '<textarea name="members">'+JSON.parse(row.members).map(id=>uid(id)).join(" ")+'</textarea></label>'+
    check("trc","启用 TRC20","Enable TRC20",row.trc?"checked":"")+
    check("networkApproved","已单独批准 TRC20","TRC20 separately approved","")+approvals;
  return {title,heading:title,content:queue+notice(row)+'<p>#'+row.revision+' · '+escape(row.reason)+'</p>'+
    '<p>'+words("停用只限制后续操作，无法撤回已领取或已签名的出款。","Pausing cannot recall claimed or signed payouts.")+'</p>'+
    switches(false)+switches(true)+'<h2>'+words("阶段与名单","Stage and roster")+'</h2><p>'+
    words("离开预发测试模式后不能切回。S2 交易单笔 / 个人日 / 平台日 / 未结算上限为 500 / 1,000 / 5,000 / 10,000。提现单笔 / 个人日为 500 / 1,000 测试 USDT。",
      "Leaving sandbox is irreversible here. S2 order / user daily / platform daily / exposure limits are 500 / 1,000 / 5,000 / 10,000. Withdrawal / user daily limits are 500 / 1,000 test USDT.")+
    '</p>'+panel("configure",config,["提交策略复核","Submit for review"])};
}

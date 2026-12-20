import { requireAdmin } from "../worker/auth/admin.js";
import { json,requireCondition } from "../worker/auth/http.js";
import { form,hidden,input,submit,words } from "../ui/layout.js";
import { select } from "../listings/views.js";

export const units=value=>String(value/1000000);
export const parameters=db=>db.prepare("SELECT * FROM system_parameters WHERE id=1").first();
const rates={
  market_rate:["挂单担保费率（%）","Marketplace fee (%)"],
  escrow_rate:["独立担保费用（%）","Standalone escrow fee (%)"]
};
const minimums={
  market_min:["挂单交易发布最低金额（USDT）","Minimum listing price or budget (USDT)"],
  escrow_min:["担保交易发布最低金额（USDT）","Minimum escrow principal (USDT)"]
};
const switches={
  market_discount:["挂单交易结算商家金额是否扣除平台优惠","Deduct marketplace discounts from merchant proceeds"],
  escrow_discount:["担保交易结算商家金额是否扣除平台优惠","Deduct escrow discounts from merchant proceeds"],
  withdrawals:["提现开关","Allow new withdrawal requests"]
};
const amounts={
  escrow_fee:["最低费用（独立担保，USDT）","Minimum escrow fee (USDT)"],
  withdraw_fee:["单笔提现手续费（USDT）","Fee per withdrawal (USDT)"]
};

export async function parameterPage({db}){
  const config=await parameters(db);
  const heading=["系统参数","System parameters"];
  return {heading,title:heading,admin:true,content:
    '<section><p>'+words("新参数仅用于新订单、邀请和提现申请。关闭提现不影响已有申请。","New terms apply to new orders, invitations and withdrawals only. Existing withdrawals continue.")+'</p>'+
    '<p>'+words("费率 0–100%，最多两位小数。提现手续费最多六位小数，其余金额最多两位。最低费用仅用于独立担保。扣除优惠时，商家结算金额最低为零，差额由平台承担。","Rates 0–100%, up to two decimals. Withdrawal fees allow six decimals, other amounts two. The minimum fee applies only to standalone escrow. The platform covers any discount beyond merchant proceeds.")+'</p>'+
    form("/api/admin/parameters",hidden("revision",config.revision)+
      Object.entries(rates).map(([key,label])=>input(key,label,"text",{value:config[key]/100})).join("")+
      Object.entries({...amounts,...minimums}).map(([key,label])=>input(key,label,"text",{value:units(config[key])})).join("")+
      Object.entries(switches).map(([key,label])=>select(key,label,{"1":["是","Yes"],"0":["否","No"]},
        String(config[key==="withdrawals"?"enabled":key]))).join("")+
      submit("保存系统参数","Save parameters"),"data-parameters")+"</section>"};
}

function readRate(value){
  requireCondition(typeof value==="string"&&/^(0|[1-9]\d{0,2})(\.\d{1,2})?$/.test(value)&&Number(value)<=100,400,"invalid");
  return Math.round(Number(value)*100);
}
function readFee(value){
  requireCondition(typeof value==="string"&&/^(0|[1-9]\d{0,8})(\.\d{1,6})?$/.test(value),400,"invalid");
  const [whole,fraction=""]=value.split(".");
  return Number(whole+fraction.padEnd(6,"0"));
}
export async function saveParameters(context,body){
  const admin=await requireAdmin(context,"parameters.manage");
  const {db}=context;
  const current=await parameters(db);
  requireCondition(String(current.revision)===body.revision,409,"parameters_changed");
  const fees=Object.keys(amounts).map(k=>readFee(body[k]));
  const flags=Object.keys(switches).map(k=>{
    requireCondition(["0","1"].includes(body[k]),400,"invalid");
    return Number(body[k]);
  });
  const floors=Object.keys(minimums).map(k=>readFee(body[k]));
  requireCondition(floors.every(v=>v>0&&v%10000===0)&&fees[0]%10000===0,400,"invalid");
  const values=[...fees,...flags,...Object.keys(rates).map(k=>readRate(body[k])),...floors];
  const fields=["escrow_fee","withdraw_fee","market_discount","escrow_discount","enabled",...Object.keys(rates),...Object.keys(minimums)];
  const changes=fields.flatMap((key,i)=>{
    const display=v=>i<2||i>=7?units(v)+" USDT":i>=5?v/100+"%":v?"是":"否";
    const title=["担保费","提现手续费","挂单扣优惠","担保扣优惠","提现开关","挂单费率","独立担保费率","挂单发布下限","担保发布下限"][i];
    return current[key]===values[i]?[]:[title+" "+display(current[key])+" → "+display(values[i])];
  });
  if(changes.length){
    const [,log]=await db.batch([
      db.prepare(`UPDATE system_parameters SET escrow_fee=?,withdraw_fee=?,market_discount=?,escrow_discount=?,
        enabled=?,market_rate=?,escrow_rate=?,market_min=?,escrow_min=?,revision=revision+1 WHERE id=1 AND revision=?`).bind(...values,current.revision),
      db.prepare(`INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username)
        SELECT unixepoch(),'parameters.update',?,?,? WHERE changes()=1`).bind(changes.join(" · "),admin.id,admin.username)
    ]);
    requireCondition(log.meta.changes===1,409,"parameters_changed");
  }
  return json({ok:true,destination:"/admin/parameters"});
}

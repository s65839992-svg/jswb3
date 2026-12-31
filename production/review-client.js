const main=document.querySelector("main"),role=main.dataset.role;
const el=(tag,text)=>{const item=document.createElement(tag);item.textContent=text;main.append(item);return item};
const input=(label,type)=>{const field=el("input","");field.placeholder=label;field.type=type;return field};
async function send(path,body){
  try{
    const res=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),redirect:"error"});
    if(!res.ok)throw Error();
    location.replace(path==="/logout"?"/cdn-cgi/access/logout":"/");
  }catch{document.querySelector("[role=status]").textContent="未确认成功，请刷新核对状态。"}
}
async function load(){
  if(role==="login"){
    const password=input("密码","password"),code=input("动态验证码","password");
    el("button","登录").onclick=()=>send("/login",{password:password.value,code:code.value});
    return;
  }
  el("button","退出").onclick=()=>send("/logout",{});
  const {revision,stage,pending,locked}=await (await fetch("/state",{redirect:"error"})).json();
  const target=stage==="S0"?"S1":"S0";
  el("p",(role==="owner"?"超级管理员":"阶段复核人")+" · 当前 "+stage+" · 版本 "+revision);
  if(locked)return el("p","身份验证成功。S0 锁生效中，暂不接受申请或复核。");
  el("p",target==="S1"?"目标 S1。公开注册及信息发布，协议同步生效，交易和资金保持关闭。":"目标 S0。停止公众访问，保留数据。");
  if(pending)el("p","申请 #"+pending.id+" · "+pending.reason+" · 到期 "+new Date((pending.requested+1800)*1000).toLocaleString());
  if(role==="owner"&&pending||role==="reviewer"&&!pending)return;
  const reason=input("必填理由","text");
  for(const [label,verdict] of role==="owner"?[["提交申请","apply"]]:[["批准","approve"],["驳回","reject"]]){
    el("button",label).onclick=()=>{
      if(reason.value.trim()&&confirm("确认"+label+"目标 "+target+" 的申请？"))
        send(role==="owner"?"/apply":"/decide",{revision,target,id:pending?.id,reason:reason.value,verdict});
    };
  }
}
load().catch(()=>el("p","请重新登录。"));

"use strict";

const messages = {
  registration_expired:["注册验证已失效，请返回登录并重新验证。","Registration expired. Return to sign-in and verify again."],
  registration_changed:["协议或隐私政策已更新，请刷新页面重新阅读。","The terms or privacy notice changed. Refresh and review them again."],
  registration_required:["请确认用户协议并阅读隐私政策。","Accept the terms and acknowledge the privacy notice."],
  withdraw_self_claim:["你已审核本单，请由其他有出款权限的管理员领取。","You approved this request. Another authorized payout operator must claim it."],
  admin_changed:["当前登录账号与页面不一致。请刷新页面，核对账号后再操作。","The signed-in account changed. Refresh and verify the account."],
  price_conflict:["订单或付款状态已变化，或暂时无法生成新付款金额。请刷新后核对。","Order changed or no new payment amount is available. Refresh and check."],
  price_invalid:["请修改本金或费用，金额最多 6 位小数。商家承担时费用不得超过本金。","Change principal or fee. Use up to 6 decimals. Seller fee cannot exceed principal."],
  match_contact:["请填写联系方式，最多 120 个字符。","Enter your contact details (up to 120 characters)."],
  parameters_changed:["参数已更新，请刷新后重新核对。","Parameters changed. Refresh and review."],
  withdraw_paused:["提现申请已暂停。","New withdrawals paused."],
  amount_invalid:["金额必须大于单笔提现手续费，最多 6 位小数。","Enter more than the withdrawal fee with up to six decimals."],
  address_invalid:["请核对网络和收款地址。","Check the network and recipient address."],
  balance_low:["可提现余额不足或申请已变化，请刷新。","Insufficient available funds or request changed. Refresh."],
  withdraw_conflict:["状态已变化或交易哈希已使用，请核查原申请。","State changed or hash already used. Check the original request."],
  delivery_period:["交付期限请填写整数天或小时，如 3 天。","Use whole days or hours, e.g. 3 days."],
  login_unknown:["未收到登录确认。请刷新核对登录状态，若仍未登录，请重新登录。","Sign-in unconfirmed. Refresh to check your session before signing in again."],
  mail_unknown:["未收到发送确认，请先查看邮箱和垃圾邮件，稍后再试。","Delivery unconfirmed. Check your inbox and spam before retrying."],
  offline:["网络已断开。已保留当前页面内容，请联网后核对状态再提交。","Offline. Your entries remain on this page. Check the status before retrying."],
  case_unknown:["未收到售后提交确认，请先查看订单状态，勿重复提交。","Case submission unconfirmed. Check the order before submitting again."],
  upload_expired:["续传已过期，尚未提交申请。请手动重试以重新上传所有截图。","Resume expired. No case was submitted. Retry manually to upload all screenshots again."],
  upload_interrupted:["截图上传中断，尚未提交申请。请保留本页，联网后重试。","Upload interrupted. No case was submitted. Keep this page open and retry when connected."],
  images:["最多 10 张 PNG、JPEG 或 WebP 截图，每张不超过 5 MB。","Up to 10 PNG, JPEG or WebP images, 5 MB each."],
  match_type:["请先选择联系方式类型","Choose a contact type first"],
  invite_same:["请检查买家/商家邮箱是否正确，请输入正确的邮箱。","Check the buyer and merchant emails and enter the correct addresses."],
  invite_invalid: ["您输入的买家/商家邮箱不存在，请输入正确的邮箱。", "The buyer or merchant email was not found. Enter the correct email address."],
  deposit_rpc:["链上凭证暂不可用，处置未生效，请稍后重试。","Receipt unavailable. No action taken. Retry later."],
  deposit_proof:["凭证或原转出地址未通过验证，请暂停处置。","Receipt or source verification failed. Stop and investigate."],
  deposit_conflict:["状态已变化、用户不可用或交易被占用，请刷新核查，切勿重转。","State changed, user unavailable or transfer locked. Refresh. Never resend."],
  correction_rpc:["无法读取链上凭证，补单未生效。请稍后刷新再核对。","Unable to read receipt. No correction applied. Refresh and recheck later."],
  correction_evidence:["凭证与链上记录不符或未最终确认，补单未生效。","Evidence differs or is not final. No correction applied."],
  payout_config:["网络或代币配置不匹配，审批未生效，请核查配置。","Network or token configuration mismatch. Approval not applied."],
  payout_limit:["测试网节点限流，审批未生效。请稍后刷新重试，勿转账。","RPC rate limited. Approval not applied. Refresh later. Do not transfer."],
  payout_rpc:["未能读取有效链上凭证，审批未生效。请稍后刷新重试，勿转账。","Unable to read chain evidence. Approval not applied. Refresh later. Do not transfer."],
  payout_waiting:["原交易尚未最终确认，请保持预留。","Original transaction not final. Keep the hold."],
  payout_evidence:["链上复验与原凭证不一致，请暂停出款并核查。","On-chain evidence differs. Suspend payout and investigate."],
  chain_unavailable: ["测试网暂不可用或金额已被占用，请稍后重试。", "Network or amount unavailable. Try again later."],
  invalid: ["请检查输入。", "Check your input."],
  invalid_email: ["请输入有效邮箱。", "Enter a valid email address."],
  link_blocked: ["无法关联。请核对原账户邮箱、当前登录身份及该渠道是否已被绑定。未转移任何余额。","Unable to link. Check the original email, current identity and existing provider links. No funds moved."],
  invalid_code: ["验证码错误、过期或已使用。", "The code is incorrect, expired or already used."],
  credentials: ["登录凭证无效。", "The sign-in credentials are invalid."],
  password_length: ["密码须为 12–128 个字符。", "Use a password with 12–128 characters."],
  email_unavailable: ["邮件服务暂不可用。", "Email is unavailable."],
  admin_unavailable: ["管理员凭证尚未配置。", "Administrator credentials are unavailable."],
  launch_changed: ["配置已更新或名单无效，请刷新并核对。","Refresh and verify the current policy and roster."],
  launch_paused: ["当前阶段、账户资格或暂停设置不允许此操作。","This action is unavailable under the current stage, eligibility or pause settings."],
  launch_limit: ["已超过交易、提现或未结算限额。","A trading, withdrawal or outstanding balance limit was exceeded."],
  email_conflict: ["此邮箱已有归属，请联系客服核验。", "This email already belongs to an account. Contact support for verification."],
  email_already_bound: ["该账号已有验证邮箱。", "This account already has a verified email."],
  rate: ["操作过于频繁，请稍后再试。", "Too many attempts. Try again later."],
  forbidden: ["当前账号没有这项权限。", "Your account does not have permission."],
  evidence_conflict: ["该位置已有截图，原图已保留。本次未提交申请，请核对截图后重新提交。", "A screenshot already occupies this slot. The original was kept. This attempt stopped before submission. Check your files and retry."],
  conflict: ["资料已变化或编号已占用，请刷新重试。", "The record changed or is already in use. Refresh and retry."],
  login_required: ["请先登录。", "Sign in to continue."],
  admin_login: ["请重新登录后台。", "Sign in to the admin area again."],
  sent: ["验证码已发送。", "Verification code sent."],
  listing_invalid: ["请填写标题、联系方式及必填选项。", "Fill in the title, contact details, and required options."],
  listing_regions: ["请至少选择一个上架地区。", "Choose at least one region."],
  listing_number: ["请检查金额或交付、质保时长。", "Check the amounts and delivery or warranty durations."],
  listing_budget: ["最低预算不能高于最高预算。", "The minimum budget cannot exceed the maximum."],
  listing_exclusive: ["任意更换 H5 链接与原生包上架只能选择一项。", "Choose at most one of changing the H5 URL and native app publishing."],
  match_state: ["匹配状态已变化或当前操作不可用，请刷新。", "This action is no longer available. Refresh the page."],
  listing_state: ["挂单状态已变化，请刷新。", "The listing status changed. Refresh the page."],
  verify_email: ["请先验证邮箱。", "Verify your email first."],
  copied: ["已复制。", "Copied."],
  done: ["操作成功。", "Changes saved."],
  error: ["操作暂未完成，请重试。", "The request could not be completed. Try again."],
};

function localize(zh, en) {
  return document.body.dataset.locale === "en" ? en : zh;
}

function copyFor(element, zh, en) {
  element.dataset.zh = zh;
  element.dataset.en = en;
  element.textContent = localize(zh, en);
  return element;
}

// Translate the message and action independently so switching languages
// never replaces the link or progress indicator with plain text.
function richFeedback(output,zh,en){
  delete output.dataset.zh;
  delete output.dataset.en;
  output.dataset.error=true;
  output.replaceChildren(copyFor(make("span"),zh,en));
}

function feedback(output, code, error = false) {
  copyFor(output, ...(messages[code] ?? messages.error));
  output.dataset.error = error;
}

document.querySelector("#language").addEventListener("click", async event => {
  const button = event.currentTarget;
  button.disabled = true;
  const next = localize("en", "zh");
  try {
    const response = await fetch("/api/language?lang=" + next);
    if (!response.ok) throw Error("language");
    document.querySelector("#language-status")?.remove();
    document.body.dataset.locale = next;
    document.documentElement.lang = next === "en" ? "en" : "zh-CN";
    document.title = localize(document.body.dataset.titleZh, document.body.dataset.titleEn);
    button.lang = next === "en" ? "zh-CN" : "en";
    button.textContent = document.querySelector(".top") ? localize("EN", "中文") : localize("English", "简体中文");
    for (const target of document.querySelectorAll("[data-zh][data-en]")) {
      target.textContent = localize(target.dataset.zh, target.dataset.en);
    }
    button.dispatchEvent(new Event("translated"));
    const url = new URL(location.href);
    url.searchParams.delete("lang");
    history.replaceState(null, "", url);
  } catch {
    const status=document.querySelector("#language-status")||document.createElement("p");
    status.id="language-status";
    status.setAttribute("role","alert");
    copyFor(status,"语言切换失败，请重试。","Language change failed. Please retry.");
    document.querySelector("main").prepend(status);
  } finally {
    button.disabled = false;
  }
});

async function timedJson(url,options,ms) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),ms);
  try {
    const response=await fetch(url,{...options,redirect:"error",signal:controller.signal});
    return {response,result:await response.json()};
  } finally {
    clearTimeout(timer);
  }
}

async function api(endpoint, body) {
  const options=body == null ? undefined : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  };
  if(endpoint==="/api/orders/dispute"){
    if(navigator.onLine===false)throw Error("offline");
    const {response,result}=await timedJson(endpoint,options,20000).catch(()=>{throw Error("case_unknown");});
    if(response.status>=400&&response.status<500&&result?.error)throw Error(result.error);
    if(!response.ok||result?.ok!==true||result.destination!=="/orders/"+body.id)throw Error("case_unknown");
    return result;
  }
  const login=endpoint==="/api/user/login";
  if(login||endpoint==="/api/email/code"){
    const unknown=login?"login_unknown":"mail_unknown";
    const {response,result}=await timedJson(endpoint,options,20000).catch(()=>{throw Error(unknown);});
    if(!response.ok)throw Error(result?.error||unknown);
    if(result?.ok!==true||login&&(typeof result.destination!=="string"||
       !result.destination.startsWith("/")||new URL(result.destination,location.href).origin!==location.origin))
      throw Error(unknown);
    return login?result:{ok:true};
  }
  const response=await fetch(endpoint,options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function payload(form) {
  const values = Object.fromEntries(new FormData(form));
  for (const element of form.querySelectorAll('input[type="number"]')) {
    values[element.name] = element.value ? Number(element.value) : null;
  }
  for (const name of ["enabled", "frozen"]) {
    if (form.elements[name]) values[name] = form.elements[name].checked;
  }
  if (form.querySelector('[name="permissions"]')) {
    values.permissions = new FormData(form).getAll("permissions");
  }
  for (const group of form.querySelectorAll("[data-multiple]")) {
    const name = group.dataset.multiple;
    values[name] = new FormData(form).getAll(name);
  }
  if(form.hasAttribute("data-launch")){
    values.revision=Number(values.revision);
    if(values.id) values.id=Number(values.id);
    if(values.action==="configure") values.members=values.members.split(/[\s,，]+/).filter(Boolean);
    for(const key of ["approved","trc","networkApproved","reconciled"]) values[key]=values[key]==="on";
  }
  values.language = document.body.dataset.locale;
  return values;
}

function netAmount(value,fee) {
  if(!/^(0|[1-9]\d{0,8})(\.\d{1,6})?$/.test(value)) return "";
  const [a,b=""]=value.split(".");
  const n=Number(a+b.padEnd(6,"0"))-Number(fee);
  return n>0?(n/1000000).toFixed(6):"";
}
document.addEventListener("input",event=>{
  const form=event.target.closest("form[data-payout]");
  if(form) form.querySelector("[data-net]").textContent=netAmount(form.elements.amount.value,form.elements.fee.value)||"—";
});

// Native tooltips can disappear behind the mobile keyboard. Keep an inline
// message next to the first failing control until that field is edited.
function clearProblem(form) {
  const target=form.querySelector('[aria-invalid="true"]');
  if(target) {
    target.removeAttribute("aria-invalid");
    target.removeAttribute("aria-describedby");
  }
  form.querySelector(".field-error")?.remove();
}
function showProblem(form,field,message) {
  clearProblem(form);
  const group=field.closest('[data-multiple="regions"]');
  const target=group?.querySelector("[data-country-search]")||field;
  const error=document.createElement("span");
  error.className="field-error";
  error.id="listing-problem";
  error.setAttribute("role","alert");
  error.textContent=message;
  (group?.querySelector(".region-search")||field.closest("label")).append(error);
  target.setAttribute("aria-invalid","true");
  target.setAttribute("aria-describedby",error.id);
  target.focus({preventScroll:true});
  const reveal=()=>{if(error.isConnected) target.scrollIntoView({block:"center",behavior:"instant"});};
  reveal();
  setTimeout(reveal,320);
}
function validateListing(form) {
  clearProblem(form);
  for (const field of form.elements) {
    if (!field.willValidate || field.type==="submit" || !field.name) continue;
    const blank=field.required && !field.value.trim();
    if (!blank && field.validity.valid) continue;
    const label=field.closest("label")?.querySelector("span")?.textContent||"";
    let message=localize("请填写或选择"+label,"Please complete "+label+".");
    if (field.name==="regions") message=localize(...messages.listing_regions);
    else if(!blank && field.validity.customError) message=field.validationMessage;
    else if(field.validity.typeMismatch) message=localize(...(form.hasAttribute("data-invite")?messages.invite_invalid:messages.invalid_email));
    else if(field.validity.patternMismatch) message=localize("请检查"+label+"的格式。","Check the format of "+label+".");
    showProblem(form,field,message);
    return false;
  }
  return true;
}

// Keep progress in memory only. Never retry a financial or case submission automatically.
const uploads=new WeakMap();
window.addEventListener("online",()=>{
  for(const output of document.querySelectorAll("output[data-upload-progress]")){
    const state=uploads.get(output.closest("form"));
    if(!state||output.querySelector("[data-online-hint]"))continue;
    const hint=make("span");
    hint.dataset.onlineHint="true";
    if(Date.now()<state.started||Date.now()-state.started>=3000000){
      output.replaceChildren();
      uploads.delete(output.closest("form"));
      delete hint.dataset.onlineHint;
      copyFor(hint,"续传已过期，请手动重试，将重新上传全部截图。","Resume expired. Retry manually to upload all screenshots again.");
    }else copyFor(hint,"网络已重新连接，请手动重试。","Back online. Retry manually.");
    output.append(" ",hint);
  }
});
window.addEventListener("offline",()=>{
  for(const hint of document.querySelectorAll("[data-online-hint]"))hint.remove();
});
const invalidImages=files=>files.length>10||files.some(f=>!f.size||f.size>5242880||!["image/png","image/jpeg","image/webp"].includes(f.type));
document.addEventListener("submit", async event => {
  const form = event.target;
  if (!form.dataset.api) return;
  if(form.dataset.unconfirmed||form.getAttribute("aria-busy")==="true"){event.preventDefault();return;}
  if (form.hasAttribute("data-release")) {
    event.preventDefault();
    const action=event.submitter?.textContent.trim()||"";
    const ref=form.elements.namedItem("id")?.value;
    const warning=form.elements.namedItem("action")?.value==="claim"
      ?Array.from(form.closest("article")?.querySelectorAll(".operator-warning")||[],p=>p.textContent):[];
    const context=form.dataset.operator?[form.dataset.operator,action+(ref?" #"+ref:""),...warning]:[];
    if(!confirm([...context,localize("请核对信息，提交后无法撤销。确认继续？","This action is final. Continue?")].join("\n"))) return;
  }
  event.preventDefault();
  if(form.hasAttribute("data-parameters")&&!confirm(localize("确认保存系统参数？已有订单、邀请及提现申请保持原规则。","Save parameters? Existing orders, invitations and withdrawals retain their terms.")))return;
  if(form.dataset.api==="/api/admin/role" && form.elements.id.value==="1" &&
    !confirm(localize("确认修改超级管理员权限？将立即生效，角色管理始终保留。","Apply super administrator permissions now? Role management will remain available."))) return;
  if(form.hasAttribute("data-sensitive") && !confirm(form.dataset.api==="/api/admin/security"
    ? localize("确认修改账号安全信息？该用户需要重新登录。","Change account security and sign this user out?")
    : localize("确认改价？原付款信息将作废，截止时间不变。","Reprice and invalidate previous payment instructions? The deadline stays unchanged."))) return;
  if (form.hasAttribute("data-match")) {
    clearProblem(form);
    const field=form.elements.contact;
    if(!form.elements.contactType.value){
      showProblem(form,form.elements.contactType,localize(...messages.match_type));
      return;
    }
    if(!field.value.trim() || field.value.trim().length>120) {
      showProblem(form,field,localize(...messages.match_contact));
      return;
    }
  }
  if (form.matches("[data-listing-form]") && !validateListing(form)) return;
  if (Object.hasOwn(form.dataset, "confirmListing") && !confirm(localize("确认取消此发布？", "Cancel this listing?"))) return;
  const button = event.submitter ?? form.querySelector('button[type="submit"],button:not([type])');
  if(!button)return;
  form.setAttribute("aria-busy","true");
  button.disabled = true;
  const output = form.querySelector("output");
  const picker=form.querySelector('input[type="file"]');
  if(output)delete output.dataset.uploadProgress;
  const locked=[];
  try {
    const body = payload(form);
    if(form.dataset.api==="/api/orders/dispute"){
      for(const field of form.querySelectorAll("input:enabled,textarea:enabled,select:enabled,button:enabled")){
        locked.push(field);
        field.disabled=true;
      }
    }
    if (form.hasAttribute("data-payout")) {
      body.recipient=body.recipient.trim();
      const net=netAmount(body.amount,body.fee);
      if(!net) throw new Error("amount_invalid");
      const lines=[form.elements.network.selectedOptions[0].textContent,body.recipient,
        localize("申请金额","Amount")+" "+body.amount+" USDT",localize("手续费","Fee")+" "+Number(body.fee)/1000000+" USDT",
        localize("净到账","Net")+" "+net+" USDT",localize("确认申请测试提现？","Submit test withdrawal?")];
      if (!confirm(lines.join("\n"))) return;
    }
    if (picker?.files.length) {
      const files=Array.from(picker.files);
      if(invalidImages(files))throw Error("images");
      picker.disabled=true;
      let state=uploads.get(form);
      if(!state||state.id!==body.id||state.started>Date.now()||Date.now()-state.started>=3000000||
         files.length!==state.files.length||files.some((file,i)=>file!==state.files[i])){
        state={id:body.id,batch:crypto.randomUUID(),started:Date.now(),files,next:0};
        uploads.set(form,state);
      }
      if(navigator.onLine===false)throw Error(state.next?"upload_interrupted":"offline");
      const checkExpiry=()=>{
        const age=Date.now()-state.started;
        if(age<0||age>=3000000){
          uploads.delete(form);
          throw Error("upload_expired");
        }
      };
      body.batch=state.batch;
      body.count=files.length;
      for(;state.next<files.length;state.next++){
        if(navigator.onLine===false)throw Error("upload_interrupted");
        checkExpiry();
        const slot=state.next;
        copyFor(output,"正在上传截图 "+(slot+1)+"/"+files.length,"Uploading screenshot "+(slot+1)+"/"+files.length);
        const query=new URLSearchParams({id:body.id,batch:state.batch,slot});
        const {response,result}=await timedJson("/api/orders/evidence?"+query,
          {method:"POST",body:files[slot]},30000).catch(()=>({}));
        if(response?.status===409&&result?.error==="conflict"){
          uploads.delete(form);
          throw Error("evidence_conflict");
        }
        if(!response?.ok||result?.ok!==true)throw Error(result?.error||"upload_interrupted");
      }
      checkExpiry();
    }
    const result = await api(form.dataset.api, body);
    uploads.delete(form);
    if(form.dataset.api==="/api/admin/role" && body.id===1){
      location.reload();
      return;
    }
    for (const field of form.querySelectorAll('input[type="password"]')) field.value = "";
    if (Object.hasOwn(form.dataset, "refresh")) {
      location.reload();
      return;
    }
    if (result.destination) {
      location.assign(result.destination);
      return;
    }
    if (form.dataset.copyEmail) document.getElementById(form.dataset.copyEmail).elements.email.value = body.email;
    if (form.dataset.enroll === "start") {
      const panel = form.nextElementSibling;
      panel.querySelector("[data-enroll-secret]").textContent = result.secret;
      panel.hidden = false;
    }
    if (form.dataset.api === "/api/user/password" && !form.elements.current) {
      location.reload();
      return;
    }
    feedback(output, form.dataset.copyEmail ? "sent" : "done");
    if (form.dataset.reloadList) await lists.get(form.dataset.reloadList)?.load();
  } catch (error) {
    const code=error instanceof TypeError&&typeof navigator!=="undefined"&&navigator.onLine===false?"offline":form.hasAttribute("data-invite") && error.message==="invalid_email" ? "invite_invalid" : error.message;
    if(code==="market_min"||code==="escrow_min"){
      const field=form.elements.amount||form.elements.price||form.elements.min;
      showProblem(form,field,localize("发布金额不能低于 "+form.dataset.floor+" USDT，请刷新核对。","Minimum amount: "+form.dataset.floor+" USDT. Refresh to confirm."));
      return;
    }
    if(code==="invite_minimum"&&form.hasAttribute("data-invite")){
      const fee=form.dataset.minimum;
      showProblem(form,form.elements.amount,localize("如果担保费承担方选择商家承担，担保本金不能<"+fee,"When the merchant pays the fee, the principal must be at least "+fee+" USDT."));
      return;
    }
    const name={invite_same:form.elements.role?.value==="buyer"?"seller":"buyer",invite_invalid:form.elements.role?.value==="buyer"?"seller":"buyer",delivery_period:"delivery",listing_budget:"max",listing_regions:"regions"}[code];
    if(form.matches("[data-listing-form]") && name) {
      showProblem(form,form.querySelector('[name="'+name+'"]'),localize(...messages[code]));
    } else {
      if((code==="upload_interrupted"||code==="offline"&&uploads.get(form)?.next)&&picker&&uploads.has(form)){
        const state=uploads.get(form);
        richFeedback(output,...messages[code]);
        const progress=make("span");
        output.append(" ",copyFor(progress,"已确认 "+state.next+"/"+state.files.length+" 张。","Confirmed "+state.next+"/"+state.files.length+" images."));
        output.dataset.uploadProgress="true";
      }else if((code==="upload_expired"||code==="evidence_conflict")&&picker){
        feedback(output,code,true);
        output.dataset.uploadProgress="true";
      }else if(code==="case_unknown"&&form.dataset.api==="/api/orders/dispute"){
        form.dataset.unconfirmed="true";
        richFeedback(output,...messages[code]);
        const link=make("a");
        const id=form.elements.namedItem("id")?.value;
        link.href=/^[1-9][0-9]*$/.test(id)?"/orders/"+id:"/my/orders";
        output.append(" ",copyFor(link,"查看订单","Check order"));
        link.focus();
      }else if(code==="email_conflict"&&form.id==="bind-email"&&document.querySelector("#link-existing")){
        richFeedback(output,"该邮箱已注册。请重新获取关联验证码，绑定码不能用于关联。","This email is registered. Request a new linking code. Binding codes cannot be used here.");
        const link=make("a");
        link.href="#link-existing";
        output.append(" ",copyFor(link,"关联已有账户","Link existing account"));
      }else feedback(output,code,true);
      if(form.matches("[data-listing-form]")) output.scrollIntoView({block:"center"});
    }
  } finally {
    for(const field of locked)field.disabled=false;
    if(picker&&!locked.includes(picker)&&form.dataset.api!=="/api/orders/dispute")picker.disabled=false;
    form.removeAttribute("aria-busy");
    button.disabled = !!form.dataset.unconfirmed;
  }
});

function make(tag, text = "") {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function field(name, zh, en, value, type = "text") {
  const label = make("label");
  const input = make("input");
  input.type = type;
  input.name = name;
  if (type === "checkbox") input.checked = Boolean(value);
  else input.value = value ?? "";
  label.append(copyFor(make("span"), zh, en), input);
  return label;
}

function editable(endpoint, fields, record, reloadList) {
  const form = make("form");
  form.method = "post";
  form.action = endpoint;
  form.dataset.api = endpoint;
  form.dataset.reloadList = reloadList;
  const id = make("input");
  id.type = "number";
  id.name = "id";
  id.value = record.id;
  id.hidden = true;
  const submit = copyFor(make("button"), "保存", "Save");
  const output = make("output");
  output.setAttribute("role", "status");
  form.append(id, ...fields, submit, output);
  return form;
}

function formatTime(seconds) {
  return new Date(seconds * 1000).toISOString().replace("T", " ").replace(".000Z", " UTC");
}

function summaryField(zh, en, value) {
  const row = make("p");
  row.append(copyFor(make("small"), zh, en),
    Array.isArray(value) ? copyFor(make("b"), ...value) : make("b", String(value ?? "—")));
  return row;
}

function makeRecord(kind, item) {
  const article = make("article");
  if (kind === "users") {
    const title = make("strong", "UID " + item.uid);
    title.append(copyFor(make("span"), " · 用户名 ", " · Username "),
      item.username ? make("span", item.username) : copyFor(make("span"), "未设置", "Not set"));
    article.append(title, summaryField("邮箱", "Email", item.email || ["未绑定", "Not linked"]),
      summaryField("注册时间", "Registered", formatTime(item.created_at)));
    const provider = { google: "Google", github: "GitHub", apple: "Apple ID", qq: "QQ", telegram: "Telegram", x: "X" }[item.registration_method];
    const method = item.registration_method === "wechat" ? ["微信", "WeChat"]
      : provider ? [provider, provider] : ["邮箱验证码", "Email code"];
    article.append(summaryField("注册方式", "Registration method", method));
    const password = item.has_password ? ["已设密码", "Password set"] : ["未设密码", "Password unset"];
    article.append(summaryField("密码状态", "Password status", password));
    const status = item.frozen ? ["已冻结", "Frozen"] : ["正常", "Active"];
    article.append(summaryField("账号状态", "Account status", status));
    if (document.querySelector("#admin-permissions").dataset.canEdit === "true") {
      article.append(editable("/api/admin/user", [
        field("username", "用户名", "Username", item.username),
        field("frozen", "冻结", "Freeze", item.frozen, "checkbox"),
      ], item, kind));
    }
    if(document.querySelector("#admin-permissions").dataset.security==="true"){
      const password=field("password","新密码（留空不修改，12–128 字符）","New password (12–128, blank to keep)","","password");
      Object.assign(password.querySelector("input"),{minLength:12,maxLength:128,autocomplete:"new-password"});
      const security=editable("/api/admin/security",[
        copyFor(make("strong"),"账号安全","Account security"),
        field("email","邮箱号","Email",item.email,"email"),password,
        copyFor(make("small"),"保存会撤销现有登录和验证码。","Saving revokes existing sessions and codes."),
      ],item,kind);
      security.dataset.sensitive="";
      security.elements.email.required=Boolean(item.email);
      for(const [name,value] of [["previousEmail",item.email??""],["version",item.security_version]]) {
        security.append(Object.assign(make("input"),{type:"hidden",name,value}));
      }
      article.append(security);
    }
  } else if (kind === "admins") {
    article.append(make("strong", "ID A" + String(item.id).padStart(5, "0") + " · " + item.username),
      copyFor(make("p"), "角色 " + item.role_id, "Role " + item.role_id),
      summaryField("账号状态", "Account status", item.enabled ? ["已启用", "Enabled"] : ["已停用", "Disabled"]));
    if (item.role_id > 1) {
      article.append(editable("/api/admin/account", [
        field("roleId", "角色编号", "Role ID", item.role_id, "number"),
        field("enabled", "启用", "Enabled", item.enabled, "checkbox"),
      ], item, kind));
    }
  } else if (kind === "roles") {
    const title=item.id===1 ? copyFor(make("strong"),"1 · 超级管理员","1 · Super administrator") :
      make("strong",String(item.id)+" · "+item.name);
    const permissions=JSON.parse(item.permissions);
    const labels=[...document.querySelectorAll('[data-api="/api/admin/role"] [name="permissions"]')]
      .filter(box=>permissions.includes(box.value)).map(box=>box.parentElement.querySelector("span"));
    article.append(title,summaryField("权限","Permissions",[labels.map(el=>el.dataset.zh).join(" · ")||"—",
      labels.map(el=>el.dataset.en).join(" · ")||"—"]));
    const edit = item.id===1 ? copyFor(make("button"),"编辑超级管理员权限","Edit super administrator permissions") :
      copyFor(make("button"), "编辑角色", "Edit role");
    edit.type = "button";
    edit.addEventListener("click", () => {
      const form = document.querySelector('[data-api="/api/admin/role"]');
      roleMode(form,item);
      form.elements.id.value = item.id;
      form.elements.name.value = item.name;
      for (const checkbox of form.querySelectorAll('[name="permissions"]')) checkbox.checked = permissions.includes(checkbox.value);
      (item.id===1 ? form.querySelector('[name="permissions"]') : form.elements.name).focus();
      form.scrollIntoView({block:"start"});
    });
    article.append(edit);
  } else {
    article.append(copyFor(make("strong"), ...(item.actionLabel ?? [item.action, item.action])),
      summaryField("操作时间", "Time", formatTime(item.occurred_at)),
      summaryField("操作对象", "Target", item.target),
      summaryField("操作人", "Operator", item.admin_username),
      summaryField("管理员编号", "Admin ID", item.adminUid));
  }
  if(["admins","roles"].includes(kind)) article.append(copyFor(make("p"),"创建时间 · "+(item.created_at?formatTime(item.created_at):"—"),"Created · "+(item.created_at?formatTime(item.created_at):"—")));
  const detail=make("details"),summary=make("summary");
  summary.append(article.firstElementChild);
  const info=make("div");
  info.className="record-summary";
  info.dataset.kind=kind;
  for (const node of article.querySelectorAll(":scope > p")) info.append(node);
  if (article.childElementCount) {
    summary.append(copyFor(make("small")," 编辑"," Edit"));
    detail.append(summary,...article.childNodes);
    article.append(detail,info);
  } else article.append(summary.firstElementChild,info);
  return article;
}

document.querySelector(".rail [aria-current]")?.scrollIntoView({block:"nearest",inline:"nearest"});
function roleMode(form,item) {
  const owner=item?.id===1;
  const exclusive=form.querySelector("[data-owner-only]");
  exclusive.disabled=exclusive.hidden=!owner;
  form.elements.id.readOnly=form.elements.name.readOnly=owner;
  form.querySelector('[name="previousPermissions"]')?.remove();
  if(owner) form.append(Object.assign(make("input"),{name:"previousPermissions",type:"hidden",value:item.permissions}));
}

const roleEditor=document.querySelector('[data-api="/api/admin/role"]');
roleEditor?.addEventListener("change",event=>{
  const box=event.target;
  if(box.name!=="permissions") return;
  const needs={"users.security":"users.read","users.write":"users.read","orders.reprice":"orders.read",
    "payments.review":"payments.read","payments.correct":"payments.read","withdrawals.review":"finance.read","withdrawals.manage":"finance.read"};
  for(const control of roleEditor.querySelectorAll('[name="permissions"]')){
    if(box.checked && needs[box.value]===control.value) control.checked=true;
    if(!box.checked && needs[control.value]===box.value) control.checked=false;
  }
});
document.querySelector(".add")?.addEventListener("click",()=>{
  const role=document.querySelector('[data-api="/api/admin/role"]');
  if(role) {
    role.reset();
    roleMode(role);
    const output=role.querySelector("output");
    output.replaceChildren();
    delete output.dataset.zh;
    delete output.dataset.en;
    role.elements.name.focus();
  }
});

const lists = new Map();
for (const section of document.querySelectorAll("[data-list]")) {
  const kind = section.dataset.list;
  const records = section.querySelector("[data-records]");
  const pagination = section.querySelector("[data-pagination]");
  const previous = section.querySelector('[data-page="-1"]');
  const next = section.querySelector('[data-page="1"]');
  let page = 1;
  let query = {};
  let request = 0;
  async function load(requested = page) {
    const serial = ++request;
    const endpoint = kind === "users" || kind === "audit" ? "/api/admin/" + kind : "/api/admin/access";
    try {
      const result = await api(endpoint + "?" + new URLSearchParams({ page: requested, ...query, kind }));
      if (serial !== request) return;
      page = result.page;
      records.replaceChildren(...(result.users ?? result.records).map(item => makeRecord(kind, item)));
      if(!records.childElementCount) records.append(copyFor(make("p"),"暂无记录","No records"));
      copyFor(pagination, `第 ${page} / ${result.totalPages} 页`, `Page ${page} of ${result.totalPages}`);
      previous.disabled = page <= 1;
      next.disabled = page >= result.totalPages;
    } catch (error) {
      feedback(pagination, error.message, true);
    }
  }
  lists.set(kind, { load });
  previous.addEventListener("click", () => load(page - 1));
  next.addEventListener("click", () => load(page + 1));
  section.querySelector("[data-search] select")?.addEventListener("change",event=>event.target.form.requestSubmit());
  section.querySelector("[data-search]")?.addEventListener("submit", event => {
    event.preventDefault();
    query = Object.fromEntries(new FormData(event.target));
    load(1);
  });
  load();
}

for (const group of document.querySelectorAll("[data-multiple]")) {
  const boxes = [...group.querySelectorAll('input[type="checkbox"]')];
  const search=group.querySelector("[data-country-search]");
  if(search) {
    const filter=()=>{
      const q=search.value.trim().toLowerCase();
      let count=0;
      for(const box of boxes) {
        const label=box.closest("label");
        const {zh,en}=label.querySelector("span").dataset;
        label.hidden=!(zh.includes(q)||en.toLowerCase().includes(q)||box.value.toLowerCase()===q);
        if(!label.hidden) count++;
      }
      group.querySelector("[data-matches]").textContent=q?localize("匹配 "+count+" 项，批量操作仅影响匹配项","Matches: "+count+". Bulk changes apply only to results."):"";
      for(const button of group.querySelectorAll("[data-selection]")) button.disabled=!count;
    };
    search.addEventListener("input",filter);
    search.addEventListener("keydown",event=>{if(event.key==="Enter"&&!event.isComposing) event.preventDefault();});
    document.querySelector("#language").addEventListener("translated",filter);
  }
  const update = () => {
    const count = boxes.filter(box => box.checked).length;
    group.querySelector("[data-selected-count]").textContent = count;
    if (group.dataset.multiple === "regions") boxes[0].required = !count;
    if (group.dataset.multiple === "custom") {
      const h5 = boxes.find(box => box.value === "h5");
      const native = boxes.find(box => box.value === "native");
      native.disabled = h5.checked;
      h5.disabled = native.checked;
    }
  };
  group.addEventListener("change", update);
  for (const button of group.querySelectorAll("[data-selection]")) {
    button.addEventListener("click", () => {
      for (const box of boxes) if(!box.closest("label").hidden) box.checked = button.dataset.selection === "invert" ? !box.checked : button.dataset.selection === "all";
      update();
      if(boxes.some(box=>box.checked) && search?.hasAttribute("aria-invalid")) clearProblem(group.closest("form"));
    });
  }
  update();
}
for(const form of document.querySelectorAll("[data-match]")) {
  form.noValidate=true;
  const {contactType,contact}=form.elements;
  const syncContact=()=>{ contact.disabled=!contactType.value;clearProblem(form); };
  contactType.addEventListener("change",syncContact);
  syncContact();
  form.elements.contact.addEventListener("input",()=>clearProblem(form));
}
for (const form of document.querySelectorAll("[data-invite]")) {
  const { buyer, seller, role } = form.elements;
  const email = buyer.value;
  function selectRole() {
    const self = role.value === "seller" ? seller : buyer;
    const other = self === seller ? buyer : seller;
    clearProblem(form);
    other.readOnly = false;
    other.value = self.value === email ? "" : self.value;
    self.value = email;
    self.readOnly = true;
  }
  role.addEventListener("change", selectRole);
  selectRole();
}
for (const form of document.querySelectorAll("[data-listing-form]")) {
  form.noValidate=true;
  const help=form.querySelector(".rule-toggle");
  help?.addEventListener("click",()=>{
    const panel=document.getElementById("trade-rules");
    panel.hidden=!panel.hidden;
    help.setAttribute("aria-expanded",String(!panel.hidden));
  });
  const days = form.querySelector("[data-warranty-days]");
  const warranty = form.elements.warranty;
  const update = () => {
    const enabled = warranty.value === "yes";
    days.hidden = !enabled;
    days.querySelector("input").required = enabled;
    days.querySelector("input").disabled = !enabled;
    if (!enabled) days.querySelector("input").value = "";
  };
  const validate = () => {
    const { min, max, note } = form.elements;
    if (max) max.setCustomValidity(Number(min.value) > Number(max.value) && max.value ? localize(...messages.listing_budget) : "");
    if (note) note.setCustomValidity(note.value.trim() ? "" : localize("请填写说明","Enter a description"));
  };
  form.addEventListener("input",event=>{
    validate();
    const field=form.querySelector('[aria-invalid="true"]');
    if(field && (field===event.target || (event.target.name==="regions" && field.hasAttribute("data-country-search")) ||
      (field.name==="warrantyDays" && event.target===warranty))) clearProblem(form);
  });
  document.querySelector("#language").addEventListener("translated", validate);
  validate();
  warranty.addEventListener("change", update);
  update();
}
const watch=document.querySelector("[data-watch-order]");
let paymentCheck=0;
function clearCopyFeedback(){
  for(const button of document.querySelectorAll("[data-copy]")){
    const output=button.parentElement.querySelector("output");
    if(!output) continue;
    output.textContent="";
    for(const key of ["zh","en","error"]) delete output.dataset[key];
  }
}
async function paymentCurrent() {
  if(!watch) return true;
  const check=++paymentCheck;
  try {
    const row=await api("/api/orders/version?id="+watch.dataset.watchOrder);
    if(check!==paymentCheck) return false;
    if((watch.dataset.armed && String(row.armed)!==watch.dataset.armed) || String(row.price_version)!==watch.dataset.version || row.state!==watch.dataset.state){
      clearCopyFeedback();
      location.reload();
      return false;
    }
    watch.textContent="";
    return true;
  } catch {
    if(check!==paymentCheck) return false;
    clearCopyFeedback();
    watch.textContent=localize("无法核对最新金额，请暂停付款并刷新。","Cannot verify the amount. Do not pay until refreshed.");
    return false;
  }
}
if(watch){
  window.addEventListener("pageshow",paymentCurrent);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden) paymentCurrent();});
  setInterval(()=>{if(!document.hidden) paymentCurrent();},15000);
}
for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", async () => {
    const output = button.parentElement.querySelector("output");
    let check;
    try {
      if(watch){
        clearCopyFeedback();
        const valid=paymentCurrent();
        check=paymentCheck;
        if(!await valid || check!==paymentCheck) return;
      }
      await navigator.clipboard.writeText(button.dataset.copy);
      if(!watch||check===paymentCheck) feedback(output,"copied");
    } catch {
      if(!watch||check===paymentCheck) feedback(output,"error",true);
    }
  });
}

for (const preview of document.querySelectorAll(".previews")) {
  const input = preview.closest("form").querySelector('input[type="file"]');
  input.addEventListener("change", () => {
    uploads.delete(input.form);
    const progress=input.form.querySelector("output[data-upload-progress]");
    if(progress){
      progress.replaceChildren();
      delete progress.dataset.uploadProgress;
      delete progress.dataset.zh;
      delete progress.dataset.en;
    }
    preview.replaceChildren();
    const files = [...input.files];
    input.removeAttribute("aria-invalid");
    if(files.length){
      const remove=copyFor(make("button"),"移除全部截图","Remove all screenshots");
      remove.type="button";
      remove.addEventListener("click",()=>{
        if(input.disabled)return;
        input.value="";
        input.dispatchEvent(new Event("change"));
        input.focus();
      });
      preview.append(remove);
    }
    if(invalidImages(files)){
      input.setAttribute("aria-invalid","true");
      preview.append(copyFor(make("p"),"请重新选择最多 10 张 PNG、JPEG 或 WebP，每张不超过 5 MB。","Choose up to 10 PNG, JPEG or WebP files, 5 MB each."));
      return;
    }
    for (const [index,file] of files.entries()) {
      const card=make("div");
      preview.append(card);
      const image = make("img");
      image.alt = file.name;
      card.append(image);
      if(files.length>1&&typeof DataTransfer==="function"){
        const drop=copyFor(make("button"),"移除第 "+(index+1)+" 张","Remove image "+(index+1));
        drop.type="button";
        drop.addEventListener("click",()=>{
          if(input.disabled)return;
          const next=new DataTransfer();
          files.forEach((f,i)=>{if(index!==i)next.items.add(f);});
          input.files=next.files;
          input.dispatchEvent(new Event("change"));
          input.focus();
        });
        card.append(drop);
      }
      const reader = new FileReader();
      reader.onload = () => { if (image.isConnected) image.src = reader.result; };
      reader.readAsDataURL(file);
    }
  });
}

for (const timer of document.querySelectorAll("[data-payment-until]")) {
  const end = Date.now() + (Number(timer.dataset.paymentUntil)-Number(timer.dataset.server))*1000;
  function update() {
    const seconds = Math.max(0,Math.ceil((end-Date.now())/1000));
    timer.textContent = [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60]
      .map(value=>String(value).padStart(2,"0")).join(":");
    if (seconds) setTimeout(update,1000);
    else location.reload();
  }
  update();
}

const personal = document.querySelector("#personal");
if (personal) {
  const closeOutside = event => {
    if (!personal.contains(event.target)) personal.open = false;
  };
  document.addEventListener("click", closeOutside);
  document.addEventListener("focusin", closeOutside);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && personal.open) {
      personal.open = false;
      personal.querySelector("summary").focus();
    }
  });
}

const filters = document.querySelector(".filters");
if (filters && document.querySelector("#results")) {
  let timer, pending;
  function refresh(event) {
    if (event.isComposing) return;
    clearTimeout(timer);
    pending?.abort();
    timer = setTimeout(async () => {
      const url = new URL(filters.action);
      url.search = new URLSearchParams(new FormData(filters));
      pending = new AbortController();
      const { signal } = pending;
      try {
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error("filters");
        const html = await response.text();
        if (signal.aborted) return;
        const results = new DOMParser().parseFromString(html, "text/html").querySelector("#results");
        document.querySelector("#results").replaceWith(results);
        history.replaceState(null, "", url);
      } catch (error) {
        if (!signal.aborted) filters.requestSubmit();
      }
    }, event.target.type === "search" ? 300 : 0);
  }
  filters.addEventListener("input", refresh);
  filters.addEventListener("compositionend", refresh);
  document.querySelector("#language").addEventListener("translated", refresh);
}

for(const group of document.querySelectorAll("[data-case-contact]")){
  const {kind}=group.closest("form").elements;
  const type=group.querySelector("select"), value=group.querySelector("input");
  function syncContact(){
    const complaint=kind.value==="complaint";
    type.closest("label").hidden=!complaint;
    type.required=complaint;
    value.disabled=complaint&&!type.value;
  }
  kind.addEventListener("change",syncContact);
  type.addEventListener("change",syncContact);
  syncContact();
}

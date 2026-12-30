import drafts from "./legal-drafts.json" with {type:"json"};
import {form,hidden,submit,words} from "./markup.js";

export const versions={terms:drafts.terms.version,privacy:drafts.privacy.version};
const titles={terms:["用户协议","Terms of Use"],privacy:["隐私政策","Privacy Notice"]};
const production=versions.terms.startsWith("s1-1.0-");
const warning=()=>production?"":'<p class="notice">'+words("预发审核稿 0.6 · 尚未生效，确认仅用于测试。","Staging draft 0.6 · Not in effect. Confirmation is for testing only.")+'</p>';
export function legalLinks(){
  return Object.keys(titles).map(key=>'<a target="_blank" rel="noopener" href="/'+(production&&key==="privacy"?"legal/privacy":key)+'">'+words(...titles[key])+'</a>').join(" · ");
}
export function legalPage(key){
  const heading=titles[key];
  const rows=drafts[key].rows.map(([tag,zh,en])=>"<"+tag+">"+words(zh,en)+"</"+tag+">").join("");
  return {heading,title:heading,content:'<article class="legal">'+warning()+'<small>'+versions[key]+'</small>'+rows+
    '<p><a href="/support">'+words("投诉与客服","Complaints and support")+'</a></p></article>'};
}
export function confirmationPage(key,next){
  const heading=["确认注册","Confirm registration"];
  const check=(name,zh,en)=>'<label><input required type="checkbox" name="'+name+'"> '+words(zh,en)+'</label>';
  const controls=hidden("destination",next)+hidden("challenge",key)+hidden("termsVersion",versions.terms)+hidden("privacyVersion",versions.privacy)+
    check("terms",production?"我已阅读并同意用户协议":"我已阅读并同意用户协议（测试）",production?"I have read and agree to the Terms of Use":"I have read and agree to the Terms of Use (test)")+
    check("privacy",production?"我已阅读隐私政策":"我已阅读隐私政策（测试）",production?"I have read the Privacy Notice":"I have read the Privacy Notice (test)")+
    submit("确认并完成注册","Confirm and register");
  return {heading,title:heading,content:'<section class="legal">'+warning()+'<p>'+legalLinks()+'</p><p>'+
    words("请在验证身份后 10 分钟内完成。未确认不能使用新账号。","Confirm within 10 minutes of verification to activate your new account.")+'</p>'+
    form("/api/user/confirm-registration",controls)+'<a href="/login">'+words("返回登录","Back to sign-in")+'</a></section>'};
}

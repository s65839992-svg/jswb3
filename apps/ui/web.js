import {legalLinks} from "./legal.js";
import { escape, form, hidden, input, submit, words } from "./layout.js";

const email = ["邮箱", "Email"];
const code = ["邮箱验证码", "Email verification code"];
const password = ["密码", "Password"];
const emailInput = () => input("email", email, "email", { autocomplete: "email" });

export function loginPage(next, googleEnabled, providers = []) {
  const options = [{ key: "google", name: "Google", enabled: !!googleEnabled }, ...providers];
  const returnTo = hidden("destination", next);
  const codeRequest = form("/api/email/code", emailInput() + hidden("purpose", "login") +
    submit("发送验证码", "Send verification code"), 'data-copy-email="login-email"');
  return {
    title: ["JSwb3 登录", "JSwb3 sign in"],
    heading: ["注册与登录", "Register or sign in"],
    content: `<p>${words("S1 新账户验证后需确认注册。","New S1 accounts require confirmation after verification.")} ${legalLinks()}</p><div class="grid"><section><h2>${words("邮箱验证码登录", "Email code")}</h2>${codeRequest}
      ${form("/api/user/login", emailInput() + input("code", code, "text", { autocomplete: "one-time-code" }) +
        hidden("method", "code") + returnTo + submit("验证并登录", "Verify and sign in"), 'id="login-email"')}</section>
      <section><h2>${words("密码登录", "Password sign-in")}</h2>
      ${form("/api/user/login", emailInput() + input("password", password, "password", { autocomplete: "current-password" }) +
        hidden("method", "password") + returnTo + submit("登录", "Sign in"))}</section></div>
      <section><h2>${words("快捷登录", "Social sign-in")}</h2>
      <p>${words("Apple ID 共享的已验证邮箱、Gmail 或同域 Google Workspace 邮箱可登录已有账户。隐藏邮箱不会匹配真实地址。新账户发布前需验证邮箱。", "Verified shared Apple, Gmail or same-domain Workspace emails can sign in to matching accounts. Hidden addresses do not identify your real email. New accounts must verify an email before publishing.")}</p>
      <div class="social-options">${options.map(({ key, name, enabled }) => enabled
        ? `<a class="btn" href="/auth/${key}/start?next=${encodeURIComponent(next)}">${name}</a>`
        : `<button type="button" disabled>${name}<small>${words("暂不可用", "Unavailable")}</small></button>`
      ).join("")}</div></section>`,
  };
}

// Read-only profile projection for the isolated account workspace.
export function accountSummary(user,en){
  const label=(zh,english)=>en?english:zh;
  return `<section class="between"><strong>${label("用户名","Username")} · ${escape(user.username||label("未设置","Not set"))}</strong>
    <span>UID ${escape("U"+String(user.id).padStart(5,"0"))}</span>
    <p>${label("在架 / 全部发布","Open / Total listings")} · ${Number(user.opened)}/${Number(user.total)}</p></section>`;
}

export function profilePage(user, counts, returnTo = "/my",provider=null,production=false) {
  const name={apple:"Apple ID",github:"GitHub",telegram:"Telegram",x:"X"}[provider];
  const identity=provider?hidden("provider",provider)+hidden("expectedUser","U"+String(user.id).padStart(5,"0")):"";
  const linking=provider?`<section id="link-existing"><h2>${words("关联已有账户","Link existing account")}</h2>
    <p>${words("当前登录方式","Current sign-in")} · ${name}</p>
    <p>${words("请在同一登录会话中收取并输入关联验证码。输入原账户已验证的邮箱。验证后将切换至原 UID，保留原订单、余额和其他登录方式。当前空账户的所有会话将退出。","Use the linking code in this same session. Enter your existing account email. Verification switches to its original UID, preserving orders, balances and other sign-ins. All sessions on this empty account will close.")}</p>
    ${form("/api/email/code",identity+hidden("purpose","link")+emailInput()+submit("发送关联验证码","Send linking code"),'data-copy-email="link-confirm"')}
    ${form("/api/user/link-existing",identity+emailInput()+input("code",["关联验证码","Linking code"],"text",{autocomplete:"one-time-code"})+
      '<label><input type="checkbox" name="confirm" value="yes" required>'+words("我确认允许当前 "+name+" 身份登录该邮箱的已有账户。","Allow this "+name+" identity to sign in to my existing account.")+'</label>'+
      submit("验证并关联已有账户","Verify and link account"),'id="link-confirm"')}</section>`:"";
  const profile = form("/api/user/profile", input("username", ["用户名", "Username"], "text", { value: user.username }) +
    submit("保存资料", "Save profile"));
  const credentials = form("/api/user/password",
    (user.password_hash ? input("current", ["当前密码", "Current password"], "password", { autocomplete: "current-password" }) : "") +
    input("password", ["新密码（12–128 字符）", "New password (12–128 characters)"], "password", { autocomplete: "new-password" }) +
    submit("保存密码", "Save password"));
  const binding = user.email ? `<p>${words("邮箱","Email")} · ${escape(user.email)} · ${words("已验证", "Verified")}</p>`
    : form("/api/email/code", emailInput() + hidden("purpose", "bind") +
      submit("发送绑定验证码", "Send binding code"), 'data-copy-email="bind-email"')
      + form("/api/user/bind", emailInput() + input("code", code, "text", { autocomplete: "one-time-code" }) +
        hidden("destination", returnTo) + submit("验证并绑定", "Verify and bind"), 'id="bind-email"');
  return {
    title: ["JSwb3 个人中心", "JSwb3 profile"],
    heading: ["个人中心", "My account"],
    content: `<div class="between"><strong>${words("用户名","Username")} · ${user.username ? escape(user.username) : words("未设置","Not set")}</strong><span>UID ${escape("U" + String(user.id).padStart(5, "0"))}</span></div>
      <div class="between"><h2>${production?words("发布记录","Listing activity"):words("我的交易","My activity")}</h2><small>${words("待处理 / 总条数","Pending / Total")}</small></div>
      <div class="shortcuts">${[
        ["listings","我的发布","My listings"],["balance","资金中心","Balance"],
        ["orders","我的订单","My orders"],["invitations","担保邀请","Invitations"],["cases","售后记录","My cases"]
      ].filter(([key])=>!production||key==="listings").map(([key,zh,en])=>'<a href="/my/'+key+'">'+words(zh,en)+'<b>'+(counts[key]??"0/0")+'</b></a>').join("")}</div>
      <div class="between"><h2>${words("账号设置","Account settings")}</h2><a href="#security">${words("账号安全","Security")}</a></div>
      ${linking}<div class="grid"><section><h2>${words("账号资料", "Profile")}</h2>${profile}</section>
      <section><h2>${provider?words("绑定新邮箱","Bind a new email"):words("邮箱绑定", "Email binding")}</h2>
      ${provider?'<p>'+words("仅限未注册的邮箱。已有账户请使用","For an unused email only. Already registered? Use ")+'<a href="#link-existing">'+words("关联已有账户","Link existing account")+'</a></p>':""}${binding}</section>
      <section id="security"><h2>${words("密码", "Password")}</h2>${credentials}</section></div>
      <section>${form("/api/user/logout", submit("退出登录", "Sign out"))}</section>`,
  };
}

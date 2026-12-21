import { escape, form, hidden, input, submit, words } from "./layout.js";

const email = ["邮箱", "Email"];
const code = ["邮箱验证码", "Email verification code"];
const password = ["密码", "Password"];
const emailInput = () => input("email", email, "email", { autocomplete: "email" });

export function loginPage(next, googleEnabled, providers = []) {
  const returnTo = hidden("destination", next);
  const codeRequest = form("/api/email/code", emailInput() + hidden("purpose", "login") +
    submit("发送验证码", "Send verification code"), 'data-copy-email="login-email"');
  return {
    title: ["JSwb3 登录", "JSwb3 sign in"],
    heading: ["注册与登录", "Register or sign in"],
    content: `<div class="grid"><section><h2>${words("邮箱验证码登录", "Email code")}</h2>${codeRequest}
      ${form("/api/user/login", emailInput() + input("code", code, "text", { autocomplete: "one-time-code" }) +
        hidden("method", "code") + returnTo + submit("验证并登录", "Verify and sign in"), 'id="login-email"')}</section>
      <section><h2>${words("密码登录", "Password sign-in")}</h2>
      ${form("/api/user/login", emailInput() + input("password", password, "password", { autocomplete: "current-password" }) +
        hidden("method", "password") + returnTo + submit("登录", "Sign in"))}</section></div>
      <section><h2>${words("快捷登录", "Social sign-in")}</h2>
      <p>${words("首次授权将创建账号，发布前需验证邮箱。", "First sign-in creates an account. Verify your email before publishing.")}</p>
      <div class="social-options">${providers.map(({ key, name, enabled }) => {
        const label = key === "wechat" ? words("微信", "WeChat") : name;
        return enabled ? `<a class="btn" href="/auth/${key}/start?next=${encodeURIComponent(next)}">${label}</a>`
          : `<button disabled>${label}<small>${words("暂不可用", "Unavailable")}</small></button>`;
      }).join("")}</div>
      ${googleEnabled ? '<a href="/auth/google/start?next=' + encodeURIComponent(next) + '">' + words("使用 Google 登录", "Sign in with Google") + "</a>"
        : ""}</section>`,
  };
}

export function profilePage(user, counts, returnTo = "/my") {
  const profile = form("/api/user/profile", input("username", ["用户名", "Username"], "text", { value: user.username }) +
    input("accountLabel", ["账户标识", "Account label"], "text", { value: user.account_label, optional: true }) +
    submit("保存资料", "Save profile"));
  const credentials = form("/api/user/password",
    (user.password_hash ? input("current", ["当前密码", "Current password"], "password", { autocomplete: "current-password" }) : "") +
    input("password", ["新密码（12–128 字符）", "New password (12–128 characters)"], "password", { autocomplete: "new-password" }) +
    submit("保存密码", "Save password"));
  const binding = user.email ? `<p>${escape(user.email)} · ${words("已验证", "Verified")}</p>`
    : form("/api/email/code", emailInput() + hidden("purpose", "bind") +
      submit("发送绑定验证码", "Send binding code"), 'data-copy-email="bind-email"')
      + form("/api/user/bind", emailInput() + input("code", code, "text", { autocomplete: "one-time-code" }) +
        hidden("destination", returnTo) + submit("验证并绑定", "Verify and bind"), 'id="bind-email"');
  return {
    title: ["JSwb3 个人中心", "JSwb3 profile"],
    heading: ["个人中心", "My account"],
    content: `<div class="between"><strong>${escape(user.username)}</strong><span>UID ${escape("U" + String(user.id).padStart(5, "0"))}</span></div>
      <div class="between"><h2>${words("我的交易","My activity")}</h2><small>${words("待处理 / 总条数","Pending / Total")}</small></div>
      <div class="shortcuts">${[
        ["listings","我的发布","My listings"],["balance","资金中心","Balance"],
        ["orders","我的订单","My orders"],["invitations","担保邀请","Invitations"],["cases","售后记录","My cases"]
      ].map(([key,zh,en])=>'<a href="/my/'+key+'">'+words(zh,en)+'<b>'+(counts[key]??"0/0")+'</b></a>').join("")}</div>
      <div class="between"><h2>${words("账号设置","Account settings")}</h2><a href="#security">${words("账号安全","Security")}</a></div>
      <div class="grid"><section><h2>${words("账号资料", "Profile")}</h2>${profile}</section>
      <section><h2>${words("邮箱绑定", "Email binding")}</h2>${binding}</section>
      <section id="security"><h2>${words("密码", "Password")}</h2>${credentials}</section></div>
      <section>${form("/api/user/logout", submit("退出登录", "Sign out"))}</section>`,
  };
}

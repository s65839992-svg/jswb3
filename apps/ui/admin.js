import { escape, form, input, submit, words } from "./layout.js";

const adminName = ["管理员用户名", "Admin username"];
const adminPassword = ["密码（12–128 字符）", "Password (12–128 characters)"];
const codeInput = () => input("code", ["验证器动态码", "Authenticator code"], "text", { autocomplete: "one-time-code" });

function enrollment(endpoint, fields) {
  return form(endpoint, fields + input("username", adminName, "text", { autocomplete: "username" }) +
    input("password", adminPassword, "password", { autocomplete: "new-password" }) +
    submit("生成验证器密钥", "Generate authenticator key"), 'data-enroll="start"') +
    '<div data-enroll-panel hidden><p>' + words("在 Google 验证器中添加基于时间的手动密钥，再输入动态码。", "Add the key as a time-based entry in Google Authenticator, then enter its code.") +
    '</p><pre data-enroll-secret></pre>' +
    form("/api/admin/enroll/finish", codeInput() + submit("确认绑定", "Confirm enrollment")) + "</div>";
}

export function adminLoginPage(bootstrap) {
  return {
    admin: true,
    title: ["JSwb3 管理后台", "JSwb3 Admin"],
    heading: ["管理工作台", "Admin workspace"],
    content: `<section><h2>${words("管理员登录", "Admin sign-in")}</h2>
      ${form("/api/admin/login", input("username", adminName, "text", { autocomplete: "username" }) +
        input("password", ["密码", "Password"], "password", { autocomplete: "current-password" }) +
        codeInput() + submit("登录", "Sign in"))}</section>
      ${bootstrap ? '<section><h2>' + words("初始化首个管理员", "Set up the first administrator") + "</h2>" +
        enrollment("/api/admin/bootstrap", input("token", ["初始化令牌", "Bootstrap token"], "password")) + "</section>" : ""}`,
  };
}

function listing(kind, title, search = false) {
  const searchForm = search
    ? '<form data-search><label>' + words("搜索 UID、用户名、邮箱或账户标识", "Search UID, username, email or account label") +
      '<input name="q"></label>' + submit("搜索", "Search") + "</form>"
    : "";
  return `<section data-list="${kind}"><h2>${words(...title)}</h2>${searchForm}
    <div class="records" data-records></div><p data-pagination></p>
    <button type="button" data-page="-1">${words("上一页", "Previous")}</button>
    <button type="button" data-page="1">${words("下一页", "Next")}</button></section>`;
}

function permissionCheckbox(name, label) {
  return `<label><input type="checkbox" name="permissions" value="${name}"> ${words(...label)}</label>`;
}

export function adminPage(admin) {
  const users = admin.permissions.includes("users.read") ? listing("users", ["用户与商家", "Users and merchants"], true) : "";
  const audit = admin.permissions.includes("audit.read") ? listing("audit", ["操作记录", "Audit log"]) : "";
  const access = !admin.owner ? "" : listing("admins", ["管理员", "Administrators"]) + listing("roles", ["角色", "Roles"]) +
    `<div class="grid"><section><h2>${words("新增管理员", "Add administrator")}</h2>
      ${enrollment("/api/admin/enroll/start", input("roleId", ["角色编号", "Role ID"], "number"))}</section>
      <section><h2>${words("新增或编辑角色", "Create or edit a role")}</h2>
      ${form("/api/admin/role", input("id", ["现有角色编号（新增时留空）", "Existing role ID (empty for new roles)"], "number", { optional: true }) +
        input("name", ["角色名称", "Role name"]) +
        permissionCheckbox("users.read", ["查看用户", "View users"]) +
        permissionCheckbox("users.write", ["编辑和冻结用户", "Edit and freeze users"]) +
        permissionCheckbox("audit.read", ["查看操作记录", "View audit log"]) +
        permissionCheckbox("finance.read",["查看资金","View funds"]) +
        permissionCheckbox("withdrawals.review",["审核提现","Review withdrawals"]) +
        permissionCheckbox("withdrawals.manage",["处理出款","Process payouts"]) +
        permissionCheckbox("disputes.manage",["售后裁决","Resolve disputes"]) +
        permissionCheckbox("payments.read", ["查看入账", "View transfers"]) +
        permissionCheckbox("listings.manage", ["管理发布", "Manage listings"]) + submit("保存角色", "Save role"), 'data-reload-list="roles"')}</section></div>`;
  return {
    admin: true,
    title: ["JSwb3 管理后台", "JSwb3 Admin"],
    heading: ["管理工作台", "Admin workspace"],
    content: `<p>${escape(admin.username)} · ${escape(admin.uid)}</p>
      ${admin.permissions.includes("finance.read") ? '<p><a href="/admin/withdrawals">' + words("资金与提现管理","Funds and withdrawals") + '</a></p>' : ""}
      ${admin.permissions.includes("disputes.manage") ? '<p><a href="/admin/disputes">' + words("退款与投诉","Refunds and complaints") + '</a></p>' : ""}
      ${admin.permissions.includes("payments.read") ? '<p><a href="/admin/payments">' + words("链上入账","On-chain transfers") + '</a></p>' : ""}
      ${admin.permissions.includes("listings.manage") ? '<p><a href="/admin/listings">' + words("发布管理","Listing management") + '</a></p>' : ""}
      ${form("/api/admin/logout", submit("退出后台", "Sign out"))}${users}${audit}${access}
      <div id="admin-permissions" data-can-edit="${admin.permissions.includes("users.write")}" data-owner="${admin.owner}" hidden></div>`,
  };
}

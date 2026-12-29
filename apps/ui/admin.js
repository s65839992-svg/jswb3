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

function listing(kind, title, search = true) {
  const searchForm = search
    ? '<form data-search><label>' + (kind==="users"?words("UID、用户名或邮箱","UID, username or email"):words("关键词或编号", "Keyword or ID")) +
      '<input type="search" name="q"></label>' +
      (["users","admins"].includes(kind)?'<label>'+words("状态","Status")+'<select name="status"><option value="">'+words("全部","All")+'</option><option value="active">'+words("正常","Active")+'</option><option value="inactive">'+words("停用或冻结","Disabled or frozen")+'</option></select></label>':"") + submit("搜索", "Search") + "</form>"
    : "";
  return `<section data-list="${kind}"><h2>${words(...title)}</h2>${searchForm}
    <div class="records" data-records></div><p data-pagination></p>
    <button type="button" data-page="-1">${words("上一页", "Previous")}</button>
    <button type="button" data-page="1">${words("下一页", "Next")}</button></section>`;
}

function permissionCheckbox(name, label) {
  return `<label><input type="checkbox" name="permissions" value="${name}"> ${words(...label)}</label>`;
}

export function adminPage(admin,key) {
  const users = admin.permissions.includes("users.read") ? listing("users", ["用户与商家", "Users and merchants"], true) : "";
  const audit = admin.permissions.includes("audit.read") ? listing("audit", ["操作记录", "Audit log"]) : "";
  const admins = listing("admins", ["管理员", "Administrators"]) +
    `<section id="create"><h2>${words("新增管理员", "Add administrator")}</h2>
      ${enrollment("/api/admin/enroll/start", input("roleId", ["角色编号", "Role ID"], "number"))}</section>`;
  const roles=listing("roles",["角色","Roles"])+`<section id="create"><h2>${words("新增或编辑角色", "Create or edit a role")}</h2>
      ${form("/api/admin/role", input("id", ["现有角色编号（新增时留空）", "Existing role ID (empty for new roles)"], "number", { optional: true }) +
        input("name", ["角色名称", "Role name"]) +
        '<fieldset data-owner-only hidden disabled><legend>'+words("超级管理员专属","Super administrator only")+'</legend>'+
        '<p>'+words("角色管理始终保留。保存后当前角色立即生效。","Role management stays available. Changes apply immediately.")+'</p>'+
        permissionCheckbox("admins.manage",["管理员管理","Manage administrators"])+
        permissionCheckbox("payments.correct",["人工补单（需查看入账）","Manual corrections (requires transfer access)"])+'</fieldset>'+
        permissionCheckbox("orders.read",["查看交易","View orders"]) +
        permissionCheckbox("orders.reprice",["订单改价（需查看交易）","Reprice orders (requires view)"]) +
        permissionCheckbox("users.security",["账号安全（需查看用户）","Account security (requires view)"]) +
        permissionCheckbox("payments.review",["异常复核","Review exceptions"]) +
        permissionCheckbox("parameters.manage",["系统参数","System parameters"]) +
        permissionCheckbox("settings.manage",["运营配置","Manage settings"]) +
        permissionCheckbox("users.read", ["查看用户", "View users"]) +
        permissionCheckbox("users.write", ["编辑和冻结用户", "Edit and freeze users"]) +
        permissionCheckbox("audit.read", ["查看操作记录", "View audit log"]) +
        permissionCheckbox("launch.review",["独立复核开放策略","Review rollout requests"]) +
        permissionCheckbox("finance.read",["查看资金","View funds"]) +
        permissionCheckbox("withdrawals.review",["审核提现","Review withdrawals"]) +
        permissionCheckbox("withdrawals.manage",["处理出款","Process payouts"]) +
        permissionCheckbox("disputes.manage",["售后裁决","Resolve disputes"]) +
        permissionCheckbox("payments.read", ["查看入账", "View transfers"]) +
        permissionCheckbox("listings.manage", ["管理发布", "Manage listings"]) + submit("保存角色", "Save role"), 'data-reload-list="roles"')}</section>`;
  return {
    admin: true,
    title: ["JSwb3 管理后台", "JSwb3 Admin"],
    heading: ["管理工作台", "Admin workspace"],
    content: `${["admins","roles"].includes(key)?'<a class="add" href="#create">+ '+words("新增","Add")+'</a>':""}${({users,audit,admins,roles})[key]}
      <div id="admin-permissions" data-security="${admin.permissions.includes("users.security")}" data-can-edit="${admin.permissions.includes("users.write")}" data-owner="${admin.owner}" hidden></div>`,
  };
}

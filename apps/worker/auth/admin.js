import {exclusive,canAdmin} from "./grants.js";
import {
  decryptTotp, digest, encryptTotp, equal, hashPassword, newTotpSecret, randomToken,
  totpStep, validPassword, verifyPassword,
} from "./crypto.js";
import {
  clean, clearSession, cookie, cookieValue, json, limit, now, requireCondition, sessionCookie, sessionId, uid,
} from "./http.js";
import { auditLabels } from "../../admin/audit-labels.js";
import { userView } from "./users.js";

const permissions = [...exclusive,"launch.review","parameters.manage","users.security","orders.reprice","orders.read","payments.review","settings.manage","users.read", "users.write", "audit.read", "listings.manage", "payments.read","disputes.manage","finance.read","withdrawals.review","withdrawals.manage"];

function adminName(value) {
  const name = clean(value, 40).toLowerCase();
  requireCondition(/^[a-z][a-z0-9_.-]{2,39}$/.test(name), 400, "invalid");
  return name;
}

export async function currentAdmin(context) {
  const id = await sessionId(context, "admin");
  if (!id) return null;
  const admin = await context.db.prepare(`
    SELECT a.id, a.username, a.role_id, r.name AS role_name, r.permissions
    FROM admins a JOIN admin_roles r ON r.id = a.role_id WHERE a.id = ? AND a.enabled = 1
  `).bind(id).first();
  if (!admin) return null;
  return { ...admin, uid: uid(admin.id, "A"), owner: admin.role_id === 1, permissions: JSON.parse(admin.permissions) };
}

export async function requireAdmin(context, permission) {
  const admin = await currentAdmin(context);
  requireCondition(admin, 401, "admin_login");
  requireCondition(canAdmin(admin,permission), 403, "forbidden");
  return admin;
}

// The rendered identity is a stale-page guard. Only the authenticated session grants permissions.
export function checkFinanceActor(admin,body) {
  requireCondition(body.expectedAdmin===admin.uid,409,"admin_changed");
}

function audit(db, admin, action, target) {
  return db.prepare("INSERT INTO admin_audit(occurred_at, action, target, admin_id, admin_username) VALUES (?, ?, ?, ?, ?)")
    .bind(now(), action, target, admin.id, admin.username);
}

export async function adminLogin(context, body) {
  const { db, env } = context;
  const username = adminName(body.username);
  requireCondition(env.ADMIN_TOTP_KEY, 503, "admin_unavailable");
  await limit(context, "admin-login", username, 8, 900);
  const admin = await db.prepare("SELECT * FROM admins WHERE username = ?").bind(username).first();
  const valid = await verifyPassword(body.password, admin?.password_hash);
  requireCondition(valid && admin.enabled, 401, "credentials");
  const secret = await decryptTotp(env.ADMIN_TOTP_KEY, admin.totp_ciphertext, username);
  const step = await totpStep(secret, clean(body.code, 6), now());
  requireCondition(step !== null, 401, "credentials");
  const result = await db.prepare("UPDATE admins SET last_totp_step = ? WHERE id = ? AND enabled = 1 AND last_totp_step < ?")
    .bind(step, admin.id, step).run();
  requireCondition(result.meta.changes === 1, 401, "credentials");
  return json({ ok: true, destination: "/admin/" }, 200, { "Set-Cookie": await sessionCookie(context, "admin", admin.id) });
}

export async function enrollStart(context, body, bootstrap = false) {
  const { db, env, url } = context;
  requireCondition(env.ADMIN_TOTP_KEY, 503, "admin_unavailable");
  const username = adminName(body.username);
  await limit(context, "admin-enroll", username, 5, 900);
  let creator = null;
  let roleId = 1;
  if (bootstrap) {
    requireCondition(env.ADMIN_BOOTSTRAP_TOKEN && typeof body.token === "string" &&
      await equal(env.ADMIN_BOOTSTRAP_TOKEN, body.token), 403, "forbidden");
    requireCondition(!(await db.prepare("SELECT 1 FROM admins LIMIT 1").first()), 409, "conflict");
  } else {
    creator = await requireAdmin(context, "admins.manage");
    roleId = body.roleId;
    requireCondition(Number.isSafeInteger(roleId) && roleId > 1 &&
      await db.prepare("SELECT 1 FROM admin_roles WHERE id = ?").bind(roleId).first(), 400, "invalid");
  }
  requireCondition(validPassword(body.password), 400, "password_length");
  requireCondition(!(await db.prepare("SELECT 1 FROM admins WHERE username = ?").bind(username).first()), 409, "conflict");

  const secret = newTotpSecret();
  const token = randomToken();
  await db.prepare("INSERT INTO admin_enrollments VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(await digest(token), creator?.id ?? null, username, await hashPassword(body.password),
      await encryptTotp(env.ADMIN_TOTP_KEY, secret, username), roleId, now() + 600).run();
  return json({ secret }, 200, { "Set-Cookie": cookie(url, "jswb3_pending_admin", token, 600, "/api/admin/") });
}

export async function enrollFinish(context, body) {
  const { db, env, request, url } = context;
  const token = cookieValue(request, "jswb3_pending_admin");
  requireCondition(token && env.ADMIN_TOTP_KEY, 400, "invalid");
  const key = await digest(token);
  const pending = await db.prepare("SELECT * FROM admin_enrollments WHERE digest = ? AND expires_at > ?").bind(key, now()).first();
  requireCondition(pending, 400, "invalid");
  const bootstrap = pending.creator === null;
  const creator = bootstrap ? null : await requireAdmin(context, "admins.manage");
  requireCondition(bootstrap ? env.ADMIN_BOOTSTRAP_TOKEN : creator.id === pending.creator, 403, "forbidden");
  await limit(context, "admin-enroll-confirm", key, 6, 600);
  const step = await totpStep(await decryptTotp(env.ADMIN_TOTP_KEY, pending.totp_ciphertext, pending.username), clean(body.code, 6), now());
  requireCondition(step !== null, 401, "credentials");
  const target = pending.username;
  const operations = [
    db.prepare(`
      INSERT INTO admins(username, password_hash, totp_ciphertext, last_totp_step, role_id, created_at)
      SELECT username, password_hash, totp_ciphertext, ?, role_id, unixepoch() FROM admin_enrollments
      WHERE digest = ? AND expires_at > ? AND (creator IS NOT NULL OR NOT EXISTS (SELECT 1 FROM admins))
      ON CONFLICT(username) DO NOTHING
    `).bind(step, key, now()),
    db.prepare(`
      INSERT INTO admin_audit(occurred_at, action, target, admin_id, admin_username)
      SELECT ?, ?, ?, ?, ? WHERE changes() = 1
    `).bind(now(), "admin.create", target, creator?.id ?? 1, creator?.username ?? target),
    db.prepare("DELETE FROM admin_enrollments WHERE digest = ?").bind(key),
  ];
  const [result] = await db.batch(operations);
  requireCondition(result.meta.changes === 1, 409, "conflict");
  return json({ ok: true, destination: "/admin/" }, 200,
    { "Set-Cookie": cookie(url, "jswb3_pending_admin", "", 0, "/api/admin/") });
}

function pageParams(url) {
  const value = Number(url.searchParams.get("page") ?? 1);
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, 1_000_000) : 1;
}

const pageSize = 20;

export async function listUsers(context) {
  const { db, url } = context;
  await requireAdmin(context, "users.read");
  const query = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
  const pattern = "%" + query.replace(/[\\%_]/g, "\\$&") + "%";
  const status=url.searchParams.get("status");
  const filter = "WHERE "+(status==="active"?"frozen=0 AND ":status==="inactive"?"frozen=1 AND ":"")+"(printf('U%05d', id) LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\')";
  const args = [pattern, pattern, pattern];
  const { total } = await db.prepare("SELECT count(*) AS total FROM users " + filter).bind(...args).first();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pageParams(url), totalPages);
  const { results } = await db.prepare(`
    SELECT id, email, username, registration_method, frozen, created_at, security_version,
      password_hash IS NOT NULL AS has_password
    FROM users ${filter} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?
  `).bind(...args, pageSize, (page - 1) * pageSize).all();
  return json({ users: results.map(userView), page, totalPages, total });
}

export async function updateUser(context, body) {
  const { db } = context;
  const admin = await requireAdmin(context, "users.write");
  const id = body.id;
  requireCondition(Number.isSafeInteger(id) && id > 0 && typeof body.frozen === "boolean", 400, "invalid");
  const username = clean(body.username, 60);
  const action = body.frozen ? "user.freeze" : "user.update";
  const [result] = await db.batch([
    db.prepare("UPDATE users SET username = ?, frozen = ? WHERE id = ?")
      .bind(username, Number(body.frozen), id),
    db.prepare(`
      INSERT INTO admin_audit(occurred_at, action, target, admin_id, admin_username)
      SELECT ?, ?, ?, ?, ? WHERE changes() = 1
    `).bind(now(), action, uid(id), admin.id, admin.username),
    db.prepare("DELETE FROM sessions WHERE kind = 'user' AND actor = ? AND ? = 1").bind(id, Number(body.frozen)),
  ]);
  requireCondition(result.meta.changes === 1, 404, "not_found");
  return json({ ok: true });
}

export async function listAudit(context) {
  const { db, url } = context;
  await requireAdmin(context, "audit.read");
  const q=(url.searchParams.get("q")||"").trim().slice(0,120);
  const keys=q ? Object.keys(auditLabels).filter(key=>auditLabels[key].some(
    label=>label.toLowerCase().includes(q.toLowerCase()))) : [];
  const filter=" WHERE instr(lower(action||' '||target||' '||admin_username||' '||id||' '||printf('A%05d',admin_id)),lower(?))"+
    (keys.length?" OR action IN ("+keys.map(()=>"?").join(",")+")":"");
  const { total } = await db.prepare("SELECT count(*) AS total FROM admin_audit"+filter).bind(q,...keys).first();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pageParams(url), totalPages);
  const { results } = await db.prepare("SELECT * FROM admin_audit"+filter+" ORDER BY occurred_at DESC, id DESC LIMIT ? OFFSET ?")
    .bind(q,...keys,pageSize, (page - 1) * pageSize).all();
  return json({ records: results.map(row => ({ ...row, actionLabel:auditLabels[row.action]??[row.action,row.action], adminUid: uid(row.admin_id, "A") })), page, totalPages });
}

export async function listAccess(context) {
  const { db, url } = context;
  const kind = url.searchParams.get("kind") === "roles" ? "roles" : "admins";
  await requireAdmin(context,kind==="roles"?"owner":"admins.manage");
  const table = kind === "roles" ? "admin_roles" : "admins";
  const fields = kind === "roles" ? "id, name, permissions" : "id, username, enabled, role_id";
  const q=(url.searchParams.get("q")||"").trim().slice(0,120);
  const status=url.searchParams.get("status");
  const filter=kind==="roles"?" WHERE instr(lower(id||' '||name||' '||permissions),lower(?))":
    " WHERE instr(lower(printf('A%05d',id)||' '||username||' '||role_id),lower(?))"+(status==="active"?" AND enabled=1":status==="inactive"?" AND enabled=0":"");
  const { total } = await db.prepare("SELECT count(*) AS total FROM " + table+filter).bind(q).first();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pageParams(url), totalPages);
  const { results } = await db.prepare(`SELECT ${fields},created_at FROM ${table}${filter} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`)
    .bind(q,pageSize, (page - 1) * pageSize).all();
  return json({ records: results, page, totalPages });
}

export async function saveRole(context, body) {
  const { db } = context;
  const admin = await requireAdmin(context, "owner");
  const name = clean(body.name, 60);
  requireCondition(name && Array.isArray(body.permissions) && body.permissions.length <= permissions.length &&
    body.permissions.every(permission => permissions.includes(permission)), 400, "invalid");
  requireCondition(body.id===1 || !body.permissions.some(p=>exclusive.includes(p)),403,"forbidden");
  requireCondition(!body.permissions.includes("payments.correct") || body.permissions.includes("payments.read"),400,"invalid");
  requireCondition(!body.permissions.includes("payments.review") || body.permissions.includes("payments.read"),400,"invalid");
  requireCondition(!body.permissions.includes("users.security") || body.permissions.includes("users.read"),400,"invalid");
  requireCondition(!body.permissions.includes("orders.reprice") || body.permissions.includes("orders.read"),400,"invalid");
  requireCondition(!body.permissions.includes("users.write") || body.permissions.includes("users.read"), 400, "invalid");
  requireCondition(!body.permissions.some(p=>p.startsWith("withdrawals.")) || body.permissions.includes("finance.read"),400,"invalid");
  const data = JSON.stringify([...new Set(body.permissions)]);
  const id = body.id;
  if(id===1) {
    // Only change the permission list. Role administration is tied to the
    // owner identity so even an empty selection remains recoverable.
    const current=await db.prepare("SELECT name,permissions FROM admin_roles WHERE id=1").first();
    requireCondition(name===current.name && body.previousPermissions===current.permissions,409,"conflict");
    const before=JSON.parse(current.permissions);
    const added=body.permissions.filter(p=>!before.includes(p));
    const removed=before.filter(p=>!body.permissions.includes(p));
    if(!added.length&&!removed.length) return json({ok:true});
    const target=["#1",...added.map(p=>"+"+p),...removed.map(p=>"-"+p)].join(" ");
    const [,record]=await db.batch([
      db.prepare("UPDATE admin_roles SET permissions=? WHERE id=1 AND permissions=? AND name=?")
        .bind(data,current.permissions,current.name),
      db.prepare(`INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username)
        SELECT unixepoch(),'role.owner',?,?,? WHERE changes()=1`).bind(target,admin.id,admin.username)
    ]);
    requireCondition(record.meta.changes===1,409,"conflict");
    return json({ok:true});
  }
  requireCondition(id == null || (Number.isSafeInteger(id) && id > 1), 400, "invalid");
  const previous=id==null?null:await db.prepare("SELECT name,permissions FROM admin_roles WHERE id=?").bind(id).first();
  if(id!=null)requireCondition(previous,409,"conflict");
  const before=JSON.parse(previous?.permissions??"[]"),after=JSON.parse(data);
  const target=[id==null?name:"#"+id+" "+previous.name+" → "+name,
    ...after.filter(p=>!before.includes(p)).map(p=>"+"+p),
    ...before.filter(p=>!after.includes(p)).map(p=>"-"+p)].join(" ");
  const mutation = id == null
    ? db.prepare("INSERT INTO admin_roles(name, permissions,created_at) VALUES (?, ?,unixepoch()) ON CONFLICT(name) DO NOTHING").bind(name, data)
    : db.prepare("UPDATE admin_roles SET name = ?, permissions = ? WHERE id = ? AND name=? AND permissions=? AND NOT EXISTS (SELECT 1 FROM admin_roles WHERE name = ? AND id <> ?)")
      .bind(name, data, id, previous.name, previous.permissions, name, id);
  const [result] = await db.batch([mutation, db.prepare(`
    INSERT INTO admin_audit(occurred_at, action, target, admin_id, admin_username)
    SELECT ?, ?, ?, ?, ? WHERE changes() = 1
  `).bind(now(), id == null ? "role.create" : "role.update", target, admin.id, admin.username)]);
  requireCondition(result.meta.changes === 1, 409, "conflict");
  return json({ ok: true });
}

export async function updateAdmin(context, body) {
  const { db } = context;
  const actor = await requireAdmin(context, "admins.manage");
  const { id, roleId, enabled } = body;
  requireCondition(Number.isSafeInteger(id) && id > 1 && Number.isSafeInteger(roleId) && roleId > 1 &&
    typeof enabled === "boolean", 400, "invalid");
  const old=await db.prepare("SELECT role_id,enabled FROM admins WHERE id=? AND role_id<>1").bind(id).first();
  requireCondition(old,404,"not_found");
  const target=uid(id,"A")+" role "+old.role_id+" → "+roleId+" enabled "+old.enabled+" → "+Number(enabled);
  // Audit and invalidate sessions only if the previously observed assignment still matches.
  const [result]=await db.batch([
    db.prepare(`UPDATE admins SET role_id=?1,enabled=?2 WHERE id=?3 AND role_id=?4 AND enabled=?5
      AND EXISTS(SELECT 1 FROM admin_roles WHERE id=?1)`).bind(roleId,Number(enabled),id,old.role_id,old.enabled),
    db.prepare(`INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username)
      SELECT ?,?,?,?,? WHERE changes()=1`).bind(now(),enabled?"admin.update":"admin.disable",target,actor.id,actor.username),
    db.prepare("DELETE FROM sessions WHERE kind='admin' AND actor=? AND changes()=1 AND ?=1")
      .bind(id,Number(!enabled||old.role_id!==roleId||old.enabled!==Number(enabled)))
  ]);
  requireCondition(result.meta.changes===1,404,"not_found");
  return json({ ok: true });
}

export async function adminLogout(context) {
  return json({ ok: true, destination: "/admin/" }, 200, { "Set-Cookie": await clearSession(context, "admin") });
}

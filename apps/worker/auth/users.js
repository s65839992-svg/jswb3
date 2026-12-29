import {finishSignIn} from "./registration.js";
import { codeMail } from "../../mail/template.js";
import { digest, hashPassword, numericCode, randomToken, sign, validPassword, verifyPassword } from "./crypto.js";
import {
  clean, cookie, cookieValue, destination, emailAddress, json, limit, now,
  redirect, requireCondition, sessionCookie, sessionId, uid,
} from "./http.js";

const publicFields = "id, email, username, registration_method, created_at, frozen";

export function userView(row) {
  return { ...row, uid: uid(row.id) };
}

export async function currentUser(context, password = false) {
  const id = await sessionId(context, "user");
  if (!id) return null;
  return context.db.prepare(`SELECT ${publicFields}${password ? ", password_hash" : ""} FROM users WHERE id = ? AND frozen = 0`)
    .bind(id).first();
}

async function requireUser(context) {
  const user = await currentUser(context, true);
  requireCondition(user, 401, "login_required");
  return user;
}

function codeDigest(secret, email, purpose, owner, code) {
  return sign(secret, JSON.stringify([email, purpose, owner, code]));
}

export const linkProviders={apple:"Apple ID",telegram:"Telegram",github:"GitHub",x:"X"};

export async function linkSource(context,user){
  if(user.email || !Object.hasOwn(linkProviders,user.registration_method)) return null;
  const row=await context.db.prepare(`SELECT i.provider FROM linkable_social_users a
    JOIN oauth_identities i ON i.user_id=a.id WHERE a.id=? AND i.provider=?`)
    .bind(user.id,user.registration_method).first();
  return row?.provider;
}

async function linking(context,body){
  const user=await requireUser(context);
  const provider=await linkSource(context,user);
  requireCondition(provider && body.provider===provider && body.expectedUser===uid(user.id),409,"link_blocked");
  const session=await digest(cookieValue(context.request,"jswb3_user"));
  return {user,provider,session};
}

async function codeOwner(context, purpose) {
  requireCondition(purpose === "login" || purpose === "bind", 400, "invalid");
  return purpose === "login" ? 0 : (await requireUser(context)).id;
}

export async function sendCode(context, body) {
  const { db, env } = context;
  const email = emailAddress(body.email);
  const link=body.purpose==="link"?await linking(context,body):null;
  const owner=link?link.user.id:await codeOwner(context,body.purpose);
  if(link) {
    await limit(context,"social-link-send",String(owner),5,900);
    await limit(context,"social-link-ip",context.request.headers.get("CF-Connecting-IP")??"local",12,900);
  }
  requireCondition(env.RESEND_API_KEY && env.AUTH_EMAIL_FROM && env.AUTH_CODE_KEY, 503, "email_unavailable");
  await limit(context, "email-send", email, 4, 900);
  const code = numericCode();
  const scope=link?["link",link.provider,link.session]:body.purpose;
  const value = await codeDigest(env.AUTH_CODE_KEY, email, scope, owner, code);
  await db.prepare(`
    INSERT INTO email_codes VALUES (?, ?, ?, ?, ?, 0)
    ON CONFLICT(email, purpose, owner) DO UPDATE SET digest = excluded.digest, expires_at = excluded.expires_at, attempts = 0
  `).bind(email, body.purpose, owner, value, now() + 600).run();
  let sent;
  try {
    const english = body.language === "en";
    sent = (await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json", "Idempotency-Key": value },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        ...codeMail(env.AUTH_EMAIL_FROM,code,body.purpose,english,link?linkProviders[link.provider]:null), to: [email],
      }),
    })).ok;
  } catch {
    sent = false;
  }
  if (!sent) {
    await db.prepare("DELETE FROM email_codes WHERE email = ? AND purpose = ? AND owner = ? AND digest = ?")
      .bind(email, body.purpose, owner, value).run();
  }
  requireCondition(sent, 503, "email_unavailable");
  return json({ ok: true });
}

async function consumeCode(context, email, purpose, owner, input, scope=purpose) {
  const { db, env } = context;
  requireCondition(env.AUTH_CODE_KEY, 503, "email_unavailable");
  const code = clean(input, 6);
  requireCondition(/^\d{6}$/.test(code), 400, "invalid_code");
  await limit(context, "email-verify", email, 10, 900);
  const value = await codeDigest(env.AUTH_CODE_KEY, email, scope, owner, code);
  const row = await db.prepare(`
    DELETE FROM email_codes WHERE email = ? AND purpose = ? AND owner = ?
      AND digest = ? AND expires_at > ? AND attempts < 5 RETURNING 1 AS consumed
  `).bind(email, purpose, owner, value, now()).first();
  if (row) return;
  await db.prepare("UPDATE email_codes SET attempts = attempts + 1 WHERE email = ? AND purpose = ? AND owner = ? AND attempts < 5")
    .bind(email, purpose, owner).run();
  requireCondition(false, 401, "invalid_code");
}

export async function userLogin(context, body) {
  const { db } = context;
  const email = emailAddress(body.email);
  requireCondition(body.method === "code" || body.method === "password", 400, "invalid");
  if (body.method === "code") {
    await consumeCode(context, email, "login", 0, body.code);
    await db.prepare(`
      INSERT INTO users(email, registration_method, created_at)
      SELECT ?, 'email', ? WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = ?)
      ON CONFLICT(email) DO NOTHING
    `).bind(email, now(), email).run();
  }
  const user = await db.prepare("SELECT id, password_hash, frozen FROM users WHERE email = ?").bind(email).first();
  if (body.method === "password") {
    await limit(context, "user-password", email, 8, 900);
    const valid = await verifyPassword(body.password, user?.password_hash);
    requireCondition(valid, 401, "credentials");
  }
  requireCondition(user && !user.frozen, 401, "credentials");
  const {headers,target}=await finishSignIn(context,user.id,body.destination);
  return json({ok:true,destination:target},200,headers);
}

export async function saveProfile(context, body) {
  const user = await requireUser(context);
  const username = clean(body.username, 60);
  requireCondition(username, 400, "invalid");
  await context.db.prepare("UPDATE users SET username = ? WHERE id = ? AND frozen = 0")
    .bind(username, user.id).run();
  return json({ ok: true });
}

export async function setPassword(context, body) {
  const user = await requireUser(context);
  requireCondition(validPassword(body.password), 400, "password_length");
  await limit(context, "set-password", user.id, 6, 900);
  if (user.password_hash) requireCondition(await verifyPassword(body.current, user.password_hash), 401, "credentials");
  const passwordHash = await hashPassword(body.password);
  const result = await context.db.prepare("UPDATE users SET password_hash = ? WHERE id = ? AND password_hash IS ? AND frozen = 0")
    .bind(passwordHash, user.id, user.password_hash).run();
  requireCondition(result.meta.changes === 1, 409, "conflict");
  await context.db.prepare("DELETE FROM sessions WHERE kind = 'user' AND actor = ?").bind(user.id).run();
  return json({ ok: true }, 200, { "Set-Cookie": await sessionCookie(context, "user", user.id) });
}

export async function linkExisting(context,body){
  const {user,provider,session}=await linking(context,body);
  const email=emailAddress(body.email);
  requireCondition(body.confirm==="yes",400,"invalid");
  await consumeCode(context,email,"link",user.id,body.code,["link",provider,session]);
  const target=await context.db.prepare(`UPDATE oauth_identities SET user_id=(
      SELECT id FROM users WHERE email=?1 AND frozen=0)
    WHERE user_id=?2 AND provider=?3 AND user_id IN (SELECT id FROM linkable_social_users)
      AND EXISTS(SELECT 1 FROM sessions WHERE kind='user' AND actor=?2 AND digest=?4 AND expires_at>unixepoch())
      AND EXISTS(SELECT 1 FROM users t WHERE t.email=?1 AND t.frozen=0 AND t.id<>?2
        AND NOT EXISTS(SELECT 1 FROM oauth_identities i WHERE i.user_id=t.id AND i.provider=?3))
    RETURNING user_id`).bind(email,user.id,provider,session).first();
  requireCondition(target,409,"link_blocked");
  const signin=await finishSignIn(context,target.user_id,"/my");
  return json({ok:true,destination:signin.target},200,signin.headers);
}

export async function bindEmail(context, body) {
  const user = await requireUser(context);
  const email = emailAddress(body.email);
  requireCondition(!user.email || user.email === email, 409, "email_already_bound");
  await consumeCode(context, email, "bind", user.id, body.code);
  const result = await context.db.prepare(`
    UPDATE users SET email = ? WHERE id = ? AND frozen = 0 AND (email IS NULL OR email = ?)
      AND NOT EXISTS (SELECT 1 FROM users WHERE email = ? AND id <> ?)
  `).bind(email, user.id, email, email, user.id).run();
  requireCondition(result.meta.changes === 1, 409, "email_conflict");
  return json({ ok: true, destination: destination(body.destination) });
}

export async function requirePublisher(context) {
  const user = await requireUser(context);
  requireCondition(user.email, 403, "verify_email");
  return { uid: uid(user.id), email: user.email };
}

function configured(env) {
  return Boolean(env.GOOGLE_OAUTH_ENABLED === "true" && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REDIRECT_URI);
}

export async function beginGoogle(context) {
  const { db, env, url } = context;
  requireCondition(configured(env) && env.GOOGLE_REDIRECT_URI === url.origin + "/auth/google/callback", 503, "google_unavailable");
  await limit(context, "google-start", context.request.headers.get("CF-Connecting-IP") ?? "local", 12, 600);
  const state = randomToken();
  const verifier = randomToken(48);
  await db.prepare("INSERT INTO oauth_states VALUES (?, ?, ?, ?)")
    .bind(await digest(state), verifier, destination(url.searchParams.get("next")), now() + 600).run();
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: env.GOOGLE_REDIRECT_URI, response_type: "code",
    scope: "openid email", state, code_challenge: await digest(verifier), code_challenge_method: "S256",
  });
  return redirect("https://accounts.google.com/o/oauth2/v2/auth?" + params,
    { "Set-Cookie": cookie(url, "jswb3_oauth", state, 600, "/auth/google/callback") });
}

export async function finishGoogle(context) {
  const { db, env, url, request } = context;
  const state = url.searchParams.get("state");
  requireCondition(configured(env) && env.GOOGLE_REDIRECT_URI === url.origin + "/auth/google/callback", 503, "google_unavailable");
  requireCondition(state && state === cookieValue(request, "jswb3_oauth"), 400, "oauth_state");
  const flow = await db.prepare("DELETE FROM oauth_states WHERE state = ? AND expires_at > ? RETURNING verifier, destination")
    .bind(await digest(state), now()).first();
  const code = url.searchParams.get("code");
  requireCondition(flow && code && !url.searchParams.has("error"), 400, "oauth_state");
  let subject;
  let verifiedEmail, authoritative=false;
  try {
    const token = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", redirect:"manual", signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: env.GOOGLE_REDIRECT_URI, grant_type: "authorization_code", code_verifier: flow.verifier,
      }),
    });
    if (!token.ok) throw new Error("token exchange failed");
    const { access_token: accessToken } = await token.json();
    if (!accessToken) throw new Error("missing access token");
    const response = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: "Bearer " + accessToken }, redirect:"manual", signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("userinfo failed");
    const profile = await response.json();
    subject = clean(profile.sub, 255);
    if (!subject || subject!==profile.sub || profile.email_verified!==true) throw new Error("unverified identity");
    verifiedEmail = emailAddress(profile.email);
    const domain=verifiedEmail.split("@")[1];
    authoritative=domain==="gmail.com" ||
      (typeof profile.hd==="string" && profile.hd.toLowerCase()===domain);
  } catch {
    requireCondition(false, 502, "oauth_failed");
  }
  requireCondition(subject, 502, "oauth_failed");
  await db.batch([
    // Only link a previously unseen Google subject to a single, unfrozen mailbox.
    // Never transfer an existing login or replace another subject on that account.
    db.prepare(`INSERT INTO oauth_identities(provider,subject,user_id)
      SELECT 'google',?1,u.id FROM users u
      WHERE ?2=1 AND u.email=?3 AND u.frozen=0
        AND NOT EXISTS (SELECT 1 FROM oauth_identities i WHERE i.provider='google'
          AND (i.subject=?1 OR i.user_id=u.id))`).bind(subject,authoritative?1:0,verifiedEmail),
    db.prepare(`
      INSERT INTO users(registration_method, created_at)
      SELECT 'google', ? WHERE NOT EXISTS (SELECT 1 FROM oauth_identities WHERE provider = 'google' AND subject = ?)
        AND NOT EXISTS (SELECT 1 FROM users WHERE email = ?)
    `).bind(now(), subject, verifiedEmail ?? null),
    db.prepare("INSERT INTO oauth_identities SELECT 'google', ?, last_insert_rowid() WHERE changes() = 1").bind(subject),
  ]);
  const user = await db.prepare(`
    SELECT users.id, users.frozen FROM oauth_identities JOIN users ON users.id = oauth_identities.user_id
    WHERE provider = 'google' AND subject = ?
  `).bind(subject).first();
  requireCondition(user, 409, "email_conflict");
  requireCondition(!user.frozen, 401, "credentials");
  const {headers,target}=await finishSignIn(context,user.id,flow.destination);
  headers.append("Set-Cookie", cookie(url, "jswb3_oauth", "", 0, "/auth/google/callback"));
  headers.set("Referrer-Policy","no-referrer");
  headers.set("Location", target);
  headers.set("Cache-Control", "no-store");
  return new Response(null, { status: 303, headers });
}

import { digest, randomToken } from "./crypto.js";

export class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

export function requireCondition(condition, status, code) {
  if (!condition) throw new HttpError(status, code);
}

export function json(data, status = 200, headers = {}) {
  if(headers instanceof Headers){
    headers.set("Cache-Control","no-store");
    return Response.json(data,{status,headers});
  }
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export function redirect(target, headers = {}) {
  return new Response(null, { status: 303, headers: { Location: target, "Cache-Control": "no-store", ...headers } });
}

export function now() {
  return Math.floor(Date.now() / 1000);
}

export async function readBody(request, url) {
  requireCondition(request.headers.get("Origin") === url.origin, 403, "origin");
  requireCondition(request.headers.get("Content-Type")?.split(";")[0] === "application/json", 415, "invalid");
  const reader = request.body?.getReader();
  requireCondition(reader, 400, "invalid");
  const chunks = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 8192) {
      await reader.cancel();
      throw new HttpError(413, "invalid");
    }
    chunks.push(value);
  }
  let body;
  try {
    body = JSON.parse(await new Blob(chunks).text());
  } catch {
    throw new HttpError(400, "invalid");
  }
  requireCondition(body && typeof body === "object" && !Array.isArray(body), 400, "invalid");
  return body;
}

export function clean(value, maximum) {
  requireCondition(typeof value === "string" && value.trim().length <= maximum, 400, "invalid");
  return value.trim();
}

export function emailAddress(value) {
  const email = clean(value, 254).toLowerCase();
  requireCondition(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 400, "invalid_email");
  return email;
}

export function destination(value) {
  // Preserve only the exact relative paths emitted by transaction notifications.
  if(typeof value==="string"&&/^\/my\/(?:orders\?(?:match=|tab=invites&q=)[1-9]\d{0,14}|balance\?view=(?:requests|activity&ref=[1-9]\d{0,14}))$/.test(value))return value;
  if (["/my", "/my/listings", "/my/invitations", "/my/cases", "/my/orders", "/my/balance", "/escrow", "/publish"].includes(value)) return value;
  if (typeof value === "string" && /^\/(orders|listings)\/[1-9][0-9]*$/.test(value)) return value;
  return typeof value === "string" && /^\/publish\?kind=(sell-app|service|sell-account|buy-app|buy-account)$/.test(value) ? value : "/my";
}

export function cookieValue(request, name) {
  const prefix = name + "=";
  const value = request.headers.get("Cookie")?.split(";").map(item => item.trim()).find(item => item.startsWith(prefix));
  return value?.slice(prefix.length);
}

export function cookie(url, name, value, seconds, path = "/") {
  const secure = url.protocol === "https:" ? "; Secure" : "";
  return `${name}=${value}; Path=${path}; Max-Age=${seconds}; HttpOnly; SameSite=Lax${secure}`;
}

const sessionNames = { user: "jswb3_user", admin: "jswb3_admin" };
export const sessionDurations = { user: 86400 * 7, admin: 3600 * 8 };

export async function sessionCookie(context, kind, id) {
  const { db, url } = context;
  const token = randomToken();
  const seconds = sessionDurations[kind];
  await db.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?)").bind(await digest(token), kind, id, now() + seconds).run();
  return cookie(url, sessionNames[kind], token, seconds);
}

export async function sessionDigest(request, kind) {
  const token = cookieValue(request, sessionNames[kind]);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return digest(token);
}

export async function sessionId({ db, request }, kind) {
  const key = await sessionDigest(request,kind);
  if (!key) return null;
  const row = await db.prepare("SELECT actor FROM sessions WHERE digest = ? AND kind = ? AND expires_at > ?")
    .bind(key, kind, now()).first();
  return row?.actor ?? null;
}

export async function clearSession({ db, request, url }, kind) {
  const token = cookieValue(request, sessionNames[kind]);
  if (token) await db.prepare("DELETE FROM sessions WHERE digest = ? AND kind = ?").bind(await digest(token), kind).run();
  return cookie(url, sessionNames[kind], "", 0);
}

export async function limit({ db, request }, action, subject, max, seconds) {
  const current = now();
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  // Bound both source and target independently.
  const keys = [`source:${action}:${ip}`, `target:${action}:${subject}`];
  const results = await db.batch(await Promise.all(keys.map(async key => db.prepare(`
    INSERT INTO auth_limits VALUES (?, ?, 1)
    ON CONFLICT(key) DO UPDATE SET
      count = CASE WHEN expires_at <= ? THEN 1 ELSE count + 1 END,
      expires_at = CASE WHEN expires_at <= ? THEN excluded.expires_at ELSE expires_at END
    RETURNING count
  `).bind(await digest(key), current + seconds, current, current))));
  requireCondition(results[0].results[0].count <= max * 4 && results[1].results[0].count <= max, 429, "rate");
}

export function uid(id, prefix = "U") {
  return prefix + String(id).padStart(5, "0");
}

import { choices, fields, isBuyer, kinds, multiples, statuses } from "./schema.js";
import { clean, json, now, requireCondition, uid } from "../worker/auth/http.js";
import { currentUser, requirePublisher } from "../worker/auth/users.js";
import { requireAdmin } from "../worker/auth/admin.js";

const pageSize = 20;
const amountFields = new Set(["price", "min", "max"]);

function validEnum(options, value) {
  return typeof value === "string" && Object.hasOwn(options, value);
}

function validateDetails(kind, body) {
  const details = {};
  for (const key of fields(kind)) {
    const value = body[key];
    if (key === "warrantyDays" && body.warranty !== "yes") continue;
    const options = choices(kind, key);
    if (multiples.has(key)) {
      requireCondition(Array.isArray(value) && value.length <= Object.keys(options).length &&
        value.every(item => validEnum(options, item)), 400, "listing_invalid");
      requireCondition(key !== "regions" || value.length > 0, 400, "listing_regions");
      details[key] = [...new Set(value)].sort();
    } else if (options) {
      requireCondition(validEnum(options, value), 400, "listing_invalid");
      details[key] = value;
    } else {
      const amount = amountFields.has(key);
      const integer = !amount || ["sell-app","buy-app","buy-account"].includes(kind);
      const format = integer ? /^[1-9][0-9]{0,8}$/ : /^(0|[1-9][0-9]{0,8})(\.[0-9]{1,2})?$/;
      requireCondition(typeof value === "string" && format.test(value) && Number(value) > 0, 400, "listing_number");
      details[key] = value;
    }
  }
  requireCondition(!details.min || Number(details.min) <= Number(details.max), 400, "listing_budget");
  requireCondition(!details.custom?.includes("h5") || !details.custom.includes("native"), 400, "listing_exclusive");
  // Older clients omit the description. Keep their submission keys replayable.
  if (body.note !== undefined) {
    details.note = clean(body.note, 600);
    requireCondition(details.note, 400, "listing_invalid");
  }
  return details;
}

export async function createListing(context, body) {
  const { db } = context;
  const publisher = await requirePublisher(context);
  const user = await currentUser(context);
  requireCondition(user && user.email === publisher.email, 403, "verify_email");
  const { kind, channel, submission } = body;
  requireCondition(validEnum(kinds, kind) && validEnum(choices(kind, "channel"), channel) &&
    typeof submission === "string" && /^[a-zA-Z0-9_-]{22}$/.test(submission), 400, "listing_invalid");
  const title = clean(body.title, 80);
  const contact = clean(body.contact, 200);
  requireCondition(title && contact, 400, "listing_invalid");
  const data=validateDetails(kind, body);
  const details=JSON.stringify(data);
  const amount=Math.round(Number(data.price??data.min)*1000000);
  const time = now();
  const result = await db.prepare(`
    INSERT INTO listings(owner_id,owner_email,owner_name,submission_key,kind,title,channel,contact,details,created_at,updated_at)
    SELECT id,email,username,?,?,?,?,?,?,?,? FROM users
    WHERE id=? AND email=? AND frozen=0 AND (SELECT market_min FROM system_parameters)<=?
    ON CONFLICT(owner_id,submission_key) DO NOTHING
    RETURNING id
  `).bind(submission, kind, title, channel, contact, details, time, time, user.id, publisher.email, amount).first();
  const row = result ?? await db.prepare(`
    SELECT l.id,l.kind,l.title,l.channel,l.contact,l.details
    FROM listings l JOIN users u ON u.id=l.owner_id
    WHERE l.owner_id=? AND l.submission_key=? AND u.email=? AND u.frozen=0
  `).bind(user.id, submission, publisher.email).first();
  if(!row) requireCondition(amount>=await db.prepare("SELECT market_min FROM system_parameters").first("market_min"),400,"market_min");
  requireCondition(row, 403, "verify_email");
  if (!result) {
    requireCondition(row.kind === kind && row.title === title && row.channel === channel &&
      row.contact === contact && row.details === details, 409, "conflict");
  }
  return json({ ok: true, destination: "/my/listings" }, result ? 201 : 200);
}

export function listingId(id) {
  requireCondition(typeof id === "string" && /^[1-9][0-9]{0,14}$/.test(id), 404, "not_found");
  return Number(id);
}

export async function cancelListing(context, body) {
  const user = await currentUser(context);
  requireCondition(user, 401, "login_required");
  const id = listingId(body.id);
  const row = await context.db.prepare(`
    UPDATE listings SET status='cancelled',updated_at=?
    WHERE id=? AND owner_id=? AND status IN ('open','hidden')
      AND EXISTS (SELECT 1 FROM users WHERE id=? AND frozen=0) RETURNING id
  `).bind(now(), id, user.id, user.id).first();
  if (!row) {
    const existing = await context.db.prepare("SELECT status FROM listings WHERE id=? AND owner_id=?").bind(id, user.id).first();
    requireCondition(existing, 404, "not_found");
    requireCondition(existing.status === "cancelled", 409, "listing_state");
  }
  return json({ ok: true, destination: "/my/listings" });
}

export async function moderateListing(context, body) {
  const admin = await requireAdmin(context, "listings.manage");
  const id = listingId(body.id);
  const status = body.status;
  requireCondition(status === "hidden" || status === "open", 400, "listing_invalid");
  const previous = status === "open" ? "hidden" : "open";
  const time = now();
  const [result] = await context.db.batch([
    context.db.prepare("UPDATE listings SET status=?,updated_at=? WHERE id=? AND status=?")
      .bind(status,time,id,previous),
    context.db.prepare(`
      INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username)
      SELECT ?,?,?,?,? WHERE changes()=1
    `).bind(time, status === "open" ? "listing.restore" : "listing.hide", listingNumber(id), admin.id, admin.username),
  ]);
  requireCondition(result.meta.changes === 1, 409, "listing_state");
  return json({ ok: true });
}

export const listingNumber = id => "L" + String(id).padStart(6,"0");

export async function listListings({ db, url, launch }, scope, actor) {
  const q = (url.searchParams.get("q") ?? "").trim().slice(0,120);
  const publicList = scope === "market" || scope === "demand";
  const platform = publicList ? url.searchParams.get("platform") : null;
  const kind = url.searchParams.get("kind");
  const status = url.searchParams.get("status");
  const number=scope==="admin"?(url.searchParams.get("number")||"").slice(0,20):"";
  const where = [];
  if(publicList && launch?.accounts===false) where.push("kind NOT IN ('sell-account','buy-account')");
  const values = [];
  if(number){where.push("id=?");values.push(number.replace(/^L/i,""));}
  if (scope === "market" || scope === "demand") {
    where.push(scope === "market" ? "kind NOT IN ('buy-app','buy-account')" : "kind IN ('buy-app','buy-account')", "status='open'");
  } else if (scope === "mine") {
    where.push("owner_id=?");
    values.push(actor.id);
  }
  if (validEnum(choices("sell-app", "platform"), platform)) {
    where.push("json_extract(details,'$.platform')=?");
    values.push(platform);
  }
  if (validEnum(kinds, kind)) {
    where.push("kind=?");
    values.push(kind);
  }
  if (scope !== "market" && scope !== "demand" && validEnum(statuses, status)) {
    where.push("status=?");
    values.push(status);
  }
  if (q) {
    const columns = scope === "admin"
      ? ["printf('U%05d',owner_id)", "owner_name", "owner_email"]
      : ["printf('L%06d',id)", "title"];
    const predicates = columns.map(column => "instr(lower(" + column + "), lower(?)) > 0");
    values.push(...columns.map(() => q));
    if (publicList) {
      const term = q.toLowerCase().replace(/\s/g, "");
      for (const [id, names] of Object.entries(kinds)) {
        if (names.some(name => name.toLowerCase().replace(/\s/g, "").includes(term))) {
          predicates.push("kind=?");
          values.push(id);
        }
      }
    }
    where.push("(" + predicates.join(" OR ") + ")");
  }
  const clause = where.length ? "WHERE " + where.join(" AND ") : "";
  const { total } = await db.prepare("SELECT count(*) AS total FROM listings " + clause).bind(...values).first();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const requested = Number(url.searchParams.get("page"));
  const page = Number.isSafeInteger(requested) ? Math.min(totalPages, Math.max(1, requested)) : 1;
  const ownerFields = scope === "admin" ? ", owner_id, owner_email, owner_name, details" : "";
  const { results } = await db.prepare(`
    SELECT id, kind, title, status, created_at${ownerFields}${publicList ? ", details" : ""}
    FROM listings ${clause} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?
  `).bind(...values,pageSize,(page-1)*pageSize).all();
  return { page, totalPages, number, q, kind, status, platform, records: results.map(row => ({
    ...row, number: listingNumber(row.id), ...(scope === "admin" ? { ownerUid: uid(row.owner_id) } : {}),
  })) };
}

export async function adminListings(context) {
  await requireAdmin(context, "listings.manage");
  return json(await listListings(context, "admin"));
}

export async function listingDetail(context, id) {
  const item = await context.db.prepare("SELECT id,owner_id,kind,title,channel,contact,details,status,created_at FROM listings WHERE id=?").bind(id).first();
  requireCondition(item, 404, "not_found");
  if (item.status !== "open" || (context.launch?.accounts===false && item.kind.endsWith("-account"))) {
    const user = await currentUser(context);
    requireCondition(user?.id === item.owner_id, 404, "not_found");
  }
  return { ...item, role: isBuyer(item.kind) ? "buyer" : "seller", details: JSON.parse(item.details), number: listingNumber(id) };
}

import { now } from "../worker/auth/http.js";
import { noticeMail } from "../mail/template.js";

export async function sendMatchNotifications({ db, env, request }) {
  if (!env.RESEND_API_KEY || !env.AUTH_EMAIL_FROM) return;
  // Let the triggering order request start its own queue before any slow
  // matching batch. Keep scheduled fairness, retry slots and concurrency bounds.
  const orderFirst=request&&new URL(request.url).pathname.startsWith("/api/orders/");
  for (const table of orderFirst?["order_mail","match_notifications"]:["match_notifications","order_mail"]) {
    await sendBatch(db,env,table);
  }
}

async function sendBatch(db,env,table) {
  const time = now();
  // Protect two retry slots under sustained new traffic. Unused slots spill
  // to either group. Keep claiming and the cooldown in one atomic statement.
  const { results } = await db.prepare(`
    UPDATE ${table} SET attempted_at = ?1
    WHERE id IN (
      WITH fresh AS (
        SELECT id FROM ${table} WHERE sent_at IS NULL AND attempted_at IS NULL ORDER BY id LIMIT 10
      ), retries AS (
        SELECT id,attempted_at FROM ${table} WHERE sent_at IS NULL AND attempted_at <= ?1 - 60
        ORDER BY attempted_at,id LIMIT 10
      ), queue AS (
        SELECT id,1 AS priority,0 AS last_try FROM fresh
        UNION ALL
        SELECT id,CASE WHEN row_number() OVER (ORDER BY attempted_at,id)<=2 THEN 0 ELSE 2 END,attempted_at FROM retries
      )
      SELECT id FROM queue ORDER BY priority,last_try,id LIMIT 10
    )
    RETURNING id, recipient_id, event, ${table==="order_mail" ? "source_id" : "match_id"} AS source
  `).bind(time).all();
  await Promise.all(results.map(async item => {
    const recipient = await db.prepare("SELECT email FROM users WHERE id = ?").bind(item.recipient_id).first();
    if (!recipient?.email) return;
    // Repeat deliveries use a negated case ID as their unique notification key.
    let reference = item.source;
    if (item.event === "review" && reference < 0) {
      reference = await db.prepare("SELECT order_id FROM returned_deliveries WHERE case_id=?").bind(-reference).first("order_id");
    }
    const mail = noticeMail(env.AUTH_EMAIL_FROM,item.event,reference);
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST", redirect:"manual",
      headers: {
        Authorization: "Bearer " + env.RESEND_API_KEY,
        "Content-Type": "application/json",
        "Idempotency-Key": (table==="order_mail" ? "jswb3-staging-order-" : "jswb3-staging-match-") + item.id,
      },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        ...mail, to: [recipient.email],
      }),
    }).catch(() => null);
    // HTTP success alone does not acknowledge the queued message. A retry
    // keeps the same key if the response body was lost in transit.
    const receipt=response?.ok?await response.json().catch(()=>null):null;
    if (typeof receipt?.id==="string"&&receipt.id.trim()&&!receipt.error) {
      await db.prepare(`UPDATE ${table} SET sent_at = ? WHERE id = ? AND sent_at IS NULL AND attempted_at = ?`).bind(now(), item.id,time).run();
    }
  }));
}

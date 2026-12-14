import { now } from "../worker/auth/http.js";

const messages = {
  matched: "挂单已匹配 / Listing matched",
  quote_requested: "请在 45 分钟内提交报价 / Submit your quote within 45 minutes",
  quote_submitted: "买家已更新报价，请核对并确认 / Review the buyer's latest quote",
  quote_confirmed: "商家已确认报价 / Seller confirmed your quote",
  cancelled: "买家已取消求购 / The buyer cancelled the request",
};

export async function sendMatchNotifications({ db, env }) {
  if (!env.RESEND_API_KEY || !env.AUTH_EMAIL_FROM) return;
  const time = now();
  const { results } = await db.prepare(`
    UPDATE match_notifications SET attempted_at = ?1
    WHERE id IN (
      SELECT id FROM match_notifications WHERE sent_at IS NULL
        AND (attempted_at IS NULL OR attempted_at <= ?1 - 60)
      ORDER BY id LIMIT 10
    )
    RETURNING id, recipient_id, event
  `).bind(time).all();
  await Promise.all(results.map(async item => {
    const recipient = await db.prepare("SELECT email FROM users WHERE id = ?").bind(item.recipient_id).first();
    if (!recipient?.email) return;
    const subject = messages[item.event];
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + env.RESEND_API_KEY,
        "Content-Type": "application/json",
        "Idempotency-Key": "jswb3-staging-match-" + item.id,
      },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        from: env.AUTH_EMAIL_FROM, to: [recipient.email], subject,
        text: subject + "\n" + "https://jswb3-staging.bitmorgan.workers.dev/my/orders",
      }),
    }).catch(() => null);
    if (response?.ok) {
      await db.prepare("UPDATE match_notifications SET sent_at = ? WHERE id = ?").bind(now(), item.id).run();
    }
  }));
}

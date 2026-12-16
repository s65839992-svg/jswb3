import { now } from "../worker/auth/http.js";

const messages = {
  withdraw_requested:"提现已申请，金额已预留 / Withdrawal requested and reserved",
  withdraw_paid:"提现已确认 / Withdrawal confirmed",
  withdraw_released:"提现已关闭，预留已释放 / Withdrawal closed and funds released",
  withdraw_checking:"提现待核查，请勿重复申请 / Withdrawal under review",
  review:"商家已交付，请在24小时内验收 / Review delivery within 24 hours",
  dispute:"收到售后申请，请查看订单 / New order dispute",
  decision:"售后申请已裁决 / Dispute resolved",
  balance:"测试余额已入账 / Test balance credited",
  payment: "订单已生成，请选择测试网络付款 / Order ready for test payment",
  delivery: "付款已核销，请交付 / Payment verified, please deliver",
  invite: "请在 60 分钟内确认担保条款 / Review escrow terms within 60 minutes",
  matched: "挂单已匹配 / Listing matched",
  quote_requested: "请在 45 分钟内提交报价 / Submit your quote within 45 minutes",
  quote_submitted: "买家已更新报价，请核对并确认 / Review the buyer's latest quote",
  quote_confirmed: "商家已确认报价 / Seller confirmed your quote",
  cancelled: "买家已取消求购 / The buyer cancelled the request",
};

export async function sendMatchNotifications({ db, env }) {
  if (!env.RESEND_API_KEY || !env.AUTH_EMAIL_FROM) return;
  for (const table of ["match_notifications","order_mail"]) {
    await sendBatch(db,env,table);
  }
}

async function sendBatch(db,env,table) {
  const time = now();
  const { results } = await db.prepare(`
    UPDATE ${table} SET attempted_at = ?1
    WHERE id IN (
      SELECT id FROM ${table} WHERE sent_at IS NULL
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
        "Idempotency-Key": (table==="order_mail" ? "jswb3-staging-order-" : "jswb3-staging-match-") + item.id,
      },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        from: env.AUTH_EMAIL_FROM, to: [recipient.email], subject,
        text: subject + "\n" + "https://jswb3-staging.bitmorgan.workers.dev/my/" + (item.event.startsWith("withdraw_")?"balance":"orders"),
      }),
    }).catch(() => null);
    if (response?.ok) {
      await db.prepare(`UPDATE ${table} SET sent_at = ? WHERE id = ?`).bind(now(), item.id).run();
    }
  }));
}

import { configurations } from "./chain.js";

// Only emit fixed incident names and network labels. Never log query results.
async function inspect(env, scheduledTime, observed, report) {
  const db = env.DB;
  const enabled = configurations(env);
  for (const network of ["BEP20","TRC20"]) {
    observed.add(network);
    const config = enabled.find(item => item.network === network);
    if (!config) {
      report("scan_unconfigured",network);
      continue;
    }
    const {token,address} = config;
    try {
      const fresh = await db.prepare(`SELECT 1 FROM scan_progress WHERE network=? AND token=? AND address=?
        AND covered_at BETWEEN unixepoch()-900 AND unixepoch()`).bind(network,token,address).first();
      if (!fresh) report("scan_stale",network);
    } catch {
      report("monitor_unavailable",network);
    }
  }
  // Limit full ledger reads to the first scheduled minute of each hour.
  if (new Date(scheduledTime).getUTCMinutes() !== 0) return;
  const checks = {
    settlement_mismatch: `SELECT 1 FROM settlements s JOIN orders o ON o.id=s.order_id
      WHERE o.payable_amount IS NOT (s.credit+s.revenue) OR o.state!='paid'
        OR s.beneficiary IS NOT (CASE WHEN s.reason='refund' THEN o.buyer ELSE o.seller END)
        OR (s.reason='refund' AND s.revenue<>0) LIMIT 1`,
    negative_balance: "SELECT 1 FROM funds WHERE available<0 OR reserved<0 LIMIT 1",
    payout_audit_missing: `SELECT 1 FROM withdrawals w WHERE w.status='paid'
      AND NOT EXISTS(SELECT 1 FROM withdrawal_events e WHERE e.withdrawal=w.id
        AND e.status='paid' AND e.tx=w.tx) LIMIT 1`,
    payout_audit_orphan: `SELECT 1 FROM withdrawal_events e WHERE e.status='paid'
      AND NOT EXISTS(SELECT 1 FROM withdrawals w WHERE w.id=e.withdrawal
        AND w.status='paid' AND w.tx=e.tx) LIMIT 1`,
    payout_role_overlap: `SELECT 1 FROM payout_cases WHERE reviewer=handler
      OR approver=handler OR reviewer=approver LIMIT 1`,
    deposit_role_overlap: `SELECT 1 FROM deposit_actions WHERE applicant=approver
      OR handler=approver OR handler=applicant LIMIT 1`,
    duplicate_payout: `SELECT 1 FROM withdrawal_events WHERE status='paid'
      GROUP BY withdrawal HAVING count(*)>1 LIMIT 1`
  };
  for (const [name,sql] of Object.entries(checks)) {
    observed.add(name);
    try {
      if (await db.prepare(sql).first()) report(name);
    } catch {
      report("monitor_unavailable",name);
    }
  }
}

// Save only fixed labels. Late completions must not overwrite newer observations.
// Ledger checks are absent from non-hourly runs, not implicitly healthy.
export async function monitor(env, scheduledTime, report = console.error) {
  const observed = new Set();
  const faults = new Map();
  await inspect(env, scheduledTime, observed, (code, scope) => {
    faults.set(scope ?? code, code);
    if (scope) report(code,scope);
    else report(code);
  });
  try {
    const statements = Array.from(observed, name => {
      const issue = faults.get(name);
      const unavailable = issue === "monitor_unavailable";
      return env.DB.prepare(`INSERT INTO monitor_state(name,scheduled,observed,incident,unavailable)
        VALUES(?,?,unixepoch(),?,?)
        ON CONFLICT(name) DO UPDATE SET scheduled=excluded.scheduled, observed=excluded.observed,
          unavailable=excluded.unavailable,
          incident=CASE WHEN excluded.unavailable THEN monitor_state.incident ELSE excluded.incident END
        WHERE excluded.scheduled>monitor_state.scheduled`)
        .bind(name,Math.floor(scheduledTime/1000),unavailable ? null : issue ?? null,Number(unavailable));
    });
    await env.DB.batch(statements);
  } catch {
    report("monitor_storage_unavailable");
  }
}

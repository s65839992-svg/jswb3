// Evaluate inside the write, including after a slow receipt check. Only new
// spending authority needs this gate. Never discard evidence of an earlier send.
export function payoutPolicy(alias) {
  if (!["withdrawals","w"].includes(alias)) throw new TypeError("withdrawal alias");
  return `EXISTS (
    SELECT 1 FROM launch_current policy
    WHERE policy.stage='sandbox' OR (
      policy.stage='S2'
      AND ${alias}.applicant IN (SELECT id FROM launch_members)
      AND (${alias}.network='BEP20' OR (${alias}.network='TRC20' AND policy.trc=1))
      AND NOT EXISTS (SELECT 1 FROM launch_stops WHERE operation='payout')
    )
  )`;
}

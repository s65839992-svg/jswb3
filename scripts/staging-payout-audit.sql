-- Read-only staging audit. Each claim uses the preceding approval for that attempt.
-- UTC cutoff: completion of deploy job 51611562924, introducing separate claimants.
WITH claims AS (
  SELECT c.occurred, c.actor claimant,
    (SELECT a.actor FROM withdrawal_events a
     WHERE a.withdrawal=c.withdrawal AND a.id<c.id AND a.status='approved'
     ORDER BY a.id DESC LIMIT 1) reviewer
  FROM withdrawal_events c WHERE c.status='processing'
), current_claims AS (
  SELECT * FROM claims WHERE occurred>=unixepoch('2026-12-24 15:10:06')
)
SELECT
  (SELECT count(*) FROM claims WHERE occurred<unixepoch('2026-12-24 15:10:06')
    AND reviewer=claimant) legacy_self_claims,
  (SELECT count(*) FROM current_claims) current_claims,
  (SELECT count(*) FROM current_claims WHERE reviewer IS NULL OR claimant IS NULL
    OR reviewer=claimant) separation_errors,
  (SELECT count(*) FROM withdrawals w WHERE w.status='paid' AND NOT EXISTS(
    SELECT 1 FROM withdrawal_events e WHERE e.withdrawal=w.id AND e.status='paid'
    AND e.tx=w.tx)) missing_paid_audit,
  (SELECT count(*) FROM (SELECT withdrawal FROM withdrawal_events WHERE status='paid'
    GROUP BY withdrawal HAVING count(*)>1)) duplicate_paid,
  (SELECT count(*) FROM withdrawal_events e WHERE e.status='paid' AND NOT EXISTS(
    SELECT 1 FROM withdrawals w WHERE w.id=e.withdrawal AND w.status='paid'
      AND w.tx=e.tx)) orphan_paid,
  (SELECT count(*) FROM payout_cases WHERE reviewer=handler OR approver=handler
    OR reviewer=approver) recovery_overlap,
  (SELECT count(*) FROM deposit_actions WHERE applicant=approver OR handler=approver
    OR handler=applicant) deposit_overlap;

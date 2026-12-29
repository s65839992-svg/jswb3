-- Read-only. Only for the 100-account drill after two warm-up applicants.
-- The expectations are independent of the Worker balance view.
WITH RECURSIVE expected(uid) AS (
  VALUES(1) UNION ALL SELECT uid+1 FROM expected WHERE uid<100
), expected_orders(oid) AS (
  VALUES(1) UNION ALL SELECT oid+1 FROM expected_orders WHERE oid<500
), per_user AS (
  SELECT uid,CASE WHEN uid<=2 THEN 3000000 ELSE 0 END held,
    (SELECT count(*) FROM settlements WHERE beneficiary=uid AND credit=4500000 AND revenue=500000) credits
  FROM expected
)
SELECT
  (SELECT count(*) FROM settlements) settlements,
  (SELECT count(*) FROM expected_orders e
    LEFT JOIN settlements s ON s.order_id=e.oid
    LEFT JOIN orders o ON o.id=e.oid
    WHERE o.invitation_id IS NOT e.oid OR o.state IS NOT 'paid'
      OR o.payable_amount IS NOT 5000000 OR s.reason IS NOT 'confirmed'
      OR s.beneficiary IS NOT ((e.oid+1)%100+1)
      OR s.credit IS NOT 4500000 OR s.revenue IS NOT 500000) settlement_errors,
  (SELECT sum(revenue) FROM settlements) platform_micros,
  (SELECT sum(credit) FROM settlements) beneficiary_micros,
  (SELECT count(*) FROM withdrawals) requests,
  (SELECT count(*) FROM withdrawal_events) audits,
  (SELECT count(*) FROM order_mail WHERE event='withdraw_requested') notices,
  (SELECT count(*) FROM order_mail WHERE event='withdraw_requested'
    AND (attempted_at IS NOT NULL OR sent_at IS NOT NULL)) delivery_attempts,
  (SELECT count(*) FROM funds) accounts,
  (SELECT count(*) FROM per_user p LEFT JOIN funds f ON f.id=p.uid
    WHERE p.credits<>5 OR f.available IS NOT 22500000-p.held OR f.reserved IS NOT p.held
      OR (SELECT count(*) FROM withdrawals WHERE applicant=p.uid)<>p.held/3000000) balance_errors,
  (SELECT count(*) FROM withdrawals w WHERE w.amount<>3000000 OR w.status<>'pending'
    OR w.submission<>printf('%022d',w.applicant)
    OR (SELECT count(*) FROM withdrawal_events WHERE withdrawal=w.id AND status='pending')<>1
    OR (SELECT count(*) FROM order_mail WHERE event='withdraw_requested'
      AND source_id=w.id AND recipient_id=w.applicant)<>1) trace_errors;

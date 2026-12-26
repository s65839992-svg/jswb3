-- Read-only D1 snapshot for staging 0020+. No identities, hashes or addresses.
-- Counts of missing precision and open exceptions are evidence gaps, not credits.
WITH credits AS (
 SELECT e.*,o.payable_amount,o.network expected_network,o.address expected_address,o.token expected_token,o.state
 FROM chain_events e LEFT JOIN orders o ON o.id=e.order_id WHERE e.status='credited'
), paid AS (
 SELECT * FROM withdrawals WHERE status='paid'
)
SELECT
 (SELECT count(*) FROM deposit_actions WHERE state='credited') deposit_credits,
 (SELECT count(*) FROM deposit_actions WHERE state='refunded') refunds,
 (SELECT count(*) FROM deposit_actions WHERE state='checking') refunds_checking,
 (SELECT count(*) FROM deposit_actions d WHERE state NOT IN ('pending','rejected') AND NOT EXISTS
   (SELECT 1 FROM disposable_deposits e WHERE e.network=d.network AND e.tx=d.tx AND e.event_index=d.event_index AND e.final_micros=d.micros)) deposit_conflicts,
 (SELECT count(*) FROM chain_events) events,
 (SELECT count(*) FROM credits) credits,
 (SELECT count(*) FROM credits WHERE decimals IS NULL OR final_micros IS NULL) legacy_credits,
 (SELECT count(*) FROM credits WHERE state IS NOT 'paid' OR payable_amount IS NULL
    OR network IS NOT expected_network OR token IS NOT expected_token OR address IS NOT expected_address
    OR (final_micros IS NOT NULL AND final_micros<>payable_amount)
    OR (decimals IS NOT NULL AND (decimals NOT BETWEEN 6 AND 36 OR
      amount<>CAST(payable_amount AS TEXT)||substr('000000000000000000000000000000',1,decimals-6)))) credit_errors,
 (SELECT count(*) FROM orders o WHERE state='paid' AND
    (SELECT count(*) FROM credits e WHERE e.order_id=o.id)<>1) credit_count_errors,
 (SELECT count(*) FROM settlements) settlements,
 (SELECT count(*) FROM settlements s LEFT JOIN orders o ON o.id=s.order_id
    WHERE o.state IS NOT 'paid' OR s.credit+s.revenue IS NOT o.payable_amount
       OR s.beneficiary IS NOT CASE WHEN s.reason='refund' THEN o.buyer ELSE o.seller END
       OR (s.reason='refund' AND s.revenue<>0)) settlement_errors,
 (SELECT count(*) FROM payment_corrections WHERE approved IS NULL) awaiting_approval,
 (SELECT count(*) FROM payment_corrections c JOIN chain_events e USING(network,tx,event_index)
    JOIN orders o ON o.id=c.target WHERE c.approved IS NOT NULL AND
      (o.paid_at IS NOT c.approved OR e.status<>'credited' OR e.order_id IS NOT c.target
       OR c.approver IS NULL OR e.final_micros IS NOT o.payable_amount)) correction_errors,
 (SELECT count(*) FROM correctable) eligible_pairs,
 (SELECT count(*) FROM chain_events e JOIN payout_links l USING(network,tx)
    WHERE e.order_id IS NOT NULL OR e.status IN ('credited','pending')) payout_overlap,
 (SELECT count(*) FROM paid) paid_withdrawals,
 (SELECT count(*) FROM paid p WHERE p.tx IS NULL OR p.confirmed_block IS NULL OR
    (SELECT count(*) FROM withdrawal_events h WHERE h.withdrawal=p.id AND h.status='paid')<>1 OR
    (p.note='reviewed' AND (SELECT count(DISTINCT actor) FROM payout_reviews r WHERE r.withdrawal=p.id
      AND r.actor<>p.handler AND r.tx=p.tx AND r.sender=p.actual_sender AND r.block=p.confirmed_block)<>2)) payout_errors,
 (SELECT count(*) FROM funds WHERE available<0 OR reserved<0) negative_balances,
 (SELECT count(DISTINCT network) FROM scan_progress WHERE unixepoch()-covered_at BETWEEN 0 AND 900) recent_networks;

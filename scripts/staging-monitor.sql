-- Read-only. Run independently of the worker. Times are UTC seconds.
WITH expected(name,max_age) AS (VALUES
 ('BEP20',900),('TRC20',900),('settlement_mismatch',4500),('negative_balance',4500),
 ('payout_audit_missing',4500),('payout_audit_orphan',4500),('payout_role_overlap',4500),
 ('deposit_role_overlap',4500),('duplicate_payout',4500)
)
SELECT name, CASE
 WHEN s.scheduled IS NULL THEN 'unobserved'
 WHEN s.scheduled>unixepoch() OR unixepoch()-s.scheduled>max_age THEN 'heartbeat_stale'
 WHEN s.unavailable THEN 'unavailable'
 WHEN s.incident IS NOT NULL THEN 'open'
 ELSE 'ok' END AS health, s.incident, s.scheduled, s.observed
FROM expected LEFT JOIN monitor_state s USING(name) ORDER BY name;

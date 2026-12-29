-- Only in a fenced staging restore, before any ingress, timers or signing.
-- Revoke sessions and advance the revision so even unexpired requests go stale.
-- Bind the authenticated recovery owner ID to the insert parameter and run one D1 batch. Require exactly one new revision.
DELETE FROM sessions;
INSERT INTO launch_history(revision,actor,reason,stage,members,trc,stopped)
SELECT revision+1,(SELECT id FROM admins WHERE id=?1 AND enabled=1 AND role_id=1),
 'Isolated recovery hold','S0','[]',0,
 '["register","publish","match","quote","order","BEP20","TRC20","withdraw","payout","credit","settle"]'
FROM launch_current;

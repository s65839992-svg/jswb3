-- Offline review candidate only. Install the guard BEFORE retiring the S0 lock.
-- The existing launch_decide trigger still verifies identities, roles and expiry.
CREATE TRIGGER production_review_guard BEFORE INSERT ON launch_history
BEGIN
  SELECT RAISE(ABORT,'production_review_required')
  WHERE NOT EXISTS (
    SELECT 1 FROM launch_current p
    JOIN app_metadata m ON m.key='environment' AND m.value='production'
    WHERE NEW.revision=p.revision+1 AND NEW.stage IN ('S0','S1')
      AND NEW.trc=0 AND NEW.members='[]'
      AND (
        (NEW.stage=p.stage AND EXISTS(SELECT 1 FROM admins WHERE id=NEW.actor AND role_id=1 AND enabled=1)
          AND NOT EXISTS(SELECT value FROM json_each(p.stopped) EXCEPT SELECT value FROM json_each(NEW.stopped)))
        OR EXISTS (
          SELECT 1 FROM launch_requests r
          JOIN launch_decisions d ON d.request_id=r.id AND d.verdict='approve'
          WHERE r.base=p.revision AND d.reviewer=NEW.actor AND r.applicant<>d.reviewer
            AND r.stage=NEW.stage AND r.members=NEW.members AND r.trc=NEW.trc AND r.stopped=NEW.stopped
            AND r.reason=NEW.reason AND r.requested BETWEEN unixepoch()-1799 AND unixepoch()
            AND (r.action='configure' OR NEW.stage=p.stage)
            AND (NEW.stage='S0' OR p.stage='S1' OR
              (unixepoch() >= unixepoch('2026-12-30T00:00:00+08:00') AND unixepoch() < unixepoch('2026-12-31T00:00:00+08:00')))
        )
      )
  );
END;
DROP TRIGGER production_s0_lock;

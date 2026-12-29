-- Independent, read-only feed for databases with 0028. No UID, reason or note leaves D1.
SELECT 'launch_hold' name,CASE
 WHEN NOT EXISTS(SELECT 1 FROM launch_current) THEN 'unavailable'
 WHEN EXISTS(SELECT 1 FROM launch_stops) THEN 'open'
 ELSE 'ok' END health,unixepoch() scheduled
UNION ALL
SELECT 'launch_review',CASE WHEN EXISTS(
 SELECT 1 FROM launch_waiting WHERE requested<=unixepoch()-1200
) THEN 'open' ELSE 'ok' END,unixepoch()
UNION ALL
SELECT 'launch_integrity',CASE WHEN EXISTS(
 SELECT 1 FROM launch_history h JOIN launch_history prev ON prev.revision=h.revision-1
 WHERE h.revision>(SELECT coalesce(min(base),0) FROM launch_review_start)
 AND (h.stage<>prev.stage OR h.members<>prev.members OR h.trc<>prev.trc OR EXISTS(
   SELECT value FROM json_each(prev.stopped) EXCEPT SELECT value FROM json_each(h.stopped)))
 AND NOT (h.stage='S0' AND h.stopped='["register","publish","match","quote","order","BEP20","TRC20","withdraw","payout","credit","settle"]' AND h.trc=0 AND h.members='[]')
 AND NOT EXISTS(SELECT 1 FROM launch_requests r JOIN launch_decisions d ON d.request_id=r.id
   WHERE r.base=prev.revision AND d.verdict='approve' AND d.reviewer=h.actor
   AND d.reviewer<>r.applicant AND r.stage=h.stage AND r.members=h.members
   AND r.trc=h.trc AND r.stopped=h.stopped AND r.reason=h.reason)
) THEN 'open' ELSE 'ok' END,unixepoch();

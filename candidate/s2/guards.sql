-- Isolated overlay only. Never applied by the staging or production migrator.
CREATE TABLE s2_install(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE TABLE s2_closes(
 id INTEGER PRIMARY KEY, day TEXT NOT NULL, version INTEGER NOT NULL,
 actor INTEGER NOT NULL REFERENCES admins(id), created INTEGER NOT NULL DEFAULT(unixepoch()),
 summary TEXT NOT NULL CHECK(json_valid(summary) AND json_extract(summary,'$.day')=day),
 note TEXT NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 200),
 UNIQUE(day,version)
);
CREATE TABLE s2_reviews(
 close_id INTEGER PRIMARY KEY REFERENCES s2_closes(id), reviewer INTEGER NOT NULL REFERENCES admins(id),
 verdict TEXT NOT NULL CHECK(verdict IN ('approve','reject')),
 note TEXT NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 200), created INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE VIEW s2_cases AS
 SELECT c.*,r.reviewer,r.verdict,r.note AS review_note,
 CASE WHEN r.verdict='approve' THEN 'closed' WHEN r.verdict='reject' THEN 'returned'
 WHEN json_array_length(c.summary,'$.issues')>0 THEN 'blocked' ELSE 'pending' END AS state
 FROM s2_closes c LEFT JOIN s2_reviews r ON r.close_id=c.id
 WHERE NOT EXISTS(SELECT 1 FROM s2_closes n WHERE n.day=c.day AND n.version>c.version);
CREATE TRIGGER s2_close_guard BEFORE INSERT ON s2_closes BEGIN
 SELECT RAISE(ABORT,'invalid_revision') WHERE
  NOT EXISTS(SELECT 1 FROM admins WHERE id=NEW.actor AND enabled=1 AND role_id=1)
  OR NEW.version<>1+coalesce((SELECT max(version) FROM s2_closes WHERE day=NEW.day),0)
  OR EXISTS(SELECT 1 FROM s2_cases WHERE day=NEW.day AND (state='pending' OR (state='closed' AND json_array_length(NEW.summary,'$.issues')=0)))
  OR EXISTS(SELECT 1 FROM s2_cases WHERE day=NEW.day AND (
     json_extract(summary,'$.height') IS NOT json_extract(NEW.summary,'$.height')
     OR json_extract(summary,'$.assetKey') IS NOT json_extract(NEW.summary,'$.assetKey')))
  OR json_type(NEW.summary,'$.issues') IS NOT 'array'
  OR json_extract(NEW.summary,'$.day') IS NOT NEW.day;
END;
CREATE TRIGGER s2_review_guard BEFORE INSERT ON s2_reviews BEGIN
 SELECT RAISE(ABORT,'review_denied') WHERE NOT EXISTS(
  SELECT 1 FROM s2_cases c JOIN admins a ON a.id=NEW.reviewer
  JOIN admin_roles r ON r.id=a.role_id
  WHERE c.id=NEW.close_id AND c.state='pending' AND c.actor<>a.id AND a.enabled=1 AND a.role_id<>1
  AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='finance.read')
  AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='launch.review'));
END;
CREATE TRIGGER s2_close_lock BEFORE UPDATE ON s2_closes BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_close_keep BEFORE DELETE ON s2_closes BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_review_lock BEFORE UPDATE ON s2_reviews BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_review_keep BEFORE DELETE ON s2_reviews BEGIN SELECT RAISE(ABORT,'locked'); END;

CREATE VIEW s2_inflight AS
 SELECT 'withdrawal' AS kind,id,status AS state,started FROM withdrawals
 WHERE status IN ('processing','checking','broadcast')
 UNION ALL SELECT 'refund',id,state,started FROM deposit_actions
 WHERE kind='refund' AND state IN ('processing','checking','broadcast');
CREATE VIEW s2_legacy AS
 SELECT id,state,CASE WHEN state='paid' THEN 'fulfillment'
  WHEN state IN ('pay','pending') THEN 'trace' ELSE 'hold' END AS handling
 FROM orders WHERE state NOT IN ('closed','cancelled') AND NOT EXISTS(SELECT 1 FROM settlements WHERE order_id=orders.id)
 AND (buyer NOT IN (SELECT id FROM launch_members) OR seller NOT IN (SELECT id FROM launch_members));
CREATE VIEW s2_hold AS SELECT 1 AS blocked WHERE
 NOT EXISTS(SELECT 1 FROM s2_cases WHERE state='closed' AND day=date('now','-1 day'))
 OR EXISTS(SELECT 1 FROM s2_cases WHERE state<>'closed');
-- The only positive path is a fixture, never a production DB.
CREATE TRIGGER s2_phase_guard BEFORE INSERT ON launch_history BEGIN
 SELECT RAISE(ABORT,'candidate_denied') WHERE NOT EXISTS(
  SELECT 1 FROM launch_current p JOIN app_metadata m ON m.key='environment' AND m.value='s2-isolated'
  WHERE NEW.revision=p.revision+1 AND NEW.trc=0 AND NEW.stage IN ('S1','S2')
  AND ((NEW.stage='S1' AND NEW.members='[]') OR
    (NEW.stage='S2' AND json_array_length(NEW.members) BETWEEN 20 AND 50
    AND (SELECT count(DISTINCT value) FROM json_each(NEW.members) WHERE type='integer')=json_array_length(NEW.members)))
  AND (
   (NEW.actor IN (SELECT id FROM admins WHERE role_id=1 AND enabled=1)
    AND NEW.stage=p.stage AND NEW.members=p.members
    AND NOT EXISTS(SELECT value FROM json_each(p.stopped) EXCEPT SELECT value FROM json_each(NEW.stopped))
    AND json_array_length(NEW.stopped)>json_array_length(p.stopped))
   OR EXISTS(SELECT 1 FROM launch_requests q JOIN launch_decisions d ON q.id=d.request_id
    WHERE q.base=p.revision AND d.verdict='approve' AND d.reviewer=NEW.actor AND q.applicant<>NEW.actor
    AND q.stage=NEW.stage AND q.members=NEW.members AND q.trc=NEW.trc AND q.stopped=NEW.stopped
    AND q.reason=NEW.reason AND q.requested BETWEEN unixepoch()-1799 AND unixepoch()
    AND ((q.action='configure' AND NEW.stopped=p.stopped)
      OR (q.action='resume' AND NEW.stage=p.stage AND NEW.members=p.members
       AND NOT EXISTS(SELECT 1 FROM s2_hold) AND NOT EXISTS(SELECT 1 FROM s2_inflight)))
    AND (NEW.stage='S1' OR NOT EXISTS(SELECT 1 FROM s2_hold)
      OR (q.action='configure' AND p.stage='S2' AND NOT EXISTS(
        SELECT value FROM json_each(NEW.members) EXCEPT SELECT value FROM json_each(p.members)))))
  ));
END;
CREATE TRIGGER s2_spend BEFORE UPDATE OF status ON withdrawals
WHEN NEW.status IN ('approved','processing') AND NEW.status<>OLD.status BEGIN
 SELECT RAISE(ABORT,'payout_hold') WHERE NOT EXISTS(SELECT 1 FROM launch_current
   WHERE stage='S2' AND NEW.network='BEP20' AND NEW.applicant IN (SELECT id FROM launch_members))
   OR EXISTS(SELECT 1 FROM s2_hold) OR EXISTS(SELECT 1 FROM launch_stops WHERE operation='payout');
END;
CREATE TRIGGER s2_refund BEFORE UPDATE OF state ON deposit_actions
WHEN NEW.state='processing' AND NEW.state<>OLD.state BEGIN
 SELECT RAISE(ABORT,'payout_hold') WHERE NEW.network<>'BEP20'
   OR NOT EXISTS(SELECT 1 FROM launch_current WHERE stage='S2')
   OR EXISTS(SELECT 1 FROM s2_hold) OR EXISTS(SELECT 1 FROM launch_stops WHERE operation='payout');
END;

-- A discrepancy stops new obligations, not settlement of an existing payment.
CREATE TRIGGER s2_order_hold BEFORE INSERT ON orders
WHEN EXISTS(SELECT 1 FROM s2_hold) BEGIN
 SELECT RAISE(ABORT,'reconciliation_hold');
END;
CREATE TRIGGER s2_withdraw_hold BEFORE INSERT ON withdrawals
WHEN EXISTS(SELECT 1 FROM s2_hold) OR NEW.status<>'pending' BEGIN
 SELECT RAISE(ABORT,'reconciliation_hold');
END;
CREATE TRIGGER s2_wallet_guard BEFORE UPDATE OF status ON withdrawals
WHEN NEW.status='processing' AND OLD.status<>'processing' BEGIN
 SELECT RAISE(ABORT,'wallet_separation') WHERE NEW.suggested IS NULL OR NEW.suggested=NEW.sender
 OR NOT EXISTS(SELECT 1 FROM payout_wallets WHERE network=NEW.network AND token=NEW.token
   AND address=NEW.suggested AND revoked IS NULL);
END;
CREATE TRIGGER s2_paid_wallet BEFORE UPDATE OF status ON withdrawals
WHEN NEW.status='paid' AND OLD.status<>'paid' AND NEW.actual_sender=NEW.sender BEGIN
 SELECT RAISE(ABORT,'wallet_separation');
END;
CREATE TRIGGER s2_refund_wallet BEFORE UPDATE OF state ON deposit_actions
WHEN NEW.state='refunded' AND OLD.state<>'refunded' BEGIN
 SELECT RAISE(ABORT,'wallet_separation') WHERE NEW.actual_sender=NEW.destination OR
 NOT EXISTS(SELECT 1 FROM payout_wallets WHERE network=NEW.network AND token=NEW.token
   AND address=NEW.actual_sender AND revoked IS NULL);
END;

CREATE TRIGGER s2_deposit_guard BEFORE INSERT ON deposit_actions
WHEN NEW.kind='credit' OR NEW.state<>'pending' BEGIN
 SELECT RAISE(ABORT,'refund_review_only');
END;
CREATE TRIGGER s2_payment_hold BEFORE UPDATE OF network,starts_at,original_amount,payable_amount ON orders
WHEN EXISTS(SELECT 1 FROM s2_hold) BEGIN
 SELECT RAISE(ABORT,'reconciliation_hold');
END;

-- Synthetic custody attestations only. No private material or broadcast capability.
CREATE TABLE s2_rosters(
 id INTEGER PRIMARY KEY, base INTEGER NOT NULL, maker INTEGER NOT NULL REFERENCES admins(id),
 members TEXT NOT NULL CHECK(json_type(members)='array' AND json_array_length(members)=3),
 reason TEXT NOT NULL, created INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE TABLE s2_roster_log(
 epoch INTEGER PRIMARY KEY, roster INTEGER NOT NULL REFERENCES s2_rosters(id),
 actor INTEGER NOT NULL REFERENCES admins(id), change TEXT NOT NULL CHECK(change IN ('activate','revoke')),
 revoked INTEGER REFERENCES admins(id), reason TEXT NOT NULL, created INTEGER NOT NULL DEFAULT(unixepoch()),
 CHECK((change='revoke')=(revoked IS NOT NULL))
);
CREATE VIEW s2_epoch AS SELECT coalesce(max(epoch),0) AS current_epoch FROM s2_roster_log;
CREATE VIEW s2_keepers AS
 SELECT l.epoch,a.id,json_extract(j.value,'$.device') device
 FROM s2_roster_log l JOIN s2_rosters r ON r.id=l.roster JOIN json_each(r.members) j
 JOIN admins a ON a.id=json_extract(j.value,'$.id') JOIN admin_roles g ON g.id=a.role_id
 WHERE NOT EXISTS(SELECT 1 FROM s2_invalid_epochs WHERE epoch=l.epoch) AND l.epoch=(SELECT current_epoch FROM s2_epoch) AND l.change='activate' AND a.enabled=1 AND a.role_id<>1
 AND EXISTS(SELECT 1 FROM json_each(g.permissions) WHERE value='s2.custody')
 AND EXISTS(SELECT 1 FROM json_each(g.permissions) WHERE value='finance.read')
 AND NOT EXISTS(SELECT 1 FROM json_each(g.permissions) WHERE value IN ('launch.review','withdrawals.manage','withdrawals.review'));
CREATE TRIGGER s2_epoch_guard BEFORE INSERT ON s2_roster_log BEGIN
 SELECT RAISE(ABORT,'custody_conflict') WHERE NEW.epoch<>(SELECT current_epoch+1 FROM s2_epoch)
 OR NOT EXISTS(SELECT 1 FROM admins a JOIN admin_roles g ON g.id=a.role_id JOIN s2_rosters r ON r.id=NEW.roster
   WHERE a.id=NEW.actor AND a.enabled=1 AND (
    (NEW.change='activate' AND r.base=NEW.epoch-1 AND r.maker<>NEW.actor AND a.role_id<>1
     AND EXISTS(SELECT 1 FROM admins WHERE id=r.maker AND enabled=1 AND role_id=1)
     AND r.created BETWEEN unixepoch()-1799 AND unixepoch()
     AND EXISTS(SELECT 1 FROM json_each(g.permissions) WHERE value='launch.review'))
    OR (NEW.change='revoke' AND a.role_id=1 AND EXISTS(
     SELECT 1 FROM s2_roster_log l JOIN json_each(r.members) j
     WHERE l.epoch=NEW.epoch-1 AND l.change='activate' AND l.roster=r.id AND json_extract(j.value,'$.id')=NEW.revoked))));
END;
CREATE TRIGGER s2_keeper_guard AFTER INSERT ON s2_roster_log WHEN NEW.change='activate' BEGIN
 SELECT RAISE(ABORT,'custody_conflict') WHERE
 (SELECT count(DISTINCT id) FROM s2_keepers)<>3 OR (SELECT count(DISTINCT device) FROM s2_keepers)<>3
 OR EXISTS(SELECT 1 FROM s2_keepers k JOIN s2_roster_log l ON k.id=l.revoked);
END;
-- Invalidate earlier attestations even when an edit is subsequently undone.
CREATE TABLE s2_task_edits(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, task INTEGER NOT NULL);
CREATE INDEX s2_edit_idx ON s2_task_edits(kind,task,id);
CREATE TRIGGER s2_edited_withdrawal AFTER UPDATE OF status,amount,fee,delivered,attempt,recipient,token,operator ON withdrawals
WHEN OLD.status='approved' BEGIN
 INSERT INTO s2_task_edits(kind,task) VALUES('withdrawal',OLD.id);
END;
CREATE TRIGGER s2_edited_refund AFTER UPDATE OF state,micros,source,token,approver ON deposit_actions
WHEN OLD.state='approved' BEGIN
 INSERT INTO s2_task_edits(kind,task) VALUES('refund',OLD.id);
END;
CREATE TRIGGER s2_edits_lock BEFORE UPDATE ON s2_task_edits BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_edits_keep BEFORE DELETE ON s2_task_edits BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE VIEW s2_tasks AS
 SELECT 'withdrawal' kind,id,attempt,amount-fee-delivered micros,recipient target,token,operator approver,
   coalesce((SELECT max(id) FROM s2_task_edits WHERE kind='withdrawal' AND task=withdrawals.id),0) generation
 FROM withdrawals WHERE status='approved' AND network='BEP20' AND applicant IN (SELECT id FROM launch_members)
 UNION ALL SELECT 'refund',id,1,micros,source,token,approver,
   coalesce((SELECT max(id) FROM s2_task_edits WHERE kind='refund' AND task=deposit_actions.id),0)
 FROM deposit_actions
 WHERE state='approved' AND kind='refund' AND network='BEP20';
CREATE TABLE s2_votes(
 id INTEGER PRIMARY KEY, epoch INTEGER NOT NULL, revision INTEGER NOT NULL,
 kind TEXT NOT NULL, task INTEGER NOT NULL, attempt INTEGER NOT NULL, generation INTEGER NOT NULL,
 micros INTEGER NOT NULL CHECK(micros>0), target TEXT NOT NULL, token TEXT NOT NULL,
 actor INTEGER NOT NULL REFERENCES admins(id), reason TEXT NOT NULL, created INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE VIEW s2_valid_votes AS
 SELECT v.* FROM s2_votes v JOIN s2_keepers k ON v.actor=k.id AND v.epoch=k.epoch
 JOIN s2_tasks t ON v.kind=t.kind AND v.task=t.id AND v.attempt=t.attempt AND v.micros=t.micros
 AND v.generation=t.generation AND v.target=t.target AND v.token=t.token AND t.approver<>v.actor
 JOIN launch_current p ON p.revision=v.revision AND p.stage='S2'
 WHERE v.created BETWEEN unixepoch()-1799 AND unixepoch() AND (SELECT count(*) FROM s2_keepers)=3
 AND NOT EXISTS(SELECT 1 FROM launch_stops WHERE operation='payout') AND NOT EXISTS(SELECT 1 FROM s2_hold);
CREATE TRIGGER s2_vote_guard AFTER INSERT ON s2_votes BEGIN
 SELECT RAISE(ABORT,'custody_conflict') WHERE NOT EXISTS(SELECT 1 FROM s2_valid_votes WHERE id=NEW.id)
 OR (SELECT count(*) FROM s2_valid_votes WHERE kind=NEW.kind AND task=NEW.task AND actor=NEW.actor)>1;
END;
CREATE TRIGGER s2_withdraw_quorum BEFORE UPDATE OF status ON withdrawals
WHEN NEW.status='processing' AND OLD.status<>'processing' BEGIN
 SELECT RAISE(ABORT,'custody_conflict') WHERE OLD.status<>'approved' OR
 (SELECT count(DISTINCT actor) FROM s2_valid_votes WHERE kind='withdrawal' AND task=OLD.id
  AND attempt=NEW.attempt AND target=NEW.recipient AND token=NEW.token AND micros=NEW.amount-NEW.fee-NEW.delivered
  AND actor<>NEW.handler)<2;
END;
CREATE TRIGGER s2_refund_quorum BEFORE UPDATE OF state ON deposit_actions
WHEN NEW.state='processing' AND OLD.state<>'processing' BEGIN
 SELECT RAISE(ABORT,'custody_conflict') WHERE OLD.state<>'approved' OR
 (SELECT count(DISTINCT actor) FROM s2_valid_votes WHERE kind='refund' AND task=OLD.id
  AND target=NEW.source AND token=NEW.token AND micros=NEW.micros AND actor<>NEW.handler)<2;
END;

-- Compare independently supplied synthetic BEP20 logs against the scanned range.
CREATE TABLE s2_scan_checks(
 id INTEGER PRIMARY KEY, actor INTEGER NOT NULL REFERENCES admins(id), created INTEGER NOT NULL DEFAULT(unixepoch()),
 token TEXT NOT NULL, destination TEXT NOT NULL, low INTEGER NOT NULL, high INTEGER NOT NULL,
 expected TEXT NOT NULL CHECK(json_type(expected)='array'), reason TEXT NOT NULL,
 CHECK(low>0 AND high>=low AND high-low<2000)
);
CREATE TRIGGER s2_scan_lock BEFORE UPDATE ON s2_scan_checks BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_scan_keep BEFORE DELETE ON s2_scan_checks BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE VIEW s2_missing AS
 SELECT c.id AS report, j.key AS position FROM s2_scan_checks c JOIN json_each(c.expected) j
 WHERE NOT EXISTS(SELECT 1 FROM chain_events e WHERE e.network='BEP20' AND e.token=c.token
 AND e.address=c.destination AND e.tx=json_extract(j.value,'$.tx')
 AND e.event_index=json_extract(j.value,'$.index') AND e.block_height=json_extract(j.value,'$.height')
 AND e.amount=json_extract(j.value,'$.raw'));
CREATE VIEW s2_chain_signals AS
 SELECT 'scan_stale' code WHERE NOT EXISTS(SELECT 1 FROM scan_progress WHERE network='BEP20')
 OR EXISTS(SELECT 1 FROM scan_progress WHERE network='BEP20' AND covered_at NOT BETWEEN unixepoch()-900 AND unixepoch())
 UNION ALL SELECT 'scan_gap' WHERE EXISTS(SELECT 1 FROM s2_missing) OR EXISTS(SELECT 1 FROM chain_events e JOIN scan_progress p
 USING(network,token,address) WHERE e.network='BEP20' AND e.block_height<=p.height AND e.status='pending')
 UNION ALL SELECT 'payout_unknown' WHERE EXISTS(SELECT 1 FROM s2_inflight WHERE state='checking' OR started IS NULL OR started<=unixepoch()-1800)
 UNION ALL SELECT 'payout_duplicate' WHERE EXISTS(SELECT tx FROM withdrawal_events WHERE status='paid' GROUP BY tx HAVING count(*)>1)
;
CREATE VIEW s2_signals AS SELECT code FROM s2_chain_signals
 UNION ALL SELECT 'ledger_gap' WHERE EXISTS(SELECT 1 FROM s2_hold) OR EXISTS(SELECT 1 FROM funds WHERE available<0 OR reserved<0)
 OR EXISTS(SELECT 1 FROM settlements s JOIN orders o ON o.id=s.order_id WHERE s.credit+s.revenue IS NOT o.payable_amount)
 UNION ALL SELECT 'custody_unavailable' WHERE (SELECT count(*) FROM s2_keepers)<>3;
CREATE TABLE s2_alerts(
 id INTEGER PRIMARY KEY, code TEXT NOT NULL, active INTEGER NOT NULL CHECK(active IN (0,1)),
 actor INTEGER REFERENCES admins(id), created INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE VIEW s2_alert_state AS SELECT a.* FROM s2_alerts a WHERE id=(SELECT max(id) FROM s2_alerts b WHERE b.code=a.code);
CREATE INDEX s2_alert_code ON s2_alerts(code,id);
CREATE VIEW s2_alert_changes AS SELECT code,1 active FROM s2_signals
 WHERE code NOT IN (SELECT code FROM s2_alert_state WHERE active=1)
 UNION ALL SELECT code,0 FROM s2_alert_state WHERE active=1 AND code NOT IN (SELECT code FROM s2_signals);
CREATE TRIGGER s2_rosters_UPDATE BEFORE UPDATE ON s2_rosters BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_rosters_DELETE BEFORE DELETE ON s2_rosters BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_roster_log_UPDATE BEFORE UPDATE ON s2_roster_log BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_roster_log_DELETE BEFORE DELETE ON s2_roster_log BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_votes_UPDATE BEFORE UPDATE ON s2_votes BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_votes_DELETE BEFORE DELETE ON s2_votes BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_alerts_UPDATE BEFORE UPDATE ON s2_alerts BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_alerts_DELETE BEFORE DELETE ON s2_alerts BEGIN SELECT RAISE(ABORT,'locked'); END;

-- A disabled or reassigned keeper must not recover the old quorum on re-enable.
CREATE TABLE s2_invalid_epochs(epoch INTEGER PRIMARY KEY, created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE TRIGGER s2_disable_keeper BEFORE UPDATE OF role_id,enabled ON admins
WHEN NEW.role_id<>OLD.role_id OR NEW.enabled<>OLD.enabled BEGIN
 INSERT OR IGNORE INTO s2_invalid_epochs(epoch) SELECT epoch FROM s2_keepers WHERE id=OLD.id;
END;
CREATE TRIGGER s2_change_permissions BEFORE UPDATE OF permissions ON admin_roles
WHEN NEW.permissions<>OLD.permissions BEGIN
 INSERT OR IGNORE INTO s2_invalid_epochs(epoch)
 SELECT DISTINCT k.epoch FROM s2_keepers k JOIN admins a ON a.id=k.id WHERE a.role_id=OLD.id;
END;
CREATE TRIGGER s2_invalid_lock BEFORE UPDATE ON s2_invalid_epochs BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_invalid_keep BEFORE DELETE ON s2_invalid_epochs BEGIN SELECT RAISE(ABORT,'locked'); END;

-- Only the isolated runner drains this transactional outbox.
CREATE TABLE s2_outbox(
 alert INTEGER PRIMARY KEY REFERENCES s2_alerts(id),
 attempts INTEGER NOT NULL DEFAULT 0, due INTEGER NOT NULL, lease TEXT,
 accepted INTEGER, failed INTEGER, CHECK(accepted IS NULL OR failed IS NULL)
);
CREATE TRIGGER s2_enqueue AFTER INSERT ON s2_alerts BEGIN
 INSERT INTO s2_outbox(alert,due) VALUES(NEW.id,NEW.created);
END;
CREATE INDEX s2_queue_due ON s2_outbox(due) WHERE accepted IS NULL AND failed IS NULL;
CREATE TABLE s2_replays(
 id INTEGER PRIMARY KEY, alert INTEGER NOT NULL REFERENCES s2_outbox(alert),
 actor INTEGER NOT NULL REFERENCES admins(id), reason TEXT NOT NULL, created INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE TRIGGER s2_requeue AFTER INSERT ON s2_replays BEGIN
 SELECT RAISE(ABORT,'not_failed') WHERE NOT EXISTS(
   SELECT 1 FROM s2_outbox WHERE alert=NEW.alert AND failed IS NOT NULL AND accepted IS NULL);
 UPDATE s2_outbox SET attempts=0,due=unixepoch(),failed=NULL,lease=NULL WHERE alert=NEW.alert;
END;
CREATE TRIGGER s2_replay_lock BEFORE UPDATE ON s2_replays BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_replay_keep BEFORE DELETE ON s2_replays BEGIN SELECT RAISE(ABORT,'locked'); END;
-- Round 5
CREATE TABLE s2_upgrade(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_upgrade SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE TABLE s2_seals(
 batch TEXT NOT NULL,slot INTEGER NOT NULL,order_id INTEGER NOT NULL REFERENCES orders(id),
 buyer INTEGER NOT NULL,cycle INTEGER NOT NULL,bytes INTEGER NOT NULL CHECK(bytes BETWEEN 1 AND 5242880),
 hash TEXT NOT NULL CHECK(length(hash)=64),created INTEGER NOT NULL DEFAULT(unixepoch()),PRIMARY KEY(batch,slot)
);
CREATE TRIGGER s2_seal_guard BEFORE INSERT ON s2_seals BEGIN
 SELECT RAISE(ABORT,'candidate_denied') WHERE NOT EXISTS(
 SELECT 1 FROM fulfillment WHERE id=NEW.order_id AND buyer=NEW.buyer AND cycle=NEW.cycle AND state='paid')
 OR EXISTS(SELECT 1 FROM s2_seals WHERE batch=NEW.batch AND (order_id<>NEW.order_id OR cycle<>NEW.cycle))
 OR EXISTS(SELECT 1 FROM disputes WHERE upload_batch=NEW.batch)
 OR (SELECT count(*) FROM evidence WHERE batch=NEW.batch AND slot=NEW.slot AND order_id=NEW.order_id AND case_id IS NULL)<>(NEW.bytes+524287)/524288;
END;
CREATE TRIGGER s2_attachment BEFORE INSERT ON disputes WHEN NEW.upload_batch IS NOT NULL BEGIN
 SELECT RAISE(ABORT,'candidate_denied') WHERE NOT EXISTS(SELECT 1 FROM s2_seals WHERE batch=NEW.upload_batch)
 OR EXISTS(SELECT 1 FROM evidence e LEFT JOIN s2_seals s USING(batch,slot) WHERE e.batch=NEW.upload_batch
 AND (s.hash IS NULL OR s.order_id<>NEW.order_id OR s.cycle<>NEW.cycle OR e.order_id<>NEW.order_id
 OR e.case_id IS NOT NULL OR e.created<=unixepoch()-3600 OR s.created<=unixepoch()-3600 OR
 s.buyer<>(SELECT buyer FROM orders WHERE id=NEW.order_id)))
 OR EXISTS(SELECT 1 FROM s2_seals s WHERE batch=NEW.upload_batch AND
 (SELECT count(*) FROM evidence e WHERE e.batch=s.batch AND e.slot=s.slot)<>(s.bytes+524287)/524288);
END;
CREATE TRIGGER s2_no_append BEFORE INSERT ON evidence WHEN NEW.case_id IS NOT NULL OR
 EXISTS(SELECT 1 FROM s2_seals WHERE batch=NEW.batch AND slot=NEW.slot)
 OR EXISTS(SELECT 1 FROM disputes WHERE upload_batch=NEW.batch)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_preserve BEFORE UPDATE ON evidence WHEN OLD.case_id IS NOT NULL OR
 OLD.data<>NEW.data OR OLD.mime<>NEW.mime OR OLD.part<>NEW.part OR OLD.batch<>NEW.batch OR OLD.slot<>NEW.slot
 OR OLD.created<>NEW.created OR OLD.order_id<>NEW.order_id OR NOT EXISTS(
 SELECT 1 FROM disputes WHERE id=NEW.case_id AND upload_batch=OLD.batch AND order_id=OLD.order_id)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_keep BEFORE DELETE ON evidence WHEN OLD.case_id IS NOT NULL
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_seal_lock BEFORE UPDATE ON s2_seals BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_seal_keep BEFORE DELETE ON s2_seals WHEN EXISTS(SELECT 1 FROM evidence WHERE batch=OLD.batch AND slot=OLD.slot)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;

CREATE VIEW s2_risks AS
 SELECT 'close/'||day ref,state detail FROM s2_cases WHERE state<>'closed'
 UNION ALL SELECT kind||'/'||id,state FROM s2_inflight
 UNION ALL SELECT 'notification/'||alert,'failed' FROM s2_outbox WHERE failed IS NOT NULL AND accepted IS NULL
 UNION ALL SELECT 'signal/'||code,'active' FROM s2_signals;
CREATE TABLE s2_notes(id INTEGER PRIMARY KEY,ref TEXT NOT NULL,version INTEGER NOT NULL,
 actor INTEGER NOT NULL REFERENCES admins(id),note TEXT NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 200),
 status TEXT NOT NULL CHECK(status IN ('investigate','submit','approve','reject')),
 created INTEGER NOT NULL DEFAULT(unixepoch()),UNIQUE(ref,version));
CREATE VIEW s2_tracking AS
 SELECT r.ref,r.detail,n.version,n.status,n.actor,n.note FROM s2_risks r LEFT JOIN s2_notes n ON n.ref=r.ref
 AND n.version=(SELECT max(version) FROM s2_notes WHERE ref=r.ref)
 UNION ALL SELECT n.ref,'clear',n.version,n.status,n.actor,n.note FROM s2_notes n
 WHERE NOT EXISTS(SELECT 1 FROM s2_risks WHERE ref=n.ref) AND n.status<>'approve'
 AND n.version=(SELECT max(version) FROM s2_notes WHERE ref=n.ref);
CREATE TRIGGER s2_note_guard BEFORE INSERT ON s2_notes BEGIN
 SELECT RAISE(ABORT,'candidate_denied') WHERE NOT EXISTS(
 SELECT 1 FROM s2_tracking t JOIN admins a ON a.id=NEW.actor AND a.enabled=1
 WHERE t.ref=NEW.ref AND NEW.version=coalesce(t.version,0)+1 AND (
 (a.role_id=1 AND coalesce(t.status,'')<>'submit' AND (NEW.status='investigate' OR (NEW.status='submit' AND t.detail='clear')))
 OR (a.role_id<>1 AND t.status='submit' AND t.actor<>NEW.actor AND (NEW.status='reject' OR (NEW.status='approve' AND t.detail='clear'))
 AND EXISTS(SELECT 1 FROM admin_roles r,json_each(r.permissions) p WHERE r.id=a.role_id AND p.value='launch.review'))));
END;
CREATE TRIGGER s2_notes_lock BEFORE UPDATE ON s2_notes BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_notes_keep BEFORE DELETE ON s2_notes BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_recovery BEFORE INSERT ON launch_history WHEN EXISTS(
 SELECT operation FROM launch_stops EXCEPT SELECT value FROM json_each(NEW.stopped))
 AND EXISTS(SELECT 1 FROM s2_tracking WHERE (version IS NOT NULL AND status<>'approve')
 OR ref LIKE 'notification/%' OR ref IN ('signal/ledger_gap','signal/payout_duplicate','signal/scan_gap')
 OR EXISTS(SELECT 1 FROM launch_history h WHERE
   (SELECT count(DISTINCT value) FROM json_each(h.stopped) WHERE value IN ('order','withdraw','credit','settle','match','quote','BEP20','payout'))=8
   AND NOT EXISTS(SELECT 1 FROM launch_history later WHERE later.revision>h.revision AND NOT EXISTS(
    SELECT 1 FROM json_each(later.stopped) WHERE value IN ('order','withdraw','credit','settle','match','quote','BEP20','payout','TRC20')))))
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;

CREATE TRIGGER s2_discard AFTER DELETE ON evidence WHEN OLD.case_id IS NULL BEGIN
 DELETE FROM s2_seals WHERE batch=OLD.batch AND slot=OLD.slot
 AND NOT EXISTS(SELECT 1 FROM evidence WHERE batch=OLD.batch AND slot=OLD.slot);
END;
-- Round 6
CREATE TABLE s2_install6(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install6 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE TABLE s2_access(id INTEGER PRIMARY KEY,case_id INTEGER NOT NULL REFERENCES disputes(id),
 slot INTEGER NOT NULL,actor INTEGER NOT NULL REFERENCES admins(id),created INTEGER NOT NULL DEFAULT(unixepoch()),
 outcome TEXT NOT NULL CHECK(outcome IN ('verified','blocked')));
CREATE TRIGGER s2_access_lock BEFORE UPDATE ON s2_access BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_access_keep BEFORE DELETE ON s2_access BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE VIEW s2_retention AS
 SELECT s.batch,s.slot,d.id case_id,CASE WHEN d.id IS NOT NULL THEN 'preserve'
 WHEN s.created<=unixepoch()-3600 THEN 'expired' ELSE 'temporary' END policy
 FROM s2_seals s LEFT JOIN disputes d ON d.upload_batch=s.batch;

-- Reconstruct customer liabilities from business events, independently of funds.
CREATE VIEW s2_entries AS
 SELECT beneficiary account,posted ts,CASE WHEN reason='refund' THEN 'refund' ELSE 'sale' END kind,
 order_id ref,credit delta,0 held,0 spent,0 fees FROM settlements
 UNION ALL SELECT user_id,created,'fixture',user_id,amount,0,0,0 FROM staging_credits
 UNION ALL SELECT beneficiary,posted,'credit',id,micros,0,0,0 FROM deposit_actions WHERE state='credited'
 UNION ALL SELECT applicant,created,'reserve',id,-amount,amount,0,0 FROM withdrawals
 UNION ALL SELECT w.applicant,e.ts,e.status,w.id,CASE WHEN e.status='released' THEN w.amount ELSE 0 END,
 -w.amount,CASE WHEN e.status='paid' THEN w.amount ELSE 0 END,CASE WHEN e.status='paid' THEN w.fee ELSE 0 END
 FROM withdrawals w JOIN (SELECT withdrawal,status,min(occurred) ts FROM withdrawal_events
 WHERE status IN ('paid','released') GROUP BY withdrawal,status) e ON w.id=e.withdrawal;
CREATE VIEW s2_balances AS
 WITH totals AS (SELECT account,sum(delta) available,sum(held) reserved,sum(spent) withdrawn,sum(fees) fees FROM s2_entries GROUP BY account)
 SELECT f.*,CASE WHEN f.available<>coalesce(t.available,0) OR f.reserved<>coalesce(t.reserved,0)
 OR f.withdrawn<>coalesce(t.withdrawn,0) OR f.fees<>coalesce(t.fees,0) OR f.available<0 OR f.reserved<0
 THEN 1 ELSE 0 END mismatch FROM funds f LEFT JOIN totals t ON f.id=t.account;
CREATE TRIGGER s2_balance_hold BEFORE UPDATE OF status ON withdrawals WHEN NEW.status='processing'
 AND EXISTS(SELECT 1 FROM s2_balances WHERE id=NEW.applicant AND mismatch=1)
 BEGIN SELECT RAISE(ABORT,'custody_conflict'); END;

-- Local rehearsal thresholds only. Include released attempts in velocity.
CREATE VIEW s2_flags AS
 SELECT w.id,w.applicant,w.amount,t.generation,w.operator,
 (SELECT count(*) FROM withdrawals p WHERE p.applicant=w.applicant AND p.created BETWEEN w.created-600 AND w.created AND p.id<=w.id)>=3 rapid,
 EXISTS(SELECT 1 FROM withdrawals p WHERE p.applicant=w.applicant AND p.network=w.network AND p.id<w.id
 AND lower(p.recipient)<>lower(w.recipient) AND p.created>=w.created-86400) OR EXISTS(SELECT 1 FROM s2_address_edits WHERE task=w.id) changed,
 w.amount>=250000000 large
 FROM withdrawals w JOIN s2_tasks t ON t.kind='withdrawal' AND t.id=w.id;
CREATE TABLE s2_clearances(id INTEGER PRIMARY KEY,task INTEGER NOT NULL REFERENCES withdrawals(id),
 generation INTEGER NOT NULL,actor INTEGER NOT NULL REFERENCES admins(id),reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE VIEW s2_high AS SELECT f.*,EXISTS(SELECT 1 FROM s2_clearances c JOIN admins a ON a.id=c.actor
 WHERE c.task=f.id AND c.generation=f.generation AND c.actor<>f.operator AND a.enabled=1 AND a.role_id=1
 AND c.created BETWEEN unixepoch()-1799 AND unixepoch()) cleared FROM s2_flags f WHERE rapid OR changed OR large;
CREATE TRIGGER s2_check_clearance BEFORE INSERT ON s2_clearances WHEN NOT EXISTS(
 SELECT 1 FROM s2_high h JOIN admins a ON a.id=NEW.actor AND a.enabled=1 AND a.role_id=1
 WHERE h.id=NEW.task AND h.generation=NEW.generation AND h.operator<>NEW.actor AND h.cleared=0
 AND NEW.created=unixepoch()) BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_clear_lock BEFORE UPDATE ON s2_clearances BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_clear_keep BEFORE DELETE ON s2_clearances BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_risk_hold BEFORE UPDATE OF status ON withdrawals WHEN NEW.status='processing' AND
 (NEW.recipient<>OLD.recipient OR NEW.amount<>OLD.amount OR NEW.applicant<>OLD.applicant OR NEW.network<>OLD.network
 OR NEW.token<>OLD.token OR NEW.fee<>OLD.fee OR EXISTS(SELECT 1 FROM s2_high WHERE id=OLD.id AND cleared=0))
 BEGIN SELECT RAISE(ABORT,'custody_conflict'); END;
CREATE TABLE s2_address_edits(task INTEGER PRIMARY KEY REFERENCES withdrawals(id));
CREATE TRIGGER s2_record_address AFTER UPDATE OF recipient ON withdrawals
 WHEN lower(NEW.recipient)<>lower(OLD.recipient) BEGIN
 INSERT OR IGNORE INTO s2_address_edits VALUES(NEW.id);
END;
CREATE TRIGGER s2_address_keep BEFORE DELETE ON s2_address_edits BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_address_lock BEFORE UPDATE ON s2_address_edits BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_fixed_request BEFORE UPDATE OF applicant,created,network ON withdrawals
 WHEN NEW.applicant<>OLD.applicant OR NEW.created<>OLD.created OR NEW.network<>OLD.network
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_fixed_payout BEFORE UPDATE OF amount,fee,recipient,token ON withdrawals
 WHEN OLD.status NOT IN ('pending','approved') AND
 (OLD.amount<>NEW.amount OR OLD.fee<>NEW.fee OR OLD.recipient<>NEW.recipient OR OLD.token<>NEW.token)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_ledger_resume BEFORE INSERT ON launch_history WHEN EXISTS(
 SELECT operation FROM launch_stops EXCEPT SELECT value FROM json_each(NEW.stopped))
 AND EXISTS(SELECT 1 FROM s2_balances WHERE mismatch=1)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
-- Round 7
CREATE TABLE s2_install7(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install7 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE TABLE s2_challenges(id TEXT PRIMARY KEY,account INTEGER NOT NULL REFERENCES users(id),
 session TEXT NOT NULL,alias TEXT NOT NULL CHECK(alias IN ('demo-A','demo-B','remove')),
 proof TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()),attempts INTEGER NOT NULL DEFAULT 0,
 consumed INTEGER NOT NULL DEFAULT 0);
CREATE INDEX s2_challenge_user ON s2_challenges(account);
CREATE TABLE s2_destinations(id INTEGER PRIMARY KEY,account INTEGER NOT NULL REFERENCES users(id),
 challenge TEXT NOT NULL UNIQUE REFERENCES s2_challenges(id),alias TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE INDEX s2_destination_user ON s2_destinations(account,id);
CREATE TRIGGER s2_destination_lock BEFORE UPDATE ON s2_destinations BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_destination_keep BEFORE DELETE ON s2_destinations BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_consume AFTER UPDATE OF consumed ON s2_challenges WHEN OLD.consumed=0 AND NEW.consumed=1 BEGIN
 INSERT INTO s2_destinations(account,challenge,alias) VALUES(NEW.account,NEW.id,NEW.alias);
END;
CREATE VIEW s2_current_destination AS SELECT d.*,d.created+86400 until_ts,
 CASE alias WHEN 'demo-A' THEN '0xcccccccccccccccccccccccccccccccccccccccc'
 WHEN 'demo-B' THEN '0xdddddddddddddddddddddddddddddddddddddddd' END recipient
 FROM s2_destinations d WHERE id=(SELECT max(id) FROM s2_destinations WHERE account=d.account);
CREATE TRIGGER s2_destination_apply BEFORE INSERT ON withdrawals WHEN EXISTS(
 SELECT 1 FROM s2_current_destination WHERE account=NEW.applicant AND
 (until_ts>unixepoch() OR recipient IS NOT lower(NEW.recipient) OR NEW.network<>'BEP20'))
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_destination_claim BEFORE UPDATE OF status ON withdrawals WHEN NEW.status='processing' AND EXISTS(
 SELECT 1 FROM s2_current_destination WHERE account=NEW.applicant AND
 (until_ts>unixepoch() OR recipient IS NOT lower(NEW.recipient) OR NEW.created<created OR NEW.network<>'BEP20'))
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;

CREATE TABLE s2_suspensions(id INTEGER PRIMARY KEY,target INTEGER NOT NULL REFERENCES admins(id),
 role INTEGER NOT NULL,maker INTEGER NOT NULL REFERENCES admins(id),reason TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE TABLE s2_suspension_reviews(request INTEGER PRIMARY KEY REFERENCES s2_suspensions(id),
 reviewer INTEGER NOT NULL REFERENCES admins(id),verdict TEXT NOT NULL CHECK(verdict IN ('approve','reject')),
 reason TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE TABLE s2_void_suspensions(request INTEGER PRIMARY KEY REFERENCES s2_suspensions(id));
CREATE VIEW s2_pending_suspensions AS SELECT s.* FROM s2_suspensions s JOIN admins a ON s.target=a.id AND a.enabled=1 AND a.role_id=s.role
 WHERE NOT EXISTS(SELECT 1 FROM s2_void_suspensions WHERE request=s.id) AND s.created BETWEEN unixepoch()-1799 AND unixepoch() AND NOT EXISTS(SELECT 1 FROM s2_suspension_reviews WHERE request=s.id);
CREATE TRIGGER s2_suspend_guard BEFORE INSERT ON s2_suspensions WHEN NEW.role=1 OR NEW.target=NEW.maker
 OR NOT EXISTS(SELECT 1 FROM admins WHERE id=NEW.maker AND enabled=1 AND role_id=1)
 OR EXISTS(SELECT 1 FROM s2_pending_suspensions WHERE target=NEW.target)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_suspend_review BEFORE INSERT ON s2_suspension_reviews WHEN NOT EXISTS(
 SELECT 1 FROM s2_pending_suspensions s JOIN admins m ON m.id=s.maker AND m.enabled=1 AND m.role_id=1
 JOIN admins a ON a.id=NEW.reviewer AND a.enabled=1 AND a.role_id<>1 JOIN admin_roles r ON r.id=a.role_id
 WHERE s.id=NEW.request AND NEW.reviewer NOT IN (s.maker,s.target)
 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='launch.review')
 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='finance.read')
 AND NOT EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value IN ('withdrawals.manage','s2.custody')))
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_suspend_apply AFTER INSERT ON s2_suspension_reviews WHEN NEW.verdict='approve' BEGIN
 UPDATE admins SET enabled=0 WHERE id=(SELECT target FROM s2_suspensions WHERE id=NEW.request);
END;
CREATE TRIGGER s2_end_sessions AFTER UPDATE OF enabled,role_id ON admins WHEN NEW.enabled<>OLD.enabled OR NEW.role_id<>OLD.role_id BEGIN
 INSERT OR IGNORE INTO s2_void_suspensions SELECT id FROM s2_suspensions WHERE NEW.id IN (maker,target)
 AND NOT EXISTS(SELECT 1 FROM s2_suspension_reviews WHERE request=s2_suspensions.id);
 DELETE FROM sessions WHERE kind='admin' AND actor=NEW.id;
END;
CREATE TRIGGER s2_end_role_sessions AFTER UPDATE OF permissions ON admin_roles WHEN NEW.permissions<>OLD.permissions BEGIN
 INSERT OR IGNORE INTO s2_void_suspensions SELECT id FROM s2_pending_suspensions WHERE role=NEW.id OR NEW.id=1;
 DELETE FROM sessions WHERE kind='admin' AND actor IN (SELECT id FROM admins WHERE role_id=NEW.id);
END;
CREATE TRIGGER s2_suspend_lock BEFORE UPDATE ON s2_suspensions BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_suspend_keep BEFORE DELETE ON s2_suspensions BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_review_lock7 BEFORE UPDATE ON s2_suspension_reviews BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_review_keep7 BEFORE DELETE ON s2_suspension_reviews BEGIN SELECT RAISE(ABORT,'locked'); END;

CREATE TRIGGER s2_destination_guard BEFORE INSERT ON s2_destinations WHEN NOT EXISTS(
 SELECT 1 FROM s2_challenges c WHERE c.id=NEW.challenge AND c.account=NEW.account AND c.consumed=1 AND c.alias=NEW.alias
 AND c.created BETWEEN unixepoch()-299 AND unixepoch() AND NEW.created=unixepoch())
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_challenge_finish AFTER INSERT ON s2_destinations BEGIN
 UPDATE s2_challenges SET proof='',session='' WHERE id=NEW.challenge;
END;
CREATE TRIGGER s2_challenge_logout AFTER DELETE ON sessions WHEN OLD.kind='user' BEGIN
 DELETE FROM s2_challenges WHERE consumed=0 AND session=OLD.digest;
END;
-- Round 8
CREATE TABLE s2_install8(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install8 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE TRIGGER s2_binding_required BEFORE INSERT ON withdrawals
 WHEN NOT EXISTS(SELECT 1 FROM s2_current_destination WHERE account=NEW.applicant AND recipient=lower(NEW.recipient)
 AND until_ts<=unixepoch() AND NEW.network='BEP20')
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_binding_claim BEFORE UPDATE OF status ON withdrawals WHEN NEW.status='processing'
 AND NOT EXISTS(SELECT 1 FROM s2_current_destination WHERE account=NEW.applicant AND recipient=lower(NEW.recipient)
 AND until_ts<=unixepoch() AND NEW.network='BEP20' AND NEW.created>=until_ts)
 BEGIN SELECT RAISE(ABORT,'custody_conflict'); END;
CREATE TABLE s2_devices(challenge TEXT PRIMARY KEY REFERENCES s2_challenges(id) ON DELETE CASCADE,
 account INTEGER NOT NULL REFERENCES users(id),fingerprint TEXT NOT NULL);
CREATE TABLE s2_notices(id INTEGER PRIMARY KEY,account INTEGER NOT NULL REFERENCES users(id),
 kind TEXT NOT NULL CHECK(kind IN ('new_device','changed','removed','locked')),created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE INDEX s2_notices_user ON s2_notices(account,id);
CREATE TRIGGER s2_device_notice AFTER INSERT ON s2_devices WHEN NOT EXISTS(
 SELECT 1 FROM s2_devices d JOIN s2_challenges c ON c.id=d.challenge WHERE c.consumed=1
 AND d.account=NEW.account AND d.fingerprint=NEW.fingerprint)
 BEGIN INSERT INTO s2_notices(account,kind) VALUES(NEW.account,'new_device'); END;
CREATE TRIGGER s2_change_notice AFTER INSERT ON s2_destinations BEGIN
 INSERT INTO s2_notices(account,kind) VALUES(NEW.account,CASE WHEN NEW.alias='remove' THEN 'removed' ELSE 'changed' END);
END;
CREATE TRIGGER s2_lock_notice AFTER UPDATE OF attempts ON s2_challenges WHEN NEW.attempts=5 AND NEW.consumed=0
 BEGIN INSERT INTO s2_notices(account,kind) VALUES(NEW.account,'locked'); END;
CREATE TRIGGER s2_notices_lock BEFORE UPDATE ON s2_notices BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_notices_keep BEFORE DELETE ON s2_notices BEGIN SELECT RAISE(ABORT,'locked'); END;

CREATE TABLE s2_months(id INTEGER PRIMARY KEY,period TEXT NOT NULL,version INTEGER NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('close','reopen','approve','reject')),actor INTEGER NOT NULL REFERENCES admins(id),
 reason TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()),report TEXT,carry TEXT,UNIQUE(period,version));
CREATE VIEW s2_last_month AS SELECT * FROM s2_months m WHERE version=(SELECT max(version) FROM s2_months WHERE period=m.period);
CREATE VIEW s2_locked AS SELECT m.period,m.version,m.action,c.report,c.carry,c.id snapshot FROM s2_last_month m
 JOIN s2_months c ON c.id=(SELECT max(id) FROM s2_months WHERE period=m.period AND action='close') WHERE m.action<>'approve';
CREATE TRIGGER s2_month_guard BEFORE INSERT ON s2_months BEGIN
 SELECT RAISE(ABORT,'candidate_denied') WHERE NEW.period>=strftime('%Y-%m','now') OR
 NEW.version<>coalesce((SELECT version FROM s2_last_month WHERE period=NEW.period),0)+1 OR NOT EXISTS(
 SELECT 1 FROM admins a JOIN admin_roles r ON r.id=a.role_id LEFT JOIN s2_last_month m ON m.period=NEW.period
 WHERE a.id=NEW.actor AND a.enabled=1 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='finance.read') AND (
 (a.role_id=1 AND NEW.action='close' AND coalesce(m.action,'approve')='approve' AND json_valid(NEW.report)
 AND NEW.carry IS NOT NULL AND NOT EXISTS(SELECT 1 FROM s2_cases WHERE substr(day,1,7)=NEW.period AND state<>'closed'))
 OR (a.role_id=1 AND NEW.action='reopen' AND (m.action IN ('close','reject') OR (m.action='reopen' AND m.created<=unixepoch()-1800)))
 OR (NEW.action IN ('approve','reject') AND m.action='reopen' AND m.actor<>a.id AND a.role_id<>1
 AND m.created BETWEEN unixepoch()-1799 AND unixepoch()
 AND EXISTS(SELECT 1 FROM admins WHERE id=m.actor AND enabled=1 AND role_id=1)
 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='launch.review')
 AND NOT EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value IN ('withdrawals.manage','s2.custody')))));
END;
CREATE TRIGGER s2_month_lock BEFORE UPDATE ON s2_months BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_month_keep BEFORE DELETE ON s2_months BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TABLE s2_generation(id INTEGER PRIMARY KEY CHECK(id=1),rev INTEGER NOT NULL);
CREATE TRIGGER s2_rev_withdrawals_INSERT AFTER INSERT ON withdrawals BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_withdrawals_UPDATE AFTER UPDATE ON withdrawals BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_withdrawals_DELETE AFTER DELETE ON withdrawals BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_withdrawal_events_INSERT AFTER INSERT ON withdrawal_events BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_withdrawal_events_UPDATE AFTER UPDATE ON withdrawal_events BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_withdrawal_events_DELETE AFTER DELETE ON withdrawal_events BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_settlements_INSERT AFTER INSERT ON settlements BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_settlements_UPDATE AFTER UPDATE ON settlements BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_settlements_DELETE AFTER DELETE ON settlements BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_staging_credits_INSERT AFTER INSERT ON staging_credits BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_staging_credits_UPDATE AFTER UPDATE ON staging_credits BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_staging_credits_DELETE AFTER DELETE ON staging_credits BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_deposit_actions_INSERT AFTER INSERT ON deposit_actions BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_deposit_actions_UPDATE AFTER UPDATE ON deposit_actions BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_deposit_actions_DELETE AFTER DELETE ON deposit_actions BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_orders_INSERT AFTER INSERT ON orders BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_orders_UPDATE AFTER UPDATE ON orders BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_orders_DELETE AFTER DELETE ON orders BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_disputes_INSERT AFTER INSERT ON disputes BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_disputes_UPDATE AFTER UPDATE ON disputes BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_rev_disputes_DELETE AFTER DELETE ON disputes BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TABLE s2_event_ids(id INTEGER PRIMARY KEY,network TEXT NOT NULL,tx TEXT NOT NULL,idx INTEGER NOT NULL,UNIQUE(network,tx,idx));
INSERT INTO s2_event_ids(network,tx,idx) SELECT network,tx,event_index FROM chain_events;
CREATE TRIGGER s2_event_id AFTER INSERT ON chain_events BEGIN
 INSERT INTO s2_event_ids(network,tx,idx) VALUES(NEW.network,NEW.tx,NEW.event_index) ON CONFLICT DO NOTHING;
END;
CREATE VIEW s2_exceptions AS
 SELECT 'missing/'||report||'/'||position ref,'scan_gap' detail FROM s2_missing
 UNION ALL SELECT 'deposit/'||i.id,e.status FROM chain_events e JOIN s2_event_ids i ON i.network=e.network AND i.tx=e.tx AND i.idx=e.event_index
 WHERE e.status IN ('unassigned','manual','late','early','mismatch','duplicate') AND NOT EXISTS(
 SELECT 1 FROM deposit_actions d WHERE d.network=e.network AND d.tx=e.tx AND d.event_index=e.event_index AND d.state IN ('credited','refunded'))
 UNION ALL SELECT 'timeout/'||id,'overdue' FROM withdrawals WHERE status IN ('pending','approved') AND created<=unixepoch()-1800;
DROP VIEW s2_risks;
CREATE VIEW s2_risks AS
 SELECT 'close/'||day ref,state detail FROM s2_cases WHERE state<>'closed'
 UNION ALL SELECT kind||'/'||id,state FROM s2_inflight
 UNION ALL SELECT 'notification/'||alert,'failed' FROM s2_outbox WHERE failed IS NOT NULL AND accepted IS NULL
 UNION ALL SELECT 'signal/'||code,'active' FROM s2_signals
 UNION ALL SELECT * FROM s2_exceptions;
CREATE VIEW s2_tickets AS
 SELECT ref,detail,coalesce(version,0) version,CASE WHEN status IS NULL OR status='approve' THEN 'new' ELSE status END state,actor
 FROM s2_tracking;
CREATE TRIGGER s2_note_separation BEFORE INSERT ON s2_notes WHEN NEW.status IN ('approve','reject') AND EXISTS(
 SELECT 1 FROM admins a JOIN admin_roles r ON r.id=a.role_id,json_each(r.permissions) p
 WHERE a.id=NEW.actor AND p.value IN ('withdrawals.manage','s2.custody'))
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_challenge_cleanup AFTER UPDATE OF consumed ON s2_challenges WHEN NEW.consumed=1 BEGIN
 DELETE FROM s2_devices WHERE account=NEW.account AND challenge<>NEW.id;
END;
CREATE TRIGGER s2_binding_user BEFORE UPDATE OF status ON withdrawals WHEN NEW.status='processing'
 AND NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.applicant AND frozen=0)
 BEGIN SELECT RAISE(ABORT,'custody_conflict'); END;
CREATE VIEW s2_activity_days AS
 SELECT date(ts,'unixepoch') day FROM s2_entries
 UNION SELECT date(paid_at,'unixepoch') FROM orders WHERE state='paid'
 UNION SELECT date(posted,'unixepoch') FROM deposit_actions WHERE state='refunded';
CREATE TRIGGER s2_month_coverage BEFORE INSERT ON s2_months WHEN NEW.action='close' AND EXISTS(
 SELECT day FROM s2_activity_days WHERE substr(day,1,7)=NEW.period
 EXCEPT SELECT day FROM s2_cases WHERE state='closed')
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
-- Round 9
CREATE TABLE s2_install9(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install9 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE VIEW s2_inspection AS SELECT
 (SELECT count(*) FROM s2_balances WHERE mismatch=1) balances,
 (SELECT count(*) FROM s2_missing) missing,
 (SELECT count(*) FROM s2_signals WHERE code IN ('ledger_gap','scan_stale','scan_gap','payout_duplicate')) signals,
 (SELECT count(*) FROM s2_inflight WHERE started IS NULL OR started<=unixepoch()-1800 OR state='checking')
 + (SELECT count(*) FROM withdrawals WHERE status IN ('approved','pending') AND created<=unixepoch()-1800)
 + (SELECT count(*) FROM deposit_actions WHERE state IN ('pending','approved') AND requested<=unixepoch()-1800) overdue,
 (SELECT count(*) FROM admins a JOIN admin_roles r ON r.id=a.role_id WHERE a.enabled=1 AND a.role_id<>1 AND (
 (EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='s2.custody') AND
 EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value IN ('launch.review','withdrawals.review','withdrawals.manage')))
 OR (EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='withdrawals.manage') AND
 EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value IN ('launch.review','withdrawals.review'))))) conflicts,
 (SELECT count(*) FROM s2_keepers) keepers,
 (SELECT count(*) FROM s2_outbox WHERE accepted IS NULL AND (failed IS NOT NULL OR due<=unixepoch()-300)) backlog,
 (SELECT count(*) FROM s2_tickets) tickets;
CREATE TABLE s2_inspections(id INTEGER PRIMARY KEY,created INTEGER NOT NULL DEFAULT(unixepoch()),
 balances INTEGER NOT NULL,missing INTEGER NOT NULL,signals INTEGER NOT NULL,overdue INTEGER NOT NULL,
 conflicts INTEGER NOT NULL,keepers INTEGER NOT NULL,backlog INTEGER NOT NULL,tickets INTEGER NOT NULL);
CREATE TRIGGER s2_inspections_lock BEFORE UPDATE ON s2_inspections BEGIN SELECT RAISE(ABORT,'locked'); END;
CREATE TRIGGER s2_inspections_keep BEFORE DELETE ON s2_inspections BEGIN SELECT RAISE(ABORT,'locked'); END;
-- Round 10
CREATE TABLE s2_install10(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install10 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE INDEX s2_buyer_recent ON orders(buyer,id DESC);
CREATE INDEX s2_seller_recent ON orders(seller,id DESC);
CREATE INDEX s2_case_order ON disputes(order_id,id DESC);
CREATE INDEX s2_vote_lookup ON s2_votes(kind,task,epoch,revision,created);
CREATE INDEX s2_clear_lookup ON s2_clearances(task,generation,created);
CREATE INDEX s2_terminal_events ON withdrawal_events(withdrawal,status,occurred);
CREATE INDEX s2_device_lookup ON s2_devices(account,fingerprint);
-- Round 12
CREATE TABLE s2_install12(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install12 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
-- Reject stale requests at commit time, including automatic settlements.
CREATE TRIGGER s2_delivery_stage BEFORE INSERT ON deliveries
WHEN NOT EXISTS(SELECT 1 FROM launch_current WHERE stage='S2')
BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_settlement_stage BEFORE INSERT ON settlements
WHEN NOT EXISTS(SELECT 1 FROM launch_current WHERE stage='S2')
BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_decision_stage BEFORE UPDATE OF decision ON disputes
WHEN NOT EXISTS(SELECT 1 FROM launch_current WHERE stage='S2')
BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
-- Round 13
CREATE TABLE s2_install13(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install13 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE TABLE s2_observed(
 tx TEXT NOT NULL,idx INTEGER NOT NULL,height INTEGER NOT NULL,raw TEXT NOT NULL,
 decimals INTEGER NOT NULL,block_time INTEGER NOT NULL,PRIMARY KEY(tx,idx)
);
CREATE VIEW s2_unreplayed AS SELECT o.* FROM s2_observed o WHERE NOT EXISTS(
 SELECT 1 FROM chain_events e WHERE e.network='BEP20' AND e.tx=o.tx AND e.event_index=o.idx
 AND e.amount=o.raw AND e.block_height=o.height AND e.block_time=o.block_time AND e.decimals=o.decimals
 AND e.status<>'pending');
CREATE TABLE s2_runner(id INTEGER PRIMARY KEY CHECK(id=1),lease TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE TRIGGER s2_credit_stage BEFORE INSERT ON chain_events
WHEN NEW.status='credited' AND NOT EXISTS(SELECT 1 FROM launch_current WHERE stage='S2')
BEGIN SELECT RAISE(ABORT,'launch_paused'); END;
CREATE TRIGGER s2_final_stage BEFORE UPDATE OF status ON chain_events
WHEN NEW.status='credited' AND NOT EXISTS(SELECT 1 FROM launch_current WHERE stage='S2')
BEGIN SELECT RAISE(ABORT,'launch_paused'); END;

-- Synthetic outbox: record only an internal account ID and event reference.
CREATE TABLE s2_mail(
 id INTEGER PRIMARY KEY, account INTEGER NOT NULL REFERENCES users(id),kind TEXT NOT NULL,
 ref INTEGER NOT NULL,sequence INTEGER NOT NULL DEFAULT 0,
 UNIQUE(account,kind,ref,sequence)
);
CREATE TABLE s2_receipts(mail INTEGER PRIMARY KEY REFERENCES s2_mail(id),received INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE TRIGGER s2_mail_payment AFTER UPDATE OF state ON orders
WHEN NEW.state='paid' AND OLD.state<>'paid' BEGIN
 INSERT OR IGNORE INTO s2_mail(account,kind,ref) VALUES(NEW.buyer,'paid',NEW.id),(NEW.seller,'paid',NEW.id);
END;
CREATE TRIGGER s2_mail_delivery AFTER INSERT ON deliveries BEGIN
 INSERT INTO s2_mail(account,kind,ref,sequence)
 SELECT buyer,'delivery',id,cycle FROM fulfillment WHERE id=NEW.order_id;
END;
CREATE TRIGGER s2_mail_settlement AFTER INSERT ON settlements BEGIN
 INSERT INTO s2_mail(account,kind,ref)
 SELECT buyer,CASE WHEN NEW.reason='refund' THEN 'refund' ELSE 'settled' END,id FROM orders WHERE id=NEW.order_id;
 INSERT INTO s2_mail(account,kind,ref)
 SELECT seller,CASE WHEN NEW.reason='refund' THEN 'refund' ELSE 'settled' END,id FROM orders WHERE id=NEW.order_id;
END;
CREATE TRIGGER s2_mail_withdraw AFTER INSERT ON withdrawal_events
WHEN NEW.status IN ('pending','checking','paid','released') BEGIN
 INSERT INTO s2_mail(account,kind,ref,sequence)
 SELECT applicant,'withdraw_'||NEW.status,id,NEW.id FROM withdrawals WHERE id=NEW.withdrawal;
END;
-- Round 14
CREATE TABLE s2_install14(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install14 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE TABLE s2_watch_cursor(id INTEGER PRIMARY KEY CHECK(id=1),height INTEGER NOT NULL);
CREATE INDEX s2_observed_height ON s2_observed(height);
CREATE TABLE s2_mail_attempts(
 mail INTEGER NOT NULL REFERENCES s2_mail(id),attempt INTEGER NOT NULL CHECK(attempt BETWEEN 1 AND 4),
 outcome TEXT NOT NULL CHECK(outcome IN ('accepted','timeout','temporary','bounce')),
 created INTEGER NOT NULL,next_try INTEGER,PRIMARY KEY(mail,attempt)
);
CREATE VIEW s2_delivery_state AS
 SELECT m.*,coalesce(a.attempt,0) attempts,a.outcome,a.next_try,
 CASE WHEN r.mail IS NOT NULL THEN 'accepted' WHEN a.outcome='bounce' OR a.attempt>=4 THEN 'review'
 ELSE 'pending' END state FROM s2_mail m LEFT JOIN s2_receipts r ON r.mail=m.id
 LEFT JOIN s2_mail_attempts a ON a.mail=m.id AND a.attempt=(SELECT max(attempt) FROM s2_mail_attempts WHERE mail=m.id);
CREATE TRIGGER s2_receipt_auto AFTER INSERT ON s2_mail_attempts WHEN NEW.outcome='accepted'
BEGIN INSERT INTO s2_receipts(mail) VALUES(NEW.mail); END;

-- A recovery dossier is evidence only. Existing payout_cases retains the decision.
CREATE TABLE s2_recovery_files(
 proposal INTEGER PRIMARY KEY REFERENCES payout_cases(id),actor INTEGER NOT NULL REFERENCES admins(id),
 reference TEXT NOT NULL UNIQUE,reason TEXT NOT NULL,
 loss INTEGER NOT NULL CHECK(typeof(loss)='integer' AND loss>=0),
 recovered INTEGER NOT NULL CHECK(typeof(recovered)='integer' AND recovered BETWEEN 0 AND loss),
 pursuit TEXT NOT NULL CHECK(pursuit IN ('open','recovered','not_applicable')),
 other_payment INTEGER NOT NULL CHECK(other_payment IN (0,1)),
 created INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE TRIGGER s2_recovery_check BEFORE INSERT ON s2_recovery_files BEGIN
 SELECT RAISE(ABORT,'candidate_denied') WHERE NOT EXISTS(
 SELECT 1 FROM payout_cases c JOIN withdrawals w ON w.id=c.withdrawal
 JOIN admins a ON a.id=NEW.actor JOIN admin_roles r ON r.id=a.role_id
 WHERE c.id=NEW.proposal AND c.decision IS NULL AND c.reviewer=NEW.actor
 AND NEW.other_payment=(c.resolution='replace')
 AND NEW.loss=CASE WHEN c.resolution='replace' THEN 0 WHEN c.kind='external' THEN c.micros
   WHEN c.kind='excess' THEN c.micros-c.expected ELSE 0 END
 AND NEW.pursuit=CASE WHEN NEW.loss=0 THEN 'not_applicable' WHEN NEW.recovered=NEW.loss THEN 'recovered' ELSE 'open' END AND a.enabled=1 AND a.role_id<>1
 AND w.status='checking' AND w.attempt=c.attempt AND w.tx=c.tx AND w.note=c.kind
 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='withdrawals.review')
 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='finance.read')
 AND NOT EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value IN ('withdrawals.manage','s2.custody')));
END;
CREATE TRIGGER s2_recovery_lock BEFORE UPDATE ON s2_recovery_files BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_recovery_keep BEFORE DELETE ON s2_recovery_files BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_recovery_approval BEFORE UPDATE OF decision ON payout_cases WHEN NEW.decision='approve' BEGIN
 SELECT RAISE(ABORT,'candidate_denied') WHERE NOT EXISTS(
 SELECT 1 FROM s2_recovery_files f JOIN admins a ON a.id=f.actor JOIN admin_roles r ON r.id=a.role_id
 WHERE f.proposal=OLD.id AND f.actor=OLD.reviewer AND f.actor<>NEW.approver AND a.enabled=1 AND a.role_id<>1
 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='withdrawals.review')
 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='finance.read')
 AND NOT EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value IN ('withdrawals.manage','s2.custody'))
 AND EXISTS(SELECT 1 FROM launch_current WHERE stage='S2')
 AND NOT EXISTS(SELECT 1 FROM s2_hold) AND NOT EXISTS(SELECT 1 FROM s2_unreplayed));
END;

CREATE VIEW s2_open_losses AS
 SELECT c.withdrawal,c.attempt,f.reference,f.loss-f.recovered outstanding FROM payout_cases c
 JOIN s2_recovery_files f ON f.proposal=c.id WHERE c.decision='approve' AND f.loss>f.recovered;
-- Round 15
CREATE TABLE s2_install15(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install15 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE TRIGGER s2_three_sources BEFORE INSERT ON s2_closes
WHEN json_type(NEW.summary,'$.businessRows') IS NOT 'integer'
BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_three_review BEFORE INSERT ON s2_reviews
WHEN NEW.verdict='approve' AND NOT EXISTS(SELECT 1 FROM s2_closes WHERE id=NEW.close_id
 AND json_type(summary,'$.businessRows')='integer' AND json_extract(summary,'$.status')='awaiting_review')
BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;

CREATE TABLE s2_adjustments(
 id INTEGER PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('recover','writeoff','redeliver')),
 target INTEGER NOT NULL,amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount>=0),
 reference TEXT UNIQUE NOT NULL,maker INTEGER NOT NULL REFERENCES admins(id),reason TEXT NOT NULL,
 created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE TABLE s2_signoffs(
 adjustment INTEGER PRIMARY KEY REFERENCES s2_adjustments(id),reviewer INTEGER NOT NULL REFERENCES admins(id),
 verdict TEXT NOT NULL CHECK(verdict IN ('approve','reject')),reason TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE VIEW s2_loss_ledger AS SELECT l.*,l.outstanding-coalesce(sum(a.amount),0) remaining,
 coalesce(sum(CASE WHEN a.kind='recover' THEN a.amount END),0) recovered_later,
 coalesce(sum(CASE WHEN a.kind='writeoff' THEN a.amount END),0) written_off
 FROM s2_open_losses l JOIN payout_cases c ON c.withdrawal=l.withdrawal AND c.attempt=l.attempt AND c.decision='approve'
 LEFT JOIN s2_adjustments a ON a.target=c.id AND a.kind IN ('recover','writeoff')
 AND EXISTS(SELECT 1 FROM s2_signoffs s WHERE s.adjustment=a.id AND s.verdict='approve')
 GROUP BY l.reference;
CREATE TABLE s2_local_accept(mail INTEGER PRIMARY KEY REFERENCES s2_mail(id),created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE VIEW s2_valid_adjustments AS SELECT a.id FROM s2_adjustments a
 JOIN admins m ON m.id=a.maker AND m.enabled=1 AND m.role_id=1
 WHERE (a.kind='redeliver' AND a.amount=0 AND EXISTS(SELECT 1 FROM s2_delivery_state d WHERE d.id=a.target AND d.state='review'))
 OR (a.kind IN ('recover','writeoff') AND a.amount>0 AND EXISTS(
 SELECT 1 FROM s2_loss_ledger l JOIN s2_recovery_files f ON f.reference=l.reference
 WHERE f.proposal=a.target AND l.remaining>=a.amount AND (a.kind='recover' OR a.amount=l.remaining)));
CREATE TRIGGER s2_adjust_check AFTER INSERT ON s2_adjustments WHEN NOT EXISTS(
 SELECT 1 FROM s2_valid_adjustments WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_adjust_review BEFORE INSERT ON s2_signoffs WHEN NOT EXISTS(
 SELECT 1 FROM s2_adjustments a JOIN admins r ON r.id=NEW.reviewer JOIN admin_roles p ON p.id=r.role_id
 WHERE a.id=NEW.adjustment AND a.maker<>r.id AND r.enabled=1 AND r.role_id<>1
 AND EXISTS(SELECT 1 FROM json_each(p.permissions) WHERE value='launch.review')
 AND EXISTS(SELECT 1 FROM json_each(p.permissions) WHERE value='finance.read')
 AND (NEW.verdict='reject' OR a.id IN (SELECT id FROM s2_valid_adjustments)))
BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_retry_review AFTER INSERT ON s2_signoffs WHEN NEW.verdict='approve' BEGIN
 INSERT INTO s2_receipts(mail) SELECT target FROM s2_adjustments WHERE id=NEW.adjustment AND kind='redeliver'
 AND target IN (SELECT mail FROM s2_local_accept);
END;
CREATE VIEW s2_retry_queue AS SELECT d.* FROM s2_delivery_state d WHERE
 (d.state='pending' AND coalesce(d.next_try,0)<=unixepoch()) OR
 (d.state='review' AND EXISTS(SELECT 1 FROM s2_adjustments a JOIN s2_signoffs s ON a.id=s.adjustment
 WHERE a.target=d.id AND a.kind='redeliver' AND s.verdict='approve' AND NOT EXISTS(SELECT 1 FROM s2_retry_results x WHERE x.adjustment=a.id)));
CREATE TABLE s2_anchors(height INTEGER PRIMARY KEY,hash TEXT NOT NULL);
CREATE TRIGGER s2_adjustments_UPDATE BEFORE UPDATE ON s2_adjustments BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_adjustments_DELETE BEFORE DELETE ON s2_adjustments BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_signoffs_UPDATE BEFORE UPDATE ON s2_signoffs BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_signoffs_DELETE BEFORE DELETE ON s2_signoffs BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_local_accept_UPDATE BEFORE UPDATE ON s2_local_accept BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_local_accept_DELETE BEFORE DELETE ON s2_local_accept BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_anchors_UPDATE BEFORE UPDATE ON s2_anchors BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_anchors_DELETE BEFORE DELETE ON s2_anchors BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TABLE s2_retry_results(adjustment INTEGER PRIMARY KEY REFERENCES s2_signoffs(adjustment),
 outcome TEXT NOT NULL CHECK(outcome IN ('accepted','failed')));
CREATE TRIGGER s2_retry_ack AFTER INSERT ON s2_retry_results WHEN NEW.outcome='accepted'
BEGIN INSERT INTO s2_receipts(mail) SELECT target FROM s2_adjustments WHERE id=NEW.adjustment AND kind='redeliver'; END;
-- Round 16
CREATE TABLE s2_install16(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install16 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE TABLE s2_proofs(
 adjustment INTEGER PRIMARY KEY REFERENCES s2_adjustments(id),event INTEGER REFERENCES s2_event_ids(id),
 payload TEXT NOT NULL CHECK(json_valid(payload) AND length(payload)<=512),
 digest TEXT NOT NULL UNIQUE CHECK(length(digest)=43),actor INTEGER NOT NULL REFERENCES admins(id),
 created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE VIEW s2_proof_check AS
 SELECT p.adjustment,p.event FROM s2_proofs p JOIN s2_adjustments a ON a.id=p.adjustment
 LEFT JOIN s2_event_ids i ON i.id=p.event
 LEFT JOIN chain_events e ON e.network=i.network AND e.tx=i.tx AND e.event_index=i.idx
 WHERE p.actor=a.maker AND json_extract(p.payload,'$.reference')=a.reference
 AND json_extract(p.payload,'$.amount')=a.amount AND json_extract(p.payload,'$.target')=a.target
 AND json_extract(p.payload,'$.kind')=a.kind AND json_extract(p.payload,'$.event') IS p.event
 AND ((a.kind='writeoff' AND p.event IS NULL) OR
 (a.kind='recover' AND i.network='BEP20' AND e.status='unassigned' AND e.order_id IS NULL
 AND e.final_micros=a.amount AND EXISTS(SELECT 1 FROM scan_progress s WHERE s.network=e.network
 AND s.address=e.address AND s.token=e.token AND s.height>=e.block_height)
 AND NOT EXISTS(SELECT 1 FROM deposit_actions d WHERE d.network=i.network AND d.tx=i.tx AND d.event_index=i.idx AND d.state<>'rejected')
 AND NOT EXISTS(SELECT 1 FROM payout_links l WHERE l.network=i.network AND l.tx=i.tx)
 AND NOT EXISTS(SELECT 1 FROM s2_proofs b JOIN s2_signoffs s ON s.adjustment=b.adjustment
 WHERE b.event=p.event AND b.adjustment<>a.id AND s.verdict='approve')));
CREATE TRIGGER s2_proof_validate AFTER INSERT ON s2_proofs
 WHEN NOT EXISTS(SELECT 1 FROM s2_proof_check WHERE adjustment=NEW.adjustment)
 OR EXISTS(SELECT 1 FROM s2_signoffs WHERE adjustment=NEW.adjustment)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_proof_approve BEFORE INSERT ON s2_signoffs
 WHEN NEW.verdict='approve' AND EXISTS(SELECT 1 FROM s2_adjustments WHERE id=NEW.adjustment AND kind<>'redeliver')
 AND NOT EXISTS(SELECT 1 FROM s2_proof_check WHERE adjustment=NEW.adjustment)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_recovered_deposit BEFORE INSERT ON deposit_actions
 WHEN EXISTS(SELECT 1 FROM s2_event_ids i JOIN s2_proofs p ON i.id=p.event JOIN s2_signoffs s ON s.adjustment=p.adjustment
 WHERE s.verdict='approve' AND i.network=NEW.network AND i.tx=NEW.tx AND i.idx=NEW.event_index)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;

CREATE TABLE s2_forks(id INTEGER PRIMARY KEY,height INTEGER NOT NULL,expected TEXT NOT NULL,observed TEXT NOT NULL,
 created INTEGER NOT NULL DEFAULT(unixepoch()),cleared INTEGER);
CREATE UNIQUE INDEX s2_one_fork ON s2_forks((1)) WHERE cleared IS NULL;
CREATE TABLE s2_fork_requests(id INTEGER PRIMARY KEY,incident INTEGER NOT NULL REFERENCES s2_forks(id),
 revision INTEGER NOT NULL,maker INTEGER NOT NULL REFERENCES admins(id),note TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE TABLE s2_fork_votes(request INTEGER PRIMARY KEY REFERENCES s2_fork_requests(id),
 reviewer INTEGER NOT NULL REFERENCES admins(id),verdict TEXT NOT NULL CHECK(verdict IN ('approve','reject')),
 note TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE VIEW s2_fork_pending AS SELECT q.* FROM s2_fork_requests q JOIN s2_forks f ON f.id=q.incident
 JOIN launch_current l ON l.revision=q.revision WHERE f.cleared IS NULL AND q.created>unixepoch()-1800
 AND NOT EXISTS(SELECT 1 FROM s2_fork_votes WHERE request=q.id)
 AND q.id=(SELECT max(id) FROM s2_fork_requests WHERE incident=q.incident);
CREATE TRIGGER s2_fork_review BEFORE INSERT ON s2_fork_votes WHEN NOT EXISTS(
 SELECT 1 FROM s2_fork_pending q JOIN admins a ON a.id=NEW.reviewer JOIN admin_roles r ON r.id=a.role_id
 JOIN admins m ON m.id=q.maker AND m.enabled=1 AND m.role_id=1
 WHERE q.id=NEW.request AND q.maker<>a.id AND a.role_id<>1 AND a.enabled=1
 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='launch.review')
 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='finance.read'))
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE VIEW s2_fork_ready AS SELECT q.incident FROM s2_fork_requests q JOIN s2_fork_votes v ON v.request=q.id
 JOIN launch_current l ON l.revision=q.revision JOIN admins a ON a.id=v.reviewer AND a.enabled=1 AND a.role_id<>1
 JOIN admin_roles r ON r.id=a.role_id JOIN admins m ON m.id=q.maker AND m.enabled=1 AND m.role_id=1
 WHERE v.verdict='approve' AND q.created>unixepoch()-1800 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='launch.review')
 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='finance.read')
 AND q.id=(SELECT max(id) FROM s2_fork_requests WHERE incident=q.incident)
 AND NOT EXISTS(SELECT 1 FROM s2_balances WHERE mismatch=1) AND NOT EXISTS(SELECT 1 FROM s2_inflight);
CREATE TRIGGER s2_fork_lock BEFORE UPDATE ON s2_forks WHEN OLD.cleared IS NOT NULL OR NEW.cleared IS NULL
 OR OLD.height<>NEW.height OR OLD.expected<>NEW.expected OR OLD.observed<>NEW.observed OR OLD.id<>NEW.id OR OLD.created<>NEW.created
 OR OLD.id NOT IN (SELECT incident FROM s2_fork_ready)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_fork_keep BEFORE DELETE ON s2_forks BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_proofs_UPDATE BEFORE UPDATE ON s2_proofs BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_proofs_DELETE BEFORE DELETE ON s2_proofs BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_fork_requests_UPDATE BEFORE UPDATE ON s2_fork_requests BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_fork_requests_DELETE BEFORE DELETE ON s2_fork_requests BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_fork_votes_UPDATE BEFORE UPDATE ON s2_fork_votes BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_fork_votes_DELETE BEFORE DELETE ON s2_fork_votes BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_stop_fork_orders BEFORE INSERT ON orders WHEN EXISTS(SELECT 1 FROM s2_forks WHERE cleared IS NULL) BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_stop_fork_withdrawals BEFORE INSERT ON withdrawals WHEN EXISTS(SELECT 1 FROM s2_forks WHERE cleared IS NULL) BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_fork_payout BEFORE UPDATE OF status ON withdrawals WHEN NEW.status='processing'
 AND EXISTS(SELECT 1 FROM s2_forks WHERE cleared IS NULL) BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_fork_refund BEFORE UPDATE OF state ON deposit_actions WHEN NEW.state='processing'
 AND EXISTS(SELECT 1 FROM s2_forks WHERE cleared IS NULL) BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_fork_settlement BEFORE INSERT ON settlements
 WHEN EXISTS(SELECT 1 FROM s2_forks WHERE cleared IS NULL) BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_fork_adjustment BEFORE INSERT ON s2_signoffs
 WHEN NEW.verdict='approve' AND EXISTS(SELECT 1 FROM s2_forks WHERE cleared IS NULL)
 AND EXISTS(SELECT 1 FROM s2_adjustments WHERE id=NEW.adjustment AND kind<>'redeliver')
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
-- Round 17
CREATE TABLE s2_install17(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install17 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE TABLE s2_terms(version INTEGER PRIMARY KEY,zh TEXT NOT NULL,en TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE TABLE s2_acceptances(account INTEGER NOT NULL REFERENCES users(id),version INTEGER NOT NULL REFERENCES s2_terms(version),
 locale TEXT NOT NULL CHECK(locale IN ('zh','en')),created INTEGER NOT NULL DEFAULT(unixepoch()),PRIMARY KEY(account,version));
CREATE VIEW s2_eligible AS SELECT m.id FROM launch_members m JOIN s2_acceptances a ON a.account=m.id
 WHERE a.version=(SELECT max(version) FROM s2_terms);
CREATE TRIGGER s2_terms_order BEFORE INSERT ON orders WHEN (SELECT stage FROM launch_current)='S2'
 AND (NEW.buyer NOT IN (SELECT id FROM s2_eligible) OR NEW.seller NOT IN (SELECT id FROM s2_eligible))
 BEGIN SELECT RAISE(ABORT,'launch_paused'); END;
CREATE TRIGGER s2_terms_withdraw BEFORE INSERT ON withdrawals WHEN (SELECT stage FROM launch_current)='S2'
 AND NEW.applicant NOT IN (SELECT id FROM s2_eligible)
 BEGIN SELECT RAISE(ABORT,'launch_paused'); END;
CREATE TRIGGER s2_terms_match BEFORE INSERT ON listing_matches WHEN (SELECT stage FROM launch_current)='S2'
 AND (NEW.matcher_id NOT IN (SELECT id FROM s2_eligible) OR
 (SELECT owner_id FROM listings WHERE id=NEW.listing_id) NOT IN (SELECT id FROM s2_eligible))
 BEGIN SELECT RAISE(ABORT,'launch_paused'); END;
CREATE TRIGGER s2_terms_invite BEFORE INSERT ON invitations WHEN (SELECT stage FROM launch_current)='S2'
 AND (NEW.buyer NOT IN (SELECT id FROM s2_eligible) OR NEW.seller NOT IN (SELECT id FROM s2_eligible))
 BEGIN SELECT RAISE(ABORT,'launch_paused'); END;
CREATE TRIGGER s2_terms_payment BEFORE UPDATE OF network,original_amount,starts_at ON orders
 WHEN (SELECT stage FROM launch_current)='S2' AND (NEW.buyer NOT IN (SELECT id FROM s2_eligible)
 OR NEW.seller NOT IN (SELECT id FROM s2_eligible)) BEGIN SELECT RAISE(ABORT,'launch_paused'); END;
CREATE TABLE s2_investigations(request INTEGER PRIMARY KEY REFERENCES s2_fork_requests(id),
 case_ref TEXT NOT NULL UNIQUE,created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE TABLE s2_reanchors(incident INTEGER PRIMARY KEY REFERENCES s2_forks(id),request INTEGER UNIQUE NOT NULL REFERENCES s2_investigations(request),
 height INTEGER NOT NULL,hash TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE VIEW s2_checkpoints AS SELECT a.height,coalesce((SELECT r.hash FROM s2_reanchors r WHERE r.height=a.height
 ORDER BY r.incident DESC LIMIT 1),a.hash) hash FROM s2_anchors a;
CREATE VIEW s2_fork_impact AS SELECT f.id,f.height,
 (SELECT count(*) FROM chain_events WHERE block_height>=f.height) deposits,
 (SELECT count(*) FROM s2_observed WHERE height>=f.height) observations,
 (SELECT count(*) FROM withdrawals WHERE confirmed_block>=f.height) withdrawals,
 (SELECT count(*) FROM s2_inflight) pending FROM s2_forks f WHERE f.cleared IS NULL;
CREATE TRIGGER s2_reanchor_guard BEFORE INSERT ON s2_reanchors WHEN NOT EXISTS(
 SELECT 1 FROM s2_fork_impact i JOIN s2_forks f ON f.id=i.id JOIN s2_fork_requests q ON q.incident=f.id
 JOIN s2_fork_votes v ON v.request=q.id AND v.verdict='approve'
 WHERE i.id=NEW.incident AND NEW.request=q.id AND NEW.height=f.height AND NEW.hash=f.observed
 AND q.id=(SELECT max(id) FROM s2_fork_requests WHERE incident=i.id)
 AND i.id IN (SELECT incident FROM s2_fork_ready) AND i.deposits+i.observations+i.withdrawals+i.pending=0
 AND NOT EXISTS(SELECT 1 FROM deposit_actions WHERE kind='refund' AND refund_tx IS NOT NULL)
 AND NOT EXISTS(SELECT 1 FROM payout_cases) AND NOT EXISTS(SELECT 1 FROM s2_anchors WHERE height>i.height))
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TABLE s2_duty(alert INTEGER NOT NULL REFERENCES s2_alerts(id),step TEXT NOT NULL CHECK(step IN ('escalate','ack','resolve')),
 actor INTEGER REFERENCES admins(id),note TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()),PRIMARY KEY(alert,step));
CREATE VIEW s2_duty_queue AS SELECT a.id,a.code,a.created,
 EXISTS(SELECT 1 FROM s2_duty WHERE alert=a.id AND step='ack') acknowledged,
 EXISTS(SELECT 1 FROM s2_duty WHERE alert=a.id AND step='escalate') escalated,
 EXISTS(SELECT 1 FROM s2_alerts b JOIN s2_outbox o ON o.alert=b.id WHERE b.id=(SELECT min(id) FROM s2_alerts
 WHERE code=a.code AND id>a.id AND active=0) AND o.accepted IS NOT NULL) recovered
 FROM s2_alerts a WHERE a.active=1 AND NOT EXISTS(SELECT 1 FROM s2_duty WHERE alert=a.id AND step='resolve');
CREATE TRIGGER s2_duty_guard BEFORE INSERT ON s2_duty WHEN NOT EXISTS(
 SELECT 1 FROM s2_duty_queue q WHERE q.id=NEW.alert AND
 ((NEW.step='escalate' AND NEW.actor IS NULL AND NEW.created>=q.created+900 AND q.acknowledged=0 AND q.recovered=0)
 OR (NEW.step='ack' AND NEW.actor IS NOT NULL)
 OR (NEW.step='resolve' AND q.recovered=1 AND EXISTS(SELECT 1 FROM s2_duty d WHERE d.alert=q.id AND d.step='ack' AND d.actor<>NEW.actor))))
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_terms_UPDATE BEFORE UPDATE ON s2_terms BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_terms_DELETE BEFORE DELETE ON s2_terms BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_acceptances_UPDATE BEFORE UPDATE ON s2_acceptances BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_acceptances_DELETE BEFORE DELETE ON s2_acceptances BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_investigations_UPDATE BEFORE UPDATE ON s2_investigations BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_investigations_DELETE BEFORE DELETE ON s2_investigations BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_reanchors_UPDATE BEFORE UPDATE ON s2_reanchors BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_reanchors_DELETE BEFORE DELETE ON s2_reanchors BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_duty_UPDATE BEFORE UPDATE ON s2_duty BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_duty_DELETE BEFORE DELETE ON s2_duty BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_terms_quote BEFORE UPDATE OF quote_cents,quote_usdt,confirmed_at ON listing_matches
 WHEN (SELECT stage FROM launch_current)='S2' AND (NEW.matcher_id NOT IN (SELECT id FROM s2_eligible)
 OR (SELECT owner_id FROM listings WHERE id=NEW.listing_id) NOT IN (SELECT id FROM s2_eligible))
 BEGIN SELECT RAISE(ABORT,'launch_paused'); END;
CREATE TRIGGER s2_terms_version BEFORE INSERT ON s2_terms WHEN NEW.version<>coalesce((SELECT max(version) FROM s2_terms),0)+1
 OR length(trim(NEW.zh)) NOT BETWEEN 1 AND 4000 OR length(trim(NEW.en)) NOT BETWEEN 1 AND 4000
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_fork_investigation BEFORE INSERT ON s2_investigations
 WHEN NOT EXISTS(SELECT 1 FROM s2_fork_pending WHERE id=NEW.request)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
-- Round 18
CREATE TABLE s2_install18(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install18 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');

CREATE TABLE s2_consent_log(
 id INTEGER PRIMARY KEY,account INTEGER NOT NULL REFERENCES users(id),version INTEGER NOT NULL REFERENCES s2_terms(version),
 step TEXT NOT NULL CHECK(step IN ('withdraw','apply','approve','reject')),
 locale TEXT NOT NULL,actor INTEGER REFERENCES admins(id),note TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()),
 CHECK((actor IS NULL)=(step IN ('withdraw','apply')))
);
CREATE INDEX s2_consent_account ON s2_consent_log(account,id);
CREATE VIEW s2_consent_state AS SELECT m.id,t.version,coalesce(l.id,0) revision,
 CASE WHEN l.step='apply' AND l.version=t.version THEN 'pending'
 WHEN l.step IN ('apply','withdraw','reject') THEN 'blocked'
 WHEN a.account IS NOT NULL OR (l.step='approve' AND l.version=t.version) THEN 'active'
 ELSE 'new' END state
 FROM launch_members m JOIN s2_terms t ON t.version=(SELECT max(version) FROM s2_terms)
 LEFT JOIN s2_acceptances a ON a.account=m.id AND a.version=t.version
 LEFT JOIN s2_consent_log l ON l.id=(SELECT max(id) FROM s2_consent_log WHERE account=m.id);
DROP VIEW s2_eligible;
CREATE VIEW s2_eligible AS SELECT id FROM s2_consent_state WHERE state='active';
CREATE VIEW s2_consent_audit AS SELECT account,version,'accept' step,locale,NULL actor,created,0 revision FROM s2_acceptances
 UNION ALL SELECT account,version,step,locale,actor,created,id FROM s2_consent_log;

CREATE VIEW s2_transfer_exceptions AS
 SELECT 'deposit' kind,f.id incident,i.id target,e.block_height height,e.final_micros micros,e.tx,e.status state,0 overdue,NULL started
 FROM s2_forks f JOIN chain_events e ON e.block_height>=f.height JOIN s2_event_ids i
 ON i.network=e.network AND i.tx=e.tx AND i.idx=e.event_index WHERE f.cleared IS NULL
 UNION ALL SELECT 'payout',f.id,w.id,w.confirmed_block,w.amount-w.fee,w.tx,w.status,0,NULL
 FROM s2_forks f JOIN withdrawals w ON w.confirmed_block>=f.height WHERE f.cleared IS NULL
 UNION ALL SELECT 'returned',f.id,d.id,d.confirmed_block,d.micros,d.refund_tx,d.state,0,NULL
 FROM s2_forks f JOIN deposit_actions d ON d.confirmed_block>=f.height WHERE f.cleared IS NULL
 UNION ALL SELECT i.kind,0,i.id,NULL,coalesce(w.amount-w.fee,d.micros),coalesce(w.tx,d.refund_tx),i.state,
 i.started IS NULL OR i.started<=unixepoch()-1800,i.started FROM s2_inflight i
 LEFT JOIN withdrawals w ON i.kind='withdrawal' AND w.id=i.id LEFT JOIN deposit_actions d ON i.kind='refund' AND d.id=i.id;
CREATE VIEW s2_exception_queue AS SELECT *,json_array(kind,incident,target,height,micros,tx,state,started) snapshot,
 coalesce(tx,'')='' missing FROM s2_transfer_exceptions;
CREATE TABLE s2_findings(id INTEGER PRIMARY KEY,snapshot TEXT NOT NULL,observed INTEGER NOT NULL CHECK(observed>=0),
 maker INTEGER NOT NULL REFERENCES admins(id),reference TEXT NOT NULL UNIQUE,note TEXT NOT NULL,created INTEGER DEFAULT(unixepoch()));
CREATE TABLE s2_findings_review(finding INTEGER PRIMARY KEY REFERENCES s2_findings(id),reviewer INTEGER NOT NULL REFERENCES admins(id),
 verdict TEXT NOT NULL CHECK(verdict IN ('approve','reject')),note TEXT NOT NULL,created INTEGER DEFAULT(unixepoch()));
CREATE TRIGGER s2_finding_check BEFORE INSERT ON s2_findings_review WHEN NOT EXISTS(
 SELECT 1 FROM s2_findings a JOIN s2_exception_queue q ON q.snapshot=a.snapshot
 WHERE a.id=NEW.finding AND a.maker<>NEW.reviewer) BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE VIEW s2_findings_audit AS SELECT a.*,a.observed-json_extract(snapshot,'$[4]') difference,
 NOT EXISTS(SELECT 1 FROM s2_exception_queue q WHERE q.snapshot=a.snapshot) stale,
 r.reviewer,r.verdict,r.note review_note,r.created reviewed FROM s2_findings a LEFT JOIN s2_findings_review r ON a.id=r.finding;

CREATE TABLE s2_assignment(alert INTEGER PRIMARY KEY REFERENCES s2_alerts(id),dispatcher INTEGER NOT NULL REFERENCES admins(id),
 assignee INTEGER NOT NULL REFERENCES admins(id),note TEXT NOT NULL,created INTEGER DEFAULT(unixepoch()));
CREATE TRIGGER s2_assigned_ack BEFORE INSERT ON s2_duty WHEN NEW.step='ack' AND EXISTS(
 SELECT 1 FROM s2_assignment WHERE alert=NEW.alert AND assignee<>NEW.actor) BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TABLE s2_attempt_log(id INTEGER PRIMARY KEY,alert INTEGER NOT NULL REFERENCES s2_alerts(id),attempt INTEGER NOT NULL,
 outcome TEXT NOT NULL,replay INTEGER REFERENCES s2_replays(id),created INTEGER NOT NULL);
CREATE TRIGGER s2_attempt_record AFTER UPDATE ON s2_outbox WHEN OLD.lease IS NOT NULL AND NEW.lease IS NULL AND NEW.attempts>0 BEGIN
 INSERT INTO s2_attempt_log(alert,attempt,outcome,replay,created) VALUES(NEW.alert,NEW.attempts,
 CASE WHEN NEW.accepted IS NOT NULL THEN 'accepted' WHEN NEW.failed IS NOT NULL THEN 'failed' ELSE 'retry' END,
 (SELECT max(id) FROM s2_replays WHERE alert=NEW.alert),OLD.due-60);
END;
CREATE VIEW s2_warranty_archive AS SELECT d.id,d.order_id,d.cycle,f.posted,f.posted+f.warranty_seconds expires,
 d.opened,d.decision,d.decided,s.slot,s.hash,s.bytes,s.created sealed
 FROM disputes d JOIN fulfillment f ON f.id=d.order_id LEFT JOIN s2_seals s ON s.batch=d.upload_batch AND s.order_id=d.order_id AND s.cycle=d.cycle
 WHERE d.phase='warranty';
CREATE TRIGGER s2_consent_log_UPDATE BEFORE UPDATE ON s2_consent_log BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_consent_log_DELETE BEFORE DELETE ON s2_consent_log BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_findings_UPDATE BEFORE UPDATE ON s2_findings BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_findings_DELETE BEFORE DELETE ON s2_findings BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_findings_review_UPDATE BEFORE UPDATE ON s2_findings_review BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_findings_review_DELETE BEFORE DELETE ON s2_findings_review BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_assignment_UPDATE BEFORE UPDATE ON s2_assignment BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_assignment_DELETE BEFORE DELETE ON s2_assignment BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_attempt_log_UPDATE BEFORE UPDATE ON s2_attempt_log BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_attempt_log_DELETE BEFORE DELETE ON s2_attempt_log BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
-- Round 19
CREATE TABLE s2_install19(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install19 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE TABLE s2_access_events(id INTEGER PRIMARY KEY,account INTEGER NOT NULL REFERENCES users(id),
 step TEXT NOT NULL CHECK(step IN ('pause','request','restore','reject')),actor INTEGER NOT NULL REFERENCES admins(id),
 version INTEGER NOT NULL,expires INTEGER,note TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE INDEX s2_access_latest ON s2_access_events(account,id);
CREATE VIEW s2_access_state AS SELECT c.id,c.version,c.state consent,coalesce(e.id,0) revision,e.actor,e.expires,
 CASE WHEN e.step='request' AND e.version=c.version THEN 'pending'
 WHEN e.step IN ('pause','request','reject') THEN 'paused'
 WHEN e.step='restore' AND (e.expires IS NULL OR e.expires<=unixepoch()) THEN 'expired'
 ELSE 'active' END state FROM s2_consent_state c LEFT JOIN s2_access_events e
 ON e.id=(SELECT max(id) FROM s2_access_events WHERE account=c.id);
DROP VIEW s2_eligible;
CREATE VIEW s2_eligible AS SELECT id FROM s2_access_state WHERE consent='active' AND state='active';
CREATE TABLE s2_handovers(id INTEGER PRIMARY KEY,finding INTEGER NOT NULL REFERENCES s2_findings(id),
 actor INTEGER NOT NULL REFERENCES admins(id),assignee INTEGER NOT NULL REFERENCES admins(id),note TEXT NOT NULL,
 created INTEGER NOT NULL DEFAULT(unixepoch()),CHECK(actor<>assignee));
CREATE VIEW s2_case_queue AS SELECT a.*,h.assignee,coalesce(h.id,0) revision,
 (SELECT min(created) FROM s2_findings WHERE snapshot=a.snapshot) opened
 FROM s2_findings_audit a LEFT JOIN s2_handovers h ON h.id=(SELECT max(id) FROM s2_handovers WHERE finding=a.id)
 WHERE a.stale=0 AND a.verdict IS NOT 'approve' AND a.id=(SELECT max(id) FROM s2_findings WHERE snapshot=a.snapshot);
CREATE TRIGGER s2_handover_guard BEFORE INSERT ON s2_findings_review WHEN EXISTS(
 SELECT 1 FROM s2_case_queue WHERE id=NEW.finding AND assignee<>NEW.reviewer)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TABLE s2_case_escalations(snapshot TEXT PRIMARY KEY,first_finding INTEGER NOT NULL REFERENCES s2_findings(id),created INTEGER NOT NULL);
CREATE TABLE s2_imports(id INTEGER PRIMARY KEY,batch TEXT NOT NULL UNIQUE,source TEXT NOT NULL,
 checksum TEXT NOT NULL UNIQUE,payload TEXT NOT NULL,comparison TEXT NOT NULL,actor INTEGER NOT NULL REFERENCES admins(id),
 created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE TABLE s2_archives(id INTEGER PRIMARY KEY,report TEXT NOT NULL,payload TEXT NOT NULL,
 checksum TEXT NOT NULL,actor INTEGER NOT NULL REFERENCES admins(id),created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE TRIGGER s2_access_events_UPDATE BEFORE UPDATE ON s2_access_events BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_access_events_DELETE BEFORE DELETE ON s2_access_events BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_handovers_UPDATE BEFORE UPDATE ON s2_handovers BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_handovers_DELETE BEFORE DELETE ON s2_handovers BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_case_escalations_UPDATE BEFORE UPDATE ON s2_case_escalations BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_case_escalations_DELETE BEFORE DELETE ON s2_case_escalations BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_imports_UPDATE BEFORE UPDATE ON s2_imports BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_imports_DELETE BEFORE DELETE ON s2_imports BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_archives_UPDATE BEFORE UPDATE ON s2_archives BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_archives_DELETE BEFORE DELETE ON s2_archives BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE VIEW s2_watch_signals AS SELECT code FROM s2_signals
 UNION ALL SELECT 'fork_open' WHERE EXISTS(SELECT 1 FROM s2_forks WHERE cleared IS NULL)
 UNION ALL SELECT 'case_overdue' WHERE EXISTS(SELECT 1 FROM s2_case_queue JOIN s2_case_escalations USING(snapshot));
DROP VIEW s2_alert_changes;
CREATE VIEW s2_alert_changes AS SELECT code,1 active FROM s2_watch_signals
 WHERE code NOT IN (SELECT code FROM s2_alert_state WHERE active=1)
 UNION ALL SELECT code,0 FROM s2_alert_state WHERE active=1 AND code NOT IN (SELECT code FROM s2_watch_signals);
-- Round 20
CREATE TABLE s2_install20(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install20 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
DROP VIEW s2_access_state;
CREATE VIEW s2_access_state AS
 WITH current_access AS (
 SELECT c.id,c.version,c.state consent,coalesce(e.id,0) revision,e.actor,e.step,e.version approved_version,
 CASE WHEN e.id IS NULL THEN (SELECT min(created)+2592000 FROM s2_acceptances WHERE account=c.id)
 ELSE e.expires END expires,
 EXISTS(SELECT 1 FROM s2_balances b WHERE b.id=c.id AND b.mismatch=1) anomaly
 FROM s2_consent_state c LEFT JOIN s2_access_events e ON e.id=(SELECT max(id) FROM s2_access_events WHERE account=c.id))
 SELECT id,version,consent,revision,actor,expires,anomaly,
 CASE WHEN anomaly THEN 'frozen'
 WHEN step='request' AND approved_version=version THEN 'pending'
 WHEN step IN ('pause','request','reject') THEN 'paused'
 WHEN expires IS NULL OR expires<=unixepoch() THEN 'expired' ELSE 'active' END state
 FROM current_access;
CREATE TABLE s2_expiry_notices(account INTEGER NOT NULL REFERENCES users(id),revision INTEGER NOT NULL,
 expires INTEGER NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(account,revision));
CREATE TRIGGER s2_expiry_keep BEFORE DELETE ON s2_expiry_notices BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_expiry_lock BEFORE UPDATE ON s2_expiry_notices BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE VIEW s2_full_flow AS
 SELECT 'ledger' source,kind,ref,account,ts,delta,held,spent,fees,NULL tx,NULL status,NULL raw,NULL decimals FROM s2_entries
 UNION ALL SELECT 'chain',e.network,e.event_index,e.order_id,e.block_time,e.final_micros,0,0,0,e.tx,e.status,e.amount,e.decimals
 FROM chain_events e
 UNION ALL SELECT 'deposit',kind,id,beneficiary,requested,micros,0,0,0,refund_tx,state,NULL,NULL FROM deposit_actions
 UNION ALL SELECT 'withdrawal',network,id,applicant,created,amount,0,0,fee,tx,status,NULL,NULL FROM withdrawals;
-- Round 21
CREATE TABLE s2_install21(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install21 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE TRIGGER s2_warranty_open AFTER INSERT ON disputes WHEN NEW.phase='warranty' BEGIN
 INSERT INTO s2_mail(account,kind,ref,sequence)
 SELECT buyer,'warranty_open',id,NEW.id FROM orders WHERE id=NEW.order_id;
 INSERT INTO s2_mail(account,kind,ref,sequence)
 SELECT seller,'warranty_open',id,NEW.id FROM orders WHERE id=NEW.order_id;
END;
CREATE TRIGGER s2_warranty_closed AFTER UPDATE OF decision ON disputes
 WHEN NEW.phase='warranty' AND OLD.decision IS NULL AND NEW.decision='handled' BEGIN
 INSERT INTO s2_mail(account,kind,ref,sequence)
 SELECT buyer,'warranty_closed',id,NEW.id FROM orders WHERE id=NEW.order_id;
 INSERT INTO s2_mail(account,kind,ref,sequence)
 SELECT seller,'warranty_closed',id,NEW.id FROM orders WHERE id=NEW.order_id;
END;
CREATE VIEW s2_rollback_audit AS SELECT l.stage,l.revision,
 (SELECT count(*) FROM s2_delivery_state WHERE state<>'accepted') mail,
 (SELECT count(*) FROM s2_inflight) inflight,
 (SELECT count(*) FROM s2_unreplayed) unposted,
 (SELECT count(*) FROM s2_balances WHERE mismatch=1) drift,
 (SELECT count(*) FROM s2_forks WHERE cleared IS NULL) forks,
 (SELECT count(*) FROM disputes WHERE decision IS NULL) disputes,
 (SELECT count(*) FROM s2_exceptions) exceptions,
 (SELECT count(*) FROM s2_loss_ledger WHERE remaining>0) losses,
 (SELECT count(*) FROM withdrawals WHERE status IN ('pending','approved')) queued,
 (SELECT count(*) FROM deposit_actions WHERE state IN ('pending','approved')) deposits
 FROM launch_current l WHERE EXISTS(SELECT 1 FROM app_metadata WHERE key='environment' AND value='s2-isolated');
-- Round 22
CREATE TABLE s2_install22(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install22 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE TABLE s2_device_losses(epoch INTEGER PRIMARY KEY,keeper INTEGER NOT NULL REFERENCES admins(id),
 device TEXT NOT NULL UNIQUE,actor INTEGER NOT NULL REFERENCES admins(id),note TEXT NOT NULL,created INTEGER DEFAULT(unixepoch()));
CREATE TRIGGER s2_loss_device AFTER INSERT ON s2_device_losses BEGIN
 SELECT RAISE(ABORT,'candidate_denied') WHERE NOT EXISTS(
 SELECT 1 FROM s2_keepers WHERE epoch=NEW.epoch AND id=NEW.keeper AND device=NEW.device);
 INSERT INTO s2_roster_log(epoch,roster,actor,change,revoked,reason)
 SELECT epoch+1,roster,NEW.actor,'revoke',NEW.keeper,NEW.note FROM s2_roster_log WHERE epoch=NEW.epoch;
 DELETE FROM sessions WHERE kind='admin' AND actor=NEW.keeper;
END;
CREATE TRIGGER s2_device_block BEFORE INSERT ON s2_roster_log WHEN NEW.change='activate' AND EXISTS(
 SELECT 1 FROM s2_rosters r,json_each(r.members) j JOIN s2_device_losses d ON d.device=json_extract(j.value,'$.device')
 WHERE r.id=NEW.roster) BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;

CREATE TABLE s2_sources(id INTEGER PRIMARY KEY,day TEXT NOT NULL,version INTEGER NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('chain','book','business')),actor INTEGER NOT NULL REFERENCES admins(id),
 checksum TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()),UNIQUE(day,version,kind),UNIQUE(day,version,actor));
CREATE TABLE s2_invalid_sources(source INTEGER PRIMARY KEY REFERENCES s2_sources(id));
CREATE TRIGGER s2_source_change BEFORE UPDATE OF role_id,enabled ON admins
 WHEN NEW.role_id<>OLD.role_id OR NEW.enabled<>OLD.enabled BEGIN
 INSERT OR IGNORE INTO s2_invalid_sources SELECT id FROM s2_sources WHERE actor=OLD.id;
END;
CREATE TRIGGER s2_source_permissions BEFORE UPDATE OF permissions ON admin_roles WHEN OLD.permissions<>NEW.permissions BEGIN
 INSERT OR IGNORE INTO s2_invalid_sources SELECT s.id FROM s2_sources s JOIN admins a ON s.actor=a.id WHERE a.role_id=OLD.id;
END;
CREATE TRIGGER s2_invalid_sources_keep BEFORE DELETE ON s2_invalid_sources BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_invalid_sources_lock BEFORE UPDATE ON s2_invalid_sources BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE VIEW s2_auth_sources AS SELECT s.* FROM s2_sources s JOIN admins a ON s.actor=a.id JOIN admin_roles r ON r.id=a.role_id
 WHERE NOT EXISTS(SELECT 1 FROM s2_invalid_sources WHERE source=s.id) AND a.enabled=1 AND a.role_id<>1 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='s2.source.'||s.kind)
 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='finance.read')
 AND NOT EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value NOT IN ('finance.read','s2.source.'||s.kind));
CREATE TRIGGER s2_source_role AFTER INSERT ON s2_sources WHEN NOT EXISTS(SELECT 1 FROM s2_auth_sources WHERE id=NEW.id)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TABLE s2_daily_proofs(id INTEGER PRIMARY KEY,close_id INTEGER NOT NULL REFERENCES s2_closes(id),
 batch INTEGER NOT NULL,actor INTEGER NOT NULL REFERENCES admins(id),checksum TEXT NOT NULL,note TEXT NOT NULL,
 created INTEGER NOT NULL DEFAULT(unixepoch()),UNIQUE(close_id,batch));
CREATE VIEW s2_live_proofs AS SELECT p.*,c.day,c.version,c.reviewer FROM s2_daily_proofs p JOIN s2_cases c ON c.id=p.close_id
 WHERE c.state='closed' AND c.actor=p.actor AND p.checksum=json_extract(c.summary,'$.evidence')
 AND (SELECT count(*) FROM s2_auth_sources s WHERE s.day=c.day AND s.version=p.batch AND s.actor NOT IN (c.actor,c.reviewer))=3;
CREATE TRIGGER s2_daily_bind AFTER INSERT ON s2_daily_proofs WHEN NOT EXISTS(SELECT 1 FROM s2_live_proofs WHERE id=NEW.id)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;

CREATE TABLE s2_impact_plans(id INTEGER PRIMARY KEY,finding INTEGER NOT NULL REFERENCES s2_findings(id),
 maker INTEGER NOT NULL REFERENCES admins(id),reference TEXT NOT NULL UNIQUE,remedy TEXT NOT NULL,
 note TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()),revision INTEGER NOT NULL,generation INTEGER NOT NULL);
CREATE VIEW s2_live_plans AS SELECT p.*,a.difference,q.kind,q.incident,q.target,q.micros,
 CASE WHEN a.difference=0 THEN 'matched' WHEN a.difference<0 THEN 'shortfall' ELSE 'excess' END impact
 FROM s2_impact_plans p JOIN s2_findings_audit a ON p.finding=a.id JOIN s2_exception_queue q ON q.snapshot=a.snapshot
 JOIN launch_current l ON p.revision=l.revision
 WHERE q.incident>0 AND a.verdict='approve' AND a.maker=p.maker AND p.generation=coalesce((SELECT rev FROM s2_generation),0)
 AND p.remedy=CASE WHEN a.difference=0 THEN 'verify' WHEN a.difference<0 THEN 'recover' ELSE 'trace' END;
CREATE TRIGGER s2_plan_bind AFTER INSERT ON s2_impact_plans WHEN NOT EXISTS(SELECT 1 FROM s2_live_plans WHERE id=NEW.id)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TABLE s2_evidence_votes(id INTEGER PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('daily','impact')),
 target INTEGER NOT NULL,reviewer INTEGER NOT NULL REFERENCES admins(id),verdict TEXT NOT NULL CHECK(verdict IN ('approve','reject')),
 note TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()),UNIQUE(kind,target));
CREATE TRIGGER s2_evidence_guard BEFORE INSERT ON s2_evidence_votes BEGIN
 SELECT RAISE(ABORT,'candidate_denied') WHERE NOT EXISTS(
 SELECT 1 FROM admins a JOIN admin_roles r ON a.role_id=r.id WHERE a.id=NEW.reviewer AND a.enabled=1 AND a.role_id<>1
 AND EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value='launch.review')
 AND NOT EXISTS(SELECT 1 FROM json_each(r.permissions) WHERE value IN ('withdrawals.manage','s2.custody'))
 AND ((NEW.kind='daily' AND EXISTS(SELECT 1 FROM s2_live_proofs p JOIN admins m ON p.actor=m.id
 WHERE p.id=NEW.target AND p.reviewer=a.id AND p.actor<>a.id AND m.enabled=1 AND m.role_id=1
 AND p.created BETWEEN unixepoch()-1799 AND unixepoch()))
 OR (NEW.kind='impact' AND EXISTS(SELECT 1 FROM s2_live_plans p JOIN admins m ON p.maker=m.id
 WHERE p.id=NEW.target AND p.maker<>a.id AND m.enabled=1 AND m.role_id=1
 AND p.created BETWEEN unixepoch()-1799 AND unixepoch()))));
END;
CREATE VIEW s2_impact_status AS SELECT p.id,p.reference,p.finding,p.remedy,l.incident,l.impact,l.difference,
 v.verdict,l.id IS NULL stale,(SELECT count(*) FROM s2_inflight) inflight,
 (SELECT count(*) FROM s2_balances WHERE mismatch=1) drift,
 (SELECT count(*) FROM s2_unreplayed) unposted,
 (SELECT count(*) FROM s2_forks WHERE cleared IS NULL) forks,
 0 automatic_release FROM s2_impact_plans p LEFT JOIN s2_live_plans l ON p.id=l.id
 LEFT JOIN s2_evidence_votes v ON v.kind='impact' AND v.target=p.id;
CREATE TRIGGER s2_device_losses_UPDATE BEFORE UPDATE ON s2_device_losses BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_device_losses_DELETE BEFORE DELETE ON s2_device_losses BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_sources_UPDATE BEFORE UPDATE ON s2_sources BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_sources_DELETE BEFORE DELETE ON s2_sources BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_daily_proofs_UPDATE BEFORE UPDATE ON s2_daily_proofs BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_daily_proofs_DELETE BEFORE DELETE ON s2_daily_proofs BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_impact_plans_UPDATE BEFORE UPDATE ON s2_impact_plans BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_impact_plans_DELETE BEFORE DELETE ON s2_impact_plans BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_evidence_votes_UPDATE BEFORE UPDATE ON s2_evidence_votes BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_evidence_votes_DELETE BEFORE DELETE ON s2_evidence_votes BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_impact_chain_INSERT AFTER INSERT ON chain_events WHEN EXISTS(SELECT 1 FROM s2_forks WHERE cleared IS NULL) BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_impact_chain_UPDATE AFTER UPDATE ON chain_events WHEN EXISTS(SELECT 1 FROM s2_forks WHERE cleared IS NULL) BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
CREATE TRIGGER s2_impact_chain_DELETE AFTER DELETE ON chain_events WHEN EXISTS(SELECT 1 FROM s2_forks WHERE cleared IS NULL) BEGIN
 INSERT INTO s2_generation VALUES(1,1) ON CONFLICT(id) DO UPDATE SET rev=rev+1;
END;
-- Round 23
CREATE TABLE s2_install23(marker TEXT NOT NULL CHECK(marker='s2-isolated'));
INSERT INTO s2_install23 SELECT coalesce((SELECT value FROM app_metadata WHERE key='environment'),'');
CREATE INDEX s2_findings_snapshot ON s2_findings(snapshot,id);
CREATE INDEX s2_handovers_latest ON s2_handovers(finding,id);
CREATE INDEX s2_sources_actor ON s2_sources(actor,id);
CREATE INDEX s2_plan_finding ON s2_impact_plans(finding,created);
CREATE INDEX s2_attempt_history ON s2_attempt_log(alert,id);
CREATE INDEX s2_replay_history ON s2_replays(alert,id);
CREATE VIEW s2_proof_status AS SELECT p.*,d.day,r.reviewer,v.verdict,
 CASE WHEN l.id IS NULL THEN 'stale'
      WHEN v.id IS NOT NULL THEN v.verdict
      WHEN p.created NOT BETWEEN unixepoch()-1799 AND unixepoch() THEN 'expired'
      ELSE 'pending' END state
 FROM s2_daily_proofs p JOIN s2_closes d ON d.id=p.close_id
 JOIN s2_reviews r ON r.close_id=p.close_id
 LEFT JOIN s2_live_proofs l ON l.id=p.id LEFT JOIN s2_evidence_votes v ON v.kind='daily' AND v.target=p.id;
-- New spending authority must reflect current eligibility. Historical receipt transitions remain available.
CREATE TRIGGER s2_approval_access BEFORE UPDATE OF status ON withdrawals
 WHEN OLD.status<>NEW.status AND NEW.status IN ('approved','processing')
 AND EXISTS(SELECT 1 FROM launch_current WHERE stage='S2')
 AND NOT EXISTS(SELECT 1 FROM s2_eligible WHERE id=NEW.applicant)
 BEGIN SELECT RAISE(ABORT,'payout_hold'); END;
CREATE TRIGGER s2_retry_access BEFORE UPDATE OF decision ON payout_cases
 WHEN NEW.decision='approve' AND NEW.resolution IN ('retry','supplement')
 AND NOT EXISTS(SELECT 1 FROM withdrawals w JOIN s2_eligible e ON e.id=w.applicant WHERE w.id=NEW.withdrawal)
 BEGIN SELECT RAISE(ABORT,'candidate_denied'); END;
CREATE TRIGGER s2_attest_access BEFORE INSERT ON s2_votes
 WHEN NEW.kind='withdrawal' AND NOT EXISTS(
 SELECT 1 FROM withdrawals w JOIN s2_eligible e ON e.id=w.applicant WHERE w.id=NEW.task)
 BEGIN SELECT RAISE(ABORT,'custody_conflict'); END;
CREATE TRIGGER s2_refresh_access AFTER INSERT ON s2_access_events BEGIN
 INSERT INTO s2_task_edits(kind,task) SELECT 'withdrawal',id FROM withdrawals WHERE applicant=NEW.account AND status='approved';
END;
CREATE TRIGGER s2_refresh_consent AFTER INSERT ON s2_consent_log BEGIN
 INSERT INTO s2_task_edits(kind,task) SELECT 'withdrawal',id FROM withdrawals WHERE applicant=NEW.account AND status='approved';
END;
CREATE TRIGGER s2_refresh_terms AFTER INSERT ON s2_terms BEGIN
 INSERT INTO s2_task_edits(kind,task) SELECT 'withdrawal',id FROM withdrawals WHERE status='approved';
END;

ALTER TABLE withdrawals ADD COLUMN attempt INTEGER NOT NULL DEFAULT 1;
ALTER TABLE withdrawals ADD COLUMN delivered INTEGER NOT NULL DEFAULT 0 CHECK(delivered>=0 AND delivered<amount-fee);
ALTER TABLE withdrawals ADD COLUMN actual_recipient TEXT;
ALTER TABLE withdrawals ADD COLUMN actual_micros INTEGER;
ALTER TABLE withdrawals ADD COLUMN transfer_index INTEGER;
-- The original request and its one hold stay in withdrawals. Each approved
-- recovery preserves the preceding attempt before advancing the state.
CREATE TABLE payout_cases (
 id INTEGER PRIMARY KEY, withdrawal INTEGER NOT NULL REFERENCES withdrawals(id),
 attempt INTEGER NOT NULL, network TEXT NOT NULL, tx TEXT NOT NULL, block INTEGER,
 sender TEXT, recipient TEXT, micros INTEGER, event_index INTEGER,
 handler INTEGER NOT NULL REFERENCES admins(id), started INTEGER NOT NULL,
 expected INTEGER NOT NULL, kind TEXT NOT NULL, resolution TEXT NOT NULL
   CHECK(resolution IN ('retry','supplement','excess','replace')),
 replacement TEXT, evidence TEXT NOT NULL, reviewer INTEGER NOT NULL REFERENCES admins(id),
 requested INTEGER NOT NULL DEFAULT (unixepoch()), decision TEXT CHECK(decision IN ('approve','reject')),
 approver INTEGER REFERENCES admins(id), explanation TEXT, decided INTEGER,
 CHECK(reviewer<>handler AND (approver IS NULL OR (approver<>reviewer AND approver<>handler))),
 CHECK((resolution='replace')=(replacement IS NOT NULL))
);
CREATE UNIQUE INDEX payout_case_active ON payout_cases(withdrawal,attempt) WHERE decision IS NULL OR decision='approve';
CREATE UNIQUE INDEX payout_archive_hash ON payout_cases(network,tx) WHERE decision='approve';
CREATE INDEX payout_case_history ON payout_cases(withdrawal,id);
CREATE INDEX payout_case_pending ON payout_cases(network,replacement) WHERE decision IS NULL;

-- Fence both the current hash and every archived hash against ordinary
-- credit assignment. An incorrect-hash correction does not assert ownership.
CREATE VIEW payout_links AS
 SELECT network,tx,id withdrawal,0 recovered FROM withdrawals WHERE tx IS NOT NULL AND status IN ('broadcast','checking')
 UNION ALL SELECT network,tx,withdrawal,kind='returned' AND resolution='retry'
 FROM payout_cases WHERE decision='approve' AND resolution<>'replace';
CREATE VIEW payout_return_events AS
 SELECT e.network,e.tx,e.event_index,e.rowid ref,w.id withdrawal
 FROM withdrawals w JOIN chain_events e ON w.network=e.network AND w.tx=e.tx
 WHERE e.token=w.token AND e.address=w.actual_recipient AND e.event_index=w.transfer_index
 AND e.final_micros=w.actual_micros AND e.block_height=w.confirmed_block
 AND e.status='unassigned' AND e.order_id IS NULL
 AND NOT EXISTS(SELECT 1 FROM payment_corrections c WHERE c.network=e.network AND c.tx=e.tx)
 AND NOT EXISTS(SELECT 1 FROM payment_reviews r WHERE r.network=e.network AND r.tx=e.tx);

CREATE TRIGGER payout_case_request AFTER INSERT ON payout_cases BEGIN
 INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username)
 SELECT NEW.requested,'payout.request','withdrawal '||NEW.withdrawal||' case '||NEW.id,id,username FROM admins WHERE id=NEW.reviewer;
END;
CREATE TRIGGER payout_case_decide AFTER UPDATE OF decision ON payout_cases
WHEN OLD.decision IS NULL AND NEW.decision IS NOT NULL BEGIN
 INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username)
 SELECT NEW.decided,'payout.'||NEW.decision,'withdrawal '||NEW.withdrawal||' case '||NEW.id,id,username FROM admins WHERE id=NEW.approver;
END;
CREATE TRIGGER payout_case_apply AFTER UPDATE OF decision ON payout_cases
WHEN OLD.decision IS NULL AND NEW.decision='approve' BEGIN
 UPDATE withdrawals SET
   attempt=attempt+1,updated=NEW.decided,operator=NEW.approver,checked=0,
   status=CASE NEW.resolution WHEN 'excess' THEN 'paid' WHEN 'replace' THEN 'broadcast' ELSE 'approved' END,
   note=CASE NEW.resolution WHEN 'excess' THEN 'excess_reviewed' WHEN 'replace' THEN 'corrected' ELSE 'retry_approved' END,
   delivered=delivered+CASE WHEN NEW.resolution='supplement' THEN NEW.micros ELSE 0 END,
   handler=CASE WHEN NEW.resolution IN ('retry','supplement') THEN NULL ELSE handler END,
   started=CASE WHEN NEW.resolution IN ('retry','supplement') THEN NULL ELSE started END,
   suggested=CASE WHEN NEW.resolution IN ('retry','supplement') THEN NULL ELSE suggested END,
   tx=CASE NEW.resolution WHEN 'excess' THEN tx ELSE NEW.replacement END,
   actual_sender=CASE WHEN NEW.resolution='excess' THEN actual_sender END,
   actual_recipient=CASE WHEN NEW.resolution='excess' THEN actual_recipient END,
   confirmed_block=CASE WHEN NEW.resolution='excess' THEN confirmed_block END,
   actual_micros=CASE WHEN NEW.resolution='excess' THEN actual_micros END,
   transfer_index=CASE WHEN NEW.resolution='excess' THEN transfer_index END,
   verified_wallet=CASE WHEN NEW.resolution='excess' THEN verified_wallet END
 WHERE id=NEW.withdrawal AND status='checking' AND tx=NEW.tx AND attempt=NEW.attempt
   AND note=NEW.kind AND handler=NEW.handler AND amount-fee-delivered=NEW.expected
   AND (NEW.resolution<>'supplement' OR (actual_recipient=recipient AND NEW.micros>0 AND NEW.micros<NEW.expected))
   AND (NEW.resolution<>'excess' OR (actual_recipient=recipient AND NEW.micros>NEW.expected))
   AND (NEW.resolution<>'retry' OR NEW.kind IN ('returned','external','failed'));
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'stale payout exception') END;
END;
-- Enforce the same exclusion for database consumers of the eligibility view.
DROP VIEW correctable;
CREATE VIEW correctable AS
SELECT e.network,e.tx,e.event_index,e.status,o.id target
FROM chain_events e JOIN orders o ON o.network=e.network AND o.address=e.address AND o.token=e.token
 AND e.final_micros=o.payable_amount
WHERE e.status IN ('late','early','unassigned') AND (e.order_id IS NULL OR e.order_id=o.id)
 AND o.state='pay' AND o.paid_at IS NULL
 AND NOT EXISTS (SELECT 1 FROM listing_matches m WHERE m.id=o.match_id AND
   (m.payment_evidence_at IS NOT NULL OR m.paid_at IS NOT NULL OR m.cancelled_at IS NOT NULL OR m.expired_at IS NOT NULL))
 AND NOT EXISTS (SELECT 1 FROM chain_events x WHERE x.order_id=o.id AND x.rowid<>e.rowid)
 AND NOT EXISTS (SELECT 1 FROM payout_links l WHERE l.network=e.network AND l.tx=e.tx);
INSERT INTO app_metadata(key,value) VALUES('recovery_version','18');

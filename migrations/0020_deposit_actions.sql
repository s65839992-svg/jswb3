-- Event identities survive rowid changes. Rejected requests remain in the audit trail.
CREATE TABLE deposit_actions(
 id INTEGER PRIMARY KEY,
 network TEXT NOT NULL, tx TEXT NOT NULL, event_index INTEGER NOT NULL,
 token TEXT NOT NULL, destination TEXT NOT NULL, source TEXT NOT NULL,
 height INTEGER NOT NULL, micros INTEGER NOT NULL CHECK(micros>0),
 kind TEXT NOT NULL CHECK(kind IN ('credit','refund')),
 beneficiary INTEGER REFERENCES users(id),
 applicant INTEGER NOT NULL REFERENCES admins(id), evidence TEXT NOT NULL,
 requested INTEGER NOT NULL DEFAULT (unixepoch()),
 state TEXT NOT NULL CHECK(state IN ('pending','rejected','credited','approved','processing','broadcast','checking','refunded')),
 approver INTEGER REFERENCES admins(id), decision TEXT, decided INTEGER,
 handler INTEGER REFERENCES admins(id), started INTEGER, refund_tx TEXT, checked INTEGER NOT NULL DEFAULT 0,
 actual_sender TEXT, confirmed_block INTEGER, posted INTEGER, issue TEXT,
 FOREIGN KEY(network,tx,event_index) REFERENCES chain_events(network,tx,event_index),
 CHECK((kind='credit')=(beneficiary IS NOT NULL)),
 CHECK(state IN ('pending','rejected') OR (kind='credit')=(state='credited')),
 CHECK(approver IS NULL OR approver<>applicant),
 CHECK(handler IS NULL OR (handler<>applicant AND handler<>approver)),
 CHECK((posted IS NOT NULL)=(state IN ('credited','refunded'))),
 CHECK(state<>'refunded' OR (confirmed_block IS NOT NULL AND refund_tx IS NOT NULL AND actual_sender IS NOT NULL)),
 UNIQUE(network,refund_tx)
);
CREATE UNIQUE INDEX deposit_once ON deposit_actions(network,tx,event_index) WHERE state<>'rejected';
CREATE INDEX deposit_queue ON deposit_actions(state,checked);
CREATE INDEX deposit_beneficiary ON deposit_actions(beneficiary,posted);
CREATE VIEW disposable_deposits AS
 SELECT e.rowid ref,e.* FROM chain_events e JOIN payment_reviews r USING(network,tx,event_index)
 WHERE e.status IN ('unassigned','duplicate','early','late') AND e.final_micros BETWEEN 1 AND 9007199254740991
 AND e.decimals BETWEEN 6 AND 36
 AND NOT EXISTS(SELECT 1 FROM payout_links l WHERE l.network=e.network AND l.tx=e.tx)
 AND NOT EXISTS(SELECT 1 FROM withdrawals w WHERE w.network=e.network AND w.tx=e.tx)
 AND NOT EXISTS(SELECT 1 FROM payout_cases p WHERE p.network=e.network AND (p.tx=e.tx OR p.replacement=e.tx))
 AND NOT EXISTS(SELECT 1 FROM deposit_actions d WHERE d.network=e.network AND d.refund_tx=e.tx)
 AND NOT EXISTS(SELECT 1 FROM payment_corrections c WHERE c.network=e.network AND c.tx=e.tx AND c.event_index=e.event_index);
CREATE TRIGGER deposit_request_log AFTER INSERT ON deposit_actions BEGIN
 INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username)
 SELECT NEW.requested,'deposit.request','deposit '||NEW.id||' '||NEW.kind,id,username FROM admins WHERE id=NEW.applicant;
END;
CREATE TRIGGER deposit_status_log AFTER UPDATE OF state ON deposit_actions
WHEN NEW.state<>OLD.state AND NEW.state NOT IN ('refunded','checking') BEGIN
 INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username)
 SELECT unixepoch(),'deposit.'||NEW.state,'deposit '||NEW.id||' '||NEW.kind,
 id,username FROM admins WHERE id=coalesce(NEW.handler,NEW.approver);
END;
CREATE TABLE deposit_history(
 id INTEGER PRIMARY KEY, action_id INTEGER NOT NULL REFERENCES deposit_actions(id),
 state TEXT NOT NULL, occurred INTEGER NOT NULL DEFAULT (unixepoch()), issue TEXT
);
CREATE TRIGGER deposit_history_log AFTER UPDATE OF state,refund_tx ON deposit_actions
WHEN NEW.state<>OLD.state OR NEW.refund_tx IS NOT OLD.refund_tx BEGIN
 INSERT INTO deposit_history(action_id,state,issue) VALUES(NEW.id,NEW.state,NEW.issue);
END;
DROP VIEW funds;
CREATE VIEW funds AS
WITH earned AS (
  SELECT beneficiary AS uid,credit FROM settlements
  UNION ALL SELECT user_id,amount FROM staging_credits
  UNION ALL SELECT beneficiary,micros FROM deposit_actions WHERE state='credited'
), balances AS (
  SELECT uid,sum(credit) income FROM earned GROUP BY uid
), debits AS (
  SELECT applicant,sum(CASE WHEN status='paid' THEN amount ELSE 0 END) spent,
    sum(CASE WHEN status='paid' THEN fee ELSE 0 END) fees,
    sum(CASE WHEN status NOT IN ('paid','released') THEN amount ELSE 0 END) held
  FROM withdrawals GROUP BY applicant
)
SELECT u.id,coalesce(income,0)-coalesce(spent,0)-coalesce(held,0) available,
  coalesce(held,0) reserved,coalesce(spent,0) withdrawn,coalesce(fees,0) fees
FROM users u LEFT JOIN balances b ON b.uid=u.id LEFT JOIN debits d ON d.applicant=u.id;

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
 AND NOT EXISTS (SELECT 1 FROM deposit_actions d WHERE d.network=e.network AND
   ((d.tx=e.tx AND d.event_index=e.event_index AND d.state<>'rejected') OR d.refund_tx=e.tx))
 AND NOT EXISTS (SELECT 1 FROM payout_links l WHERE l.network=e.network AND l.tx=e.tx);
INSERT INTO app_metadata(key,value) VALUES('deposit_version','20');

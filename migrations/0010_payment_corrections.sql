ALTER TABLE chain_events ADD COLUMN final_micros INTEGER CHECK(final_micros>0);
CREATE TABLE payment_corrections (
 network TEXT NOT NULL, tx TEXT NOT NULL, event_index INTEGER NOT NULL,
 target INTEGER NOT NULL REFERENCES orders(id), original_status TEXT NOT NULL,
 proof TEXT NOT NULL, applicant INTEGER NOT NULL REFERENCES admins(id), requested INTEGER NOT NULL,
 approver INTEGER REFERENCES admins(id), approved INTEGER,
 PRIMARY KEY(network,tx,event_index),
 FOREIGN KEY(network,tx,event_index) REFERENCES chain_events(network,tx,event_index)
);
CREATE UNIQUE INDEX correction_target ON payment_corrections(target) WHERE approved IS NOT NULL;
CREATE VIEW correctable AS
SELECT e.network,e.tx,e.event_index,e.status,o.id target
FROM chain_events e JOIN orders o ON o.network=e.network AND o.address=e.address AND o.token=e.token
 AND e.final_micros=o.payable_amount
WHERE e.status IN ('late','early','unassigned') AND (e.order_id IS NULL OR e.order_id=o.id)
 AND o.state='pay' AND o.paid_at IS NULL
 AND NOT EXISTS (SELECT 1 FROM listing_matches m WHERE m.id=o.match_id AND
   (m.payment_evidence_at IS NOT NULL OR m.paid_at IS NOT NULL OR m.cancelled_at IS NOT NULL OR m.expired_at IS NOT NULL))
 AND NOT EXISTS (SELECT 1 FROM chain_events x WHERE x.order_id=o.id AND x.rowid<>e.rowid);
CREATE TRIGGER correction_credit AFTER UPDATE OF approved ON payment_corrections
WHEN OLD.approved IS NULL AND NEW.approved IS NOT NULL
BEGIN
 UPDATE chain_events SET status='credited',order_id=NEW.target WHERE network=NEW.network AND tx=NEW.tx AND event_index=NEW.event_index
   AND status=NEW.original_status;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'event conflict') END;
 UPDATE orders SET state='paid',paid_at=NEW.approved WHERE id=NEW.target AND state='pay' AND paid_at IS NULL;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'order conflict') END;
END;
INSERT INTO app_metadata(key,value) VALUES('admin_schema_version','10');

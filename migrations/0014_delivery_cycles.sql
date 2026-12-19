-- Keep all case IDs and evidence links when extending the decision and phase constraints.
DROP TRIGGER dispute_notice;
DROP TRIGGER decision_audit;
DROP TRIGGER delivery_notice;
DROP VIEW fulfillment;
ALTER TABLE evidence RENAME TO prior_evidence;
ALTER TABLE disputes RENAME TO prior_disputes;
DROP INDEX disputes_time;
DROP INDEX one_open;
DROP INDEX evidence_case;
CREATE TABLE disputes (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  phase TEXT NOT NULL CHECK(phase IN ('overdue','review','warranty')),
  kind TEXT NOT NULL CHECK(kind IN ('refund','complaint')),
  reason TEXT NOT NULL,
  buyer_contact TEXT NOT NULL,
  seller_contact TEXT NOT NULL,
  upload_batch TEXT UNIQUE,
  opened INTEGER NOT NULL,
  decision TEXT CHECK(decision IN ('refund','reject','handled','redeliver')),
  note TEXT,
  decided INTEGER,
  admin_id INTEGER REFERENCES admins(id),
  cycle INTEGER NOT NULL DEFAULT 0,
  UNIQUE(order_id,phase,cycle)
);
CREATE INDEX disputes_time ON disputes(opened DESC,id DESC);
CREATE UNIQUE INDEX one_open ON disputes(order_id) WHERE decision IS NULL;

CREATE TABLE evidence (
  batch TEXT NOT NULL,
  slot INTEGER NOT NULL CHECK(slot BETWEEN 0 AND 9),
  part INTEGER NOT NULL,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  created INTEGER NOT NULL,
  case_id INTEGER REFERENCES disputes(id),
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY(batch,slot,part)
);
CREATE INDEX evidence_case ON evidence(case_id,slot,part);


INSERT INTO disputes SELECT *,0 FROM prior_disputes;
INSERT INTO evidence SELECT * FROM prior_evidence;
DROP TABLE prior_evidence;
DROP TABLE prior_disputes;

CREATE TABLE returned_deliveries (
  case_id INTEGER PRIMARY KEY REFERENCES disputes(id),
  order_id INTEGER NOT NULL REFERENCES orders(id),
  proof TEXT NOT NULL, submitted INTEGER NOT NULL, review_until INTEGER NOT NULL
);
CREATE INDEX returns_order ON returned_deliveries(order_id);
CREATE VIEW fulfillment AS
SELECT o.*,(SELECT count(*) FROM returned_deliveries WHERE order_id=o.id) cycle,d.proof,d.submitted,d.review_until,s.reason AS result,s.posted,s.credit,s.revenue,
  (SELECT id FROM disputes WHERE order_id=o.id AND decision IS NULL) AS hold,
  CASE WHEN o.invitation_id IS NOT NULL THEN json_extract(o.terms,'$.deliverySeconds')
    ELSE coalesce(json_extract(o.terms,'$.details.hours')*3600,json_extract(o.terms,'$.details.days')*86400) END + o.paid_at AS due,
  coalesce(json_extract(o.terms,'$.details.warrantyDays'),json_extract(o.terms,'$.warrantyDays'),0)*86400 AS warranty_seconds,
  o.principal-CASE WHEN o.payer='seller' THEN o.fee ELSE 0 END AS net
FROM orders o LEFT JOIN deliveries d ON d.order_id=o.id LEFT JOIN settlements s ON s.order_id=o.id;


CREATE TRIGGER delivery_notice AFTER INSERT ON deliveries
BEGIN
  INSERT INTO order_mail(recipient_id,event,source_id)
    SELECT buyer,'review',CASE WHEN cycle=0 THEN id ELSE
      -(SELECT max(case_id) FROM returned_deliveries WHERE order_id=NEW.order_id) END
    FROM fulfillment WHERE id=NEW.order_id;
END;

CREATE TRIGGER return_delivery AFTER UPDATE OF decision ON disputes
WHEN OLD.decision IS NULL AND NEW.decision='redeliver'
BEGIN
  SELECT CASE WHEN NEW.phase!='review' OR NOT EXISTS
    (SELECT 1 FROM fulfillment WHERE id=NEW.order_id AND state='paid' AND result IS NULL
      AND submitted IS NOT NULL AND cycle=NEW.cycle)
    THEN RAISE(ABORT,'invalid delivery cycle') END;
  INSERT INTO returned_deliveries SELECT NEW.id,order_id,proof,submitted,review_until
    FROM deliveries WHERE order_id=NEW.order_id;
  DELETE FROM deliveries WHERE order_id=NEW.order_id;
END;

CREATE TRIGGER dispute_notice AFTER INSERT ON disputes
BEGIN
  UPDATE evidence SET case_id=NEW.id WHERE batch=NEW.upload_batch AND order_id=NEW.order_id AND case_id IS NULL;
  INSERT INTO order_mail(recipient_id,event,source_id)
    SELECT seller,'dispute',NEW.id FROM orders WHERE id=NEW.order_id;
END;

CREATE TRIGGER decision_audit AFTER UPDATE OF decision ON disputes
WHEN OLD.decision IS NULL AND NEW.decision IS NOT NULL
BEGIN
  INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username)
    SELECT NEW.decided,'dispute.'||NEW.decision,'case '||NEW.id||' order '||NEW.order_id,id,username
    FROM admins WHERE id=NEW.admin_id;
  INSERT INTO settlements
    SELECT id,'refund',NEW.decided,buyer,payable_amount,0 FROM orders
    WHERE id=NEW.order_id AND NEW.decision='refund';
  INSERT INTO settlements
    SELECT id,'timeout',NEW.decided,seller,net,payable_amount-net FROM fulfillment
    WHERE id=NEW.order_id AND NEW.decision='reject' AND review_until<=NEW.decided AND result IS NULL AND hold IS NULL;
  INSERT INTO order_mail(recipient_id,event,source_id)
    SELECT buyer,'decision',NEW.id FROM orders WHERE id=NEW.order_id
    UNION ALL SELECT seller,'decision',NEW.id FROM orders WHERE id=NEW.order_id;
END;

CREATE TABLE trade_activity (
  source TEXT NOT NULL, ref INTEGER NOT NULL, changed INTEGER NOT NULL,
  PRIMARY KEY(source,ref)
);
INSERT INTO trade_activity
  SELECT 'order',id,max(created_at,ifnull(paid_at,0),ifnull(submitted,0),ifnull(posted,0),
    ifnull((SELECT max(coalesce(decided,opened)) FROM disputes WHERE order_id=f.id),0))*1000 FROM fulfillment f;
CREATE TRIGGER activity_orders0 AFTER INSERT ON orders
BEGIN
  INSERT INTO trade_activity VALUES('order',NEW.id,cast(unixepoch('subsec')*1000 AS INTEGER))
    ON CONFLICT(source,ref) DO UPDATE SET changed=excluded.changed;
END;
CREATE TRIGGER activity_orders1 AFTER UPDATE OF state,principal,fee ON orders
BEGIN
  INSERT INTO trade_activity VALUES('order',NEW.id,cast(unixepoch('subsec')*1000 AS INTEGER))
    ON CONFLICT(source,ref) DO UPDATE SET changed=excluded.changed;
END;
CREATE TRIGGER activity_matches0 AFTER INSERT ON listing_matches
BEGIN
  INSERT INTO trade_activity VALUES('match',NEW.id,cast(unixepoch('subsec')*1000 AS INTEGER))
    ON CONFLICT(source,ref) DO UPDATE SET changed=excluded.changed;
END;
CREATE TRIGGER activity_matches1 AFTER UPDATE OF quote_revision,confirmed_at,cancelled_at,expired_at ON listing_matches
BEGIN
  INSERT INTO trade_activity VALUES('match',NEW.id,cast(unixepoch('subsec')*1000 AS INTEGER))
    ON CONFLICT(source,ref) DO UPDATE SET changed=excluded.changed;
END;
CREATE TRIGGER activity_delivery0 AFTER INSERT ON deliveries
BEGIN
  INSERT INTO trade_activity VALUES('order',NEW.order_id,cast(unixepoch('subsec')*1000 AS INTEGER))
    ON CONFLICT(source,ref) DO UPDATE SET changed=excluded.changed;
END;
CREATE TRIGGER activity_case0 AFTER INSERT ON disputes
BEGIN
  INSERT INTO trade_activity VALUES('order',NEW.order_id,cast(unixepoch('subsec')*1000 AS INTEGER))
    ON CONFLICT(source,ref) DO UPDATE SET changed=excluded.changed;
END;
CREATE TRIGGER activity_case1 AFTER UPDATE OF decision ON disputes
BEGIN
  INSERT INTO trade_activity VALUES('order',NEW.order_id,cast(unixepoch('subsec')*1000 AS INTEGER))
    ON CONFLICT(source,ref) DO UPDATE SET changed=excluded.changed;
END;
CREATE TRIGGER activity_settle0 AFTER INSERT ON settlements
BEGIN
  INSERT INTO trade_activity VALUES('order',NEW.order_id,cast(unixepoch('subsec')*1000 AS INTEGER))
    ON CONFLICT(source,ref) DO UPDATE SET changed=excluded.changed;
END;
INSERT INTO app_metadata(key,value) VALUES ('delivery_cycles_version','14');

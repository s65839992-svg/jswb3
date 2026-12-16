CREATE TABLE deliveries (
  order_id INTEGER PRIMARY KEY REFERENCES orders(id),
  proof TEXT NOT NULL,
  submitted INTEGER NOT NULL,
  review_until INTEGER NOT NULL CHECK(review_until=submitted+86400)
);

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
  decision TEXT CHECK(decision IN ('refund','reject','handled')),
  note TEXT,
  decided INTEGER,
  admin_id INTEGER REFERENCES admins(id),
  UNIQUE(order_id,phase)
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

-- A single immutable row represents both the balance credit and platform revenue in micro-USDT.
CREATE TABLE settlements (
  order_id INTEGER PRIMARY KEY REFERENCES orders(id),
  reason TEXT NOT NULL CHECK(reason IN ('confirmed','timeout','refund')),
  posted INTEGER NOT NULL,
  beneficiary INTEGER NOT NULL REFERENCES users(id),
  credit INTEGER NOT NULL CHECK(credit>=0),
  revenue INTEGER NOT NULL
);
CREATE INDEX balance_user ON settlements(beneficiary,posted);
CREATE VIEW fulfillment AS
SELECT o.*,d.proof,d.submitted,d.review_until,s.reason AS result,s.posted,s.credit,s.revenue,
  (SELECT id FROM disputes WHERE order_id=o.id AND decision IS NULL) AS hold,
  CASE WHEN o.invitation_id IS NOT NULL THEN json_extract(o.terms,'$.deliverySeconds')
    ELSE coalesce(json_extract(o.terms,'$.details.hours')*3600,json_extract(o.terms,'$.details.days')*86400) END + o.paid_at AS due,
  coalesce(json_extract(o.terms,'$.details.warrantyDays'),json_extract(o.terms,'$.warrantyDays'),0)*86400 AS warranty_seconds,
  o.principal-CASE WHEN o.payer='seller' THEN o.fee ELSE 0 END AS net
FROM orders o LEFT JOIN deliveries d ON d.order_id=o.id LEFT JOIN settlements s ON s.order_id=o.id;

CREATE TRIGGER delivery_notice AFTER INSERT ON deliveries
BEGIN
  INSERT INTO order_mail(recipient_id,event,source_id)
    SELECT buyer,'review',id FROM orders WHERE id=NEW.order_id;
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

CREATE TRIGGER settlement_notice AFTER INSERT ON settlements
BEGIN
  INSERT INTO order_mail(recipient_id,event,source_id)
    VALUES(NEW.beneficiary,'balance',NEW.order_id);
END;

UPDATE admin_roles SET permissions=json_insert(permissions,'$[#]','disputes.manage') WHERE id=1;
INSERT INTO app_metadata(key,value) VALUES ('fulfillment_schema_version','6');

CREATE TABLE system_parameters (
  id INTEGER PRIMARY KEY CHECK(id=1),
  escrow_fee INTEGER NOT NULL CHECK(escrow_fee BETWEEN 0 AND 999999999999999),
  withdraw_fee INTEGER NOT NULL CHECK(withdraw_fee BETWEEN 0 AND 999999999999999),
  market_discount INTEGER NOT NULL CHECK(market_discount IN (0,1)),
  escrow_discount INTEGER NOT NULL CHECK(escrow_discount IN (0,1)),
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  market_rate INTEGER NOT NULL CHECK(market_rate BETWEEN 0 AND 10000),
  escrow_rate INTEGER NOT NULL CHECK(escrow_rate BETWEEN 0 AND 10000),
  market_min INTEGER NOT NULL CHECK(market_min BETWEEN 1 AND 999999999990000),
  escrow_min INTEGER NOT NULL CHECK(escrow_min BETWEEN 1 AND 999999999990000),
  revision INTEGER NOT NULL
);
INSERT INTO system_parameters VALUES(1,30000000,2500000,0,0,1,1000,300,10000,10000,0);
UPDATE admin_roles SET permissions=json_insert(permissions,'$[#]','parameters.manage') WHERE id=1;

-- Published prices and quotes are whole cents. Divide first to avoid overflow.
CREATE VIEW market_terms AS SELECT m.*,p.market_rate/100.0 rate,
  (m.principal/10000)*p.market_rate charge FROM match_terms m CROSS JOIN system_parameters p;
DROP TRIGGER product_order;
DROP TRIGGER demand_order;
CREATE TRIGGER product_order AFTER INSERT ON listing_matches
WHEN NEW.quote_deadline IS NULL
BEGIN
  INSERT INTO orders(match_id,buyer,seller,terms,created_at,principal,payer,rate_percent,fee,original_amount)
  SELECT match_id,buyer,seller,terms,NEW.created_at,principal,payer,rate,charge,
    principal + CASE WHEN payer='buyer' THEN charge ELSE 0 END
  FROM market_terms WHERE match_id=NEW.id;
END;

CREATE TRIGGER demand_order AFTER UPDATE OF confirmed_at ON listing_matches
WHEN OLD.confirmed_at IS NULL AND NEW.confirmed_at IS NOT NULL
BEGIN
  INSERT INTO orders(match_id,buyer,seller,terms,created_at,principal,payer,rate_percent,fee,original_amount)
  SELECT match_id,buyer,seller,terms,NEW.confirmed_at,principal,payer,rate,charge,
    principal + CASE WHEN payer='buyer' THEN charge ELSE 0 END
  FROM market_terms WHERE match_id=NEW.id;
END;



-- Copy historical applications and their events before installing the new write triggers.
DROP TRIGGER reserve_log;
DROP TRIGGER withdrawal_log;
DROP VIEW funds;
ALTER TABLE withdrawal_events RENAME TO old_withdrawal_events;
ALTER TABLE withdrawals RENAME TO old_withdrawals;
DROP INDEX withdrawal_owner;
DROP INDEX payout_queue;
DROP INDEX events_by_request;
CREATE TABLE withdrawals (
  id INTEGER PRIMARY KEY,
  applicant INTEGER NOT NULL REFERENCES users(id),
  submission TEXT NOT NULL,
  network TEXT NOT NULL CHECK(network IN ('BEP20','TRC20')),
  token TEXT NOT NULL,
  sender TEXT NOT NULL,
  recipient TEXT NOT NULL CHECK(recipient<>sender),
  amount INTEGER NOT NULL CHECK(amount>0),
  fee INTEGER NOT NULL DEFAULT 2500000 CHECK(fee>=0 AND fee<amount),
  created INTEGER NOT NULL DEFAULT (unixepoch()),
  updated INTEGER NOT NULL DEFAULT (unixepoch()),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','processing','broadcast','checking','paid','released')),
  operator INTEGER REFERENCES admins(id),
  handler INTEGER REFERENCES admins(id),
  started INTEGER,
  tx TEXT,
  note TEXT NOT NULL DEFAULT '',
  checked INTEGER NOT NULL DEFAULT 0,
  confirmed_block INTEGER,
  UNIQUE(applicant,submission),
  UNIQUE(network,tx),
  CHECK(status!='paid' OR (tx IS NOT NULL AND confirmed_block IS NOT NULL))
);
CREATE INDEX withdrawal_owner ON withdrawals(applicant,created DESC,id DESC);
CREATE INDEX payout_queue ON withdrawals(status,checked);
CREATE TABLE withdrawal_events (
  id INTEGER PRIMARY KEY,
  withdrawal INTEGER NOT NULL REFERENCES withdrawals(id),
  status TEXT NOT NULL,
  occurred INTEGER NOT NULL,
  actor INTEGER REFERENCES admins(id),
  actor_name TEXT NOT NULL,
  tx TEXT,
  note TEXT NOT NULL
);
CREATE INDEX events_by_request ON withdrawal_events(withdrawal,id);
INSERT INTO withdrawals SELECT * FROM old_withdrawals;
INSERT INTO withdrawal_events SELECT * FROM old_withdrawal_events;
DROP TABLE old_withdrawal_events;
DROP TABLE old_withdrawals;
CREATE VIEW funds AS
WITH earned AS (
  SELECT beneficiary AS uid,credit FROM settlements
  UNION ALL SELECT user_id,amount FROM staging_credits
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

CREATE TRIGGER reserve_log AFTER INSERT ON withdrawals
BEGIN
  INSERT INTO withdrawal_events(withdrawal,status,occurred,actor_name,note)
    VALUES(NEW.id,NEW.status,NEW.created,'U'||printf('%05d',NEW.applicant),'');
  INSERT INTO order_mail(recipient_id,event,source_id) VALUES(NEW.applicant,'withdraw_requested',NEW.id);
END;
CREATE TRIGGER withdrawal_log AFTER UPDATE OF status,tx ON withdrawals
WHEN OLD.status<>NEW.status OR OLD.tx IS NOT NEW.tx
BEGIN
  INSERT INTO withdrawal_events(withdrawal,status,occurred,actor,actor_name,tx,note)
    VALUES(NEW.id,NEW.status,NEW.updated,NEW.operator,coalesce((SELECT username FROM admins WHERE id=NEW.operator),'系统'),NEW.tx,NEW.note);
  INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username)
    SELECT NEW.updated,'withdraw.'||NEW.status,'withdrawal '||NEW.id,id,username FROM admins WHERE id=NEW.operator;
  INSERT OR IGNORE INTO order_mail(recipient_id,event,source_id)
    SELECT NEW.applicant,'withdraw_'||NEW.status,NEW.id WHERE NEW.status IN ('released','paid','checking');
END;

-- The invitation fixes the agreed fee before acceptance.
DROP TRIGGER invitation_order;
CREATE TRIGGER invitation_order AFTER UPDATE OF accepted_at ON invitations
WHEN OLD.accepted_at IS NULL AND NEW.accepted_at IS NOT NULL
BEGIN
  INSERT INTO orders(invitation_id,buyer,seller,terms,created_at,principal,payer,rate_percent,fee,original_amount)
  SELECT id,buyer,seller,terms,accepted_at,principal,payer,coalesce(json_extract(terms,'$.rate'),3),coalesce(json_extract(terms,'$.agreedFee'),max(30000000,principal*3/100)),
    principal + CASE WHEN payer='buyer' THEN coalesce(json_extract(terms,'$.agreedFee'),max(30000000,principal*3/100)) ELSE 0 END
  FROM invitations WHERE id=NEW.id;
END;


CREATE TRIGGER snapshot_discount AFTER INSERT ON orders
BEGIN
  UPDATE orders SET discount_payer=CASE WHEN (CASE WHEN NEW.invitation_id IS NULL THEN
    (SELECT market_discount FROM system_parameters) ELSE coalesce(json_extract(NEW.terms,'$.sellerDiscount'),0) END)=1
    THEN 'seller' ELSE 'platform' END WHERE id=NEW.id;
END;

DROP TRIGGER delivery_notice;
DROP TRIGGER return_delivery;
DROP TRIGGER decision_audit;
DROP TRIGGER dispute_notice;
DROP VIEW fulfillment;
CREATE VIEW fulfillment AS
SELECT o.*,(SELECT count(*) FROM returned_deliveries WHERE order_id=o.id) cycle,d.proof,d.submitted,d.review_until,s.reason AS result,s.posted,s.credit,s.revenue,
  (SELECT id FROM disputes WHERE order_id=o.id AND decision IS NULL) AS hold,
  CASE WHEN o.invitation_id IS NOT NULL THEN json_extract(o.terms,'$.deliverySeconds')
    ELSE coalesce(json_extract(o.terms,'$.details.hours')*3600,json_extract(o.terms,'$.details.days')*86400) END + o.paid_at AS due,
  coalesce(json_extract(o.terms,'$.details.warrantyDays'),json_extract(o.terms,'$.warrantyDays'),0)*86400 AS warranty_seconds,
  max(0,o.principal-CASE WHEN o.payer='seller' THEN o.fee ELSE 0 END
    -CASE WHEN o.discount_payer='seller' THEN coalesce(o.coupon_discount,0) ELSE 0 END) AS net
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

INSERT INTO app_metadata(key,value) VALUES ('parameters_version','15');

UPDATE admin_roles SET permissions=json_insert(permissions,'$[#]','users.security','$[#]','orders.reprice') WHERE id=1;

ALTER TABLE users ADD COLUMN security_version INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER admin_security_reset AFTER UPDATE OF security_version ON users
WHEN NEW.security_version<>OLD.security_version
BEGIN
  DELETE FROM sessions WHERE kind='user' AND actor=NEW.id;
  DELETE FROM email_codes WHERE owner=NEW.id OR email IN (OLD.email,NEW.email);
END;

ALTER TABLE orders ADD COLUMN price_version INTEGER NOT NULL DEFAULT 0;
CREATE TABLE order_price_changes (
  order_id INTEGER NOT NULL REFERENCES orders(id),
  version INTEGER NOT NULL,
  admin_id INTEGER NOT NULL REFERENCES admins(id),
  changed_at INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 300),
  old_principal INTEGER NOT NULL, old_fee INTEGER NOT NULL,
  principal INTEGER NOT NULL CHECK(principal>0), fee INTEGER NOT NULL CHECK(fee>=0),
  network TEXT, token TEXT, address TEXT, retired_amount INTEGER, new_amount INTEGER,
  PRIMARY KEY(order_id,version),
  UNIQUE(network,token,address,retired_amount)
);

CREATE VIEW repriceable AS
SELECT o.* FROM orders o
WHERE o.state IN ('ready','pay') AND o.paid_at IS NULL
 AND (o.deadline IS NULL OR o.deadline>unixepoch())
 AND ((o.state='ready' AND o.network IS NULL AND o.payable_amount IS NULL)
   OR (o.state='pay' AND o.payable_amount IS NOT NULL AND o.deadline>unixepoch()
     AND EXISTS(SELECT 1 FROM scan_progress s WHERE s.network=o.network AND s.token=o.token AND s.address=o.address
       AND s.covered_at BETWEEN unixepoch()-900 AND unixepoch())))
 AND NOT EXISTS(SELECT 1 FROM listing_matches m WHERE m.id=o.match_id AND
   (m.payment_evidence_at IS NOT NULL OR m.paid_at IS NOT NULL OR m.expired_at IS NOT NULL OR m.cancelled_at IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM chain_events e WHERE e.order_id=o.id OR
    (e.network=o.network AND e.token=o.token AND e.address=o.address AND e.final_micros=o.payable_amount))
 AND NOT EXISTS(SELECT 1 FROM payment_corrections WHERE target=o.id)
 AND NOT EXISTS(SELECT 1 FROM settlements WHERE order_id=o.id);

CREATE TRIGGER apply_order_price AFTER INSERT ON order_price_changes
BEGIN
  UPDATE orders SET principal=NEW.principal,fee=NEW.fee,price_version=NEW.version,
    original_amount=NEW.principal+CASE WHEN payer='buyer' THEN NEW.fee ELSE 0 END,
    coupon_discount=NEW.principal+CASE WHEN payer='buyer' THEN NEW.fee ELSE 0 END-NEW.new_amount,
    payable_amount=NEW.new_amount,
    starts_at=CASE WHEN state='pay' THEN NEW.changed_at ELSE starts_at END
  WHERE id=NEW.order_id AND price_version=NEW.version-1 AND principal=NEW.old_principal AND fee=NEW.old_fee
    AND (payer='buyer' OR NEW.fee<=NEW.principal)
    AND ((state='ready' AND NEW.new_amount IS NULL) OR
      (state='pay' AND NEW.new_amount IS NOT NULL AND NEW.new_amount<>payable_amount));
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'price conflict') END;
END;

CREATE TRIGGER prevent_retired_amount BEFORE UPDATE OF payable_amount ON orders
WHEN NEW.payable_amount IS NOT NULL AND EXISTS(
  SELECT 1 FROM order_price_changes WHERE network=NEW.network AND token=NEW.token
    AND address=NEW.address AND retired_amount=NEW.payable_amount)
BEGIN
  SELECT RAISE(ABORT,'retired amount');
END;
INSERT INTO app_metadata(key,value) VALUES ('edits_schema_version','12');

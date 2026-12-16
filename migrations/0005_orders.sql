CREATE TABLE invitations (
  id INTEGER PRIMARY KEY,
  creator INTEGER NOT NULL REFERENCES users(id),
  recipient INTEGER NOT NULL REFERENCES users(id),
  buyer INTEGER NOT NULL REFERENCES users(id),
  seller INTEGER NOT NULL REFERENCES users(id),
  submission TEXT NOT NULL,
  terms TEXT NOT NULL,
  principal INTEGER NOT NULL,
  payer TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  accepted_at INTEGER,
  UNIQUE(creator, submission),
  CHECK (buyer <> seller AND creator <> recipient)
);

-- Amounts use millionths of one test USDT. Token units are converted at the RPC boundary.
CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  match_id INTEGER UNIQUE REFERENCES listing_matches(id),
  invitation_id INTEGER UNIQUE REFERENCES invitations(id),
  buyer INTEGER NOT NULL REFERENCES users(id),
  seller INTEGER NOT NULL REFERENCES users(id),
  terms TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  principal INTEGER NOT NULL CHECK(principal > 0),
  payer TEXT NOT NULL CHECK(payer IN ('buyer','seller')),
  rate_percent INTEGER NOT NULL,
  fee INTEGER NOT NULL,
  original_amount INTEGER NOT NULL,
  discount_payer TEXT NOT NULL DEFAULT 'platform',
  coupon_discount INTEGER CHECK(coupon_discount BETWEEN 0 AND 990000),
  payable_amount INTEGER CHECK(payable_amount > 0 AND payable_amount = original_amount - coupon_discount),
  network TEXT,
  token TEXT,
  address TEXT,
  starts_at INTEGER,
  deadline INTEGER,
  state TEXT NOT NULL DEFAULT 'ready' CHECK(state IN ('ready','pay','pending','paid','closed','cancelled')),
  paid_at INTEGER,
  CHECK ((match_id IS NULL) <> (invitation_id IS NULL)),
  UNIQUE(network,token,address,payable_amount)
);

CREATE INDEX orders_due ON orders(network,state,deadline);

CREATE VIEW match_terms AS
SELECT m.id AS match_id,
  CASE WHEN m.quote_deadline IS NULL THEN m.matcher_id ELSE l.owner_id END AS buyer,
  CASE WHEN m.quote_deadline IS NULL THEN l.owner_id ELSE m.matcher_id END AS seller,
  json_object('title',l.title,'kind',l.kind,'details',json(l.details),'contact',l.contact,
    'channel',l.channel,'published',l.created_at) AS terms,
  CASE WHEN m.quote_deadline IS NULL THEN
    CAST(json_extract(l.details,'$.price') AS INTEGER)*1000000 +
    CASE WHEN instr(json_extract(l.details,'$.price'),'.')>0 THEN
      CAST(substr(json_extract(l.details,'$.price')||'00',instr(json_extract(l.details,'$.price'),'.')+1,2) AS INTEGER)*10000
    ELSE 0 END
    ELSE m.quote_usdt*1000000 END AS principal,
  json_extract(l.details,'$.payer') AS payer
FROM listing_matches m JOIN listings l ON l.id=m.listing_id
WHERE m.expired_at IS NULL AND m.cancelled_at IS NULL AND m.paid_at IS NULL
  AND (m.quote_deadline IS NULL OR m.confirmed_at IS NOT NULL);

CREATE TRIGGER product_order AFTER INSERT ON listing_matches
WHEN NEW.quote_deadline IS NULL
BEGIN
  INSERT INTO orders(match_id,buyer,seller,terms,created_at,principal,payer,rate_percent,fee,original_amount)
  SELECT match_id,buyer,seller,terms,NEW.created_at,principal,payer,10,principal/10,
    principal + CASE WHEN payer='buyer' THEN principal/10 ELSE 0 END
  FROM match_terms WHERE match_id=NEW.id;
END;

CREATE TRIGGER demand_order AFTER UPDATE OF confirmed_at ON listing_matches
WHEN OLD.confirmed_at IS NULL AND NEW.confirmed_at IS NOT NULL
BEGIN
  INSERT INTO orders(match_id,buyer,seller,terms,created_at,principal,payer,rate_percent,fee,original_amount)
  SELECT match_id,buyer,seller,terms,NEW.confirmed_at,principal,payer,10,principal/10,
    principal + CASE WHEN payer='buyer' THEN principal/10 ELSE 0 END
  FROM match_terms WHERE match_id=NEW.id;
END;

CREATE TRIGGER invitation_order AFTER UPDATE OF accepted_at ON invitations
WHEN OLD.accepted_at IS NULL AND NEW.accepted_at IS NOT NULL
BEGIN
  INSERT INTO orders(invitation_id,buyer,seller,terms,created_at,principal,payer,rate_percent,fee,original_amount)
  SELECT id,buyer,seller,terms,accepted_at,principal,payer,3,max(30000000,principal*3/100),
    principal + CASE WHEN payer='buyer' THEN max(30000000,principal*3/100) ELSE 0 END
  FROM invitations WHERE id=NEW.id;
END;

CREATE TRIGGER order_cancel AFTER UPDATE OF cancelled_at ON listing_matches
WHEN NEW.cancelled_at IS NOT NULL
BEGIN
  UPDATE orders SET state='cancelled' WHERE match_id=NEW.id AND state IN ('ready','pay');
END;

CREATE TABLE chain_events (
  network TEXT NOT NULL,
  tx TEXT NOT NULL,
  event_index INTEGER NOT NULL,
  block_height INTEGER NOT NULL,
  block_time INTEGER NOT NULL,
  token TEXT NOT NULL,
  address TEXT NOT NULL,
  amount TEXT NOT NULL,
  order_id INTEGER REFERENCES orders(id),
  status TEXT NOT NULL,
  PRIMARY KEY(network,tx,event_index)
);

CREATE UNIQUE INDEX event_credit ON chain_events(order_id) WHERE status='credited';

CREATE TABLE scan_progress (
  network TEXT NOT NULL,
  token TEXT NOT NULL,
  address TEXT NOT NULL,
  height INTEGER NOT NULL,
  covered_at INTEGER NOT NULL,
  PRIMARY KEY(network,token,address)
);

CREATE TABLE order_mail (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient_id INTEGER NOT NULL REFERENCES users(id),
  event TEXT NOT NULL,
  source_id INTEGER NOT NULL,
  attempted_at INTEGER,
  sent_at INTEGER,
  UNIQUE(recipient_id,event,source_id)
);

CREATE TRIGGER invite_mail AFTER INSERT ON invitations
BEGIN
  INSERT INTO order_mail(recipient_id,event,source_id) VALUES(NEW.recipient,'invite',NEW.id);
END;

CREATE TRIGGER payment_mail AFTER INSERT ON orders
BEGIN
  INSERT INTO order_mail(recipient_id,event,source_id) VALUES(NEW.buyer,'payment',NEW.id);
END;

CREATE TRIGGER apply_event AFTER INSERT ON chain_events
WHEN NEW.status IN ('pending','credited')
BEGIN
  UPDATE orders SET state=CASE WHEN NEW.status='credited' THEN 'paid' ELSE 'pending' END,
    paid_at=CASE WHEN NEW.status='credited' THEN NEW.block_time END
  WHERE id=NEW.order_id AND state IN ('pay','pending');
END;

CREATE TRIGGER finalize_event AFTER UPDATE OF status ON chain_events
WHEN NEW.status='credited' AND OLD.status='pending'
BEGIN
  UPDATE orders SET state='paid',paid_at=NEW.block_time WHERE id=NEW.order_id AND state='pending';
END;

CREATE TRIGGER order_evidence AFTER UPDATE OF state ON orders
WHEN NEW.state IN ('pending','paid')
BEGIN
  UPDATE listing_matches SET payment_evidence_at=coalesce(payment_evidence_at,unixepoch()),paid_at=NEW.paid_at
    WHERE id=NEW.match_id;
  INSERT INTO order_mail(recipient_id,event,source_id)
    SELECT NEW.seller,'delivery',NEW.id WHERE NEW.state='paid';
END;

CREATE TRIGGER release_unpaid AFTER UPDATE OF state ON orders
WHEN NEW.state='closed'
BEGIN
  UPDATE listing_matches SET expired_at=unixepoch() WHERE id=NEW.match_id;
END;

UPDATE admin_roles SET permissions=json_insert(permissions,'$[#]','payments.read') WHERE id=1;
INSERT INTO app_metadata(key,value) VALUES ('orders_schema_version','5');

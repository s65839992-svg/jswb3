-- Staging only. Immutable snapshots retain both sides of every change.
CREATE TABLE launch_history(
 revision INTEGER PRIMARY KEY CHECK(revision>=0),
 actor INTEGER REFERENCES admins(id),
 changed INTEGER NOT NULL DEFAULT(unixepoch()),
 reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 stage TEXT NOT NULL CHECK(stage IN ('sandbox','S0','S1','S2')),
 members TEXT NOT NULL CHECK(json_type(members)='array' AND json_array_length(members)<=50),
 trc INTEGER NOT NULL CHECK(trc IN (0,1)),
 stopped TEXT NOT NULL CHECK(json_type(stopped)='array'),
 CHECK(revision=0 OR actor IS NOT NULL)
);
INSERT INTO launch_history(revision,reason,stage,members,trc,stopped)
VALUES(0,'Existing staging tests','sandbox','[]',0,'[]');

CREATE VIEW launch_current AS SELECT * FROM launch_history ORDER BY revision DESC LIMIT 1;
CREATE VIEW launch_members AS
 SELECT u.id FROM launch_current p,json_each(p.members) m JOIN users u ON u.id=m.value
 WHERE m.type='integer' AND u.frozen=0;
CREATE VIEW launch_stops AS SELECT s.value AS operation FROM launch_current p,json_each(p.stopped) s;

CREATE TRIGGER launch_no_edit BEFORE UPDATE ON launch_history BEGIN
 SELECT RAISE(ABORT,'launch_locked');
END;
CREATE TRIGGER launch_no_delete BEFORE DELETE ON launch_history BEGIN
 SELECT RAISE(ABORT,'launch_locked');
END;

-- One reservation per order per UTC day. Repricing replaces the current day's
-- reservation only. Cancellation never frees daily capacity.
CREATE TABLE launch_usage(
 day INTEGER NOT NULL, order_id INTEGER NOT NULL REFERENCES orders(id),
 buyer INTEGER NOT NULL, seller INTEGER NOT NULL, amount INTEGER NOT NULL,
 PRIMARY KEY(day,order_id)
);
CREATE INDEX launch_open_orders ON orders(original_amount) WHERE state NOT IN ('cancelled','closed');
CREATE VIEW launch_exposure AS
 SELECT coalesce(sum(original_amount),0) AS total FROM orders o
 WHERE state NOT IN ('cancelled','closed') AND NOT EXISTS(SELECT 1 FROM settlements WHERE order_id=o.id);

CREATE TRIGGER launch_register AFTER INSERT ON users
WHEN NOT EXISTS(SELECT 1 FROM launch_current WHERE stage<>'S0')
 OR 'register' IN (SELECT operation FROM launch_stops)
BEGIN
 SELECT RAISE(ABORT,'launch_paused');
END;
CREATE TRIGGER launch_publish AFTER INSERT ON listings
WHEN NOT EXISTS(SELECT 1 FROM launch_current WHERE stage='sandbox'
 OR (stage IN ('S1','S2') AND NEW.kind NOT IN ('sell-account','buy-account')))
 OR 'publish' IN (SELECT operation FROM launch_stops)
BEGIN
 SELECT RAISE(ABORT,'launch_paused');
END;

CREATE TRIGGER launch_match AFTER INSERT ON listing_matches
BEGIN
 SELECT RAISE(ABORT,'launch_paused') WHERE 'match' IN (SELECT operation FROM launch_stops)
  OR NOT EXISTS(SELECT 1 FROM launch_current WHERE stage='sandbox' OR
   (stage='S2' AND NEW.matcher_id IN (SELECT id FROM launch_members)
    AND EXISTS(SELECT 1 FROM listings WHERE id=NEW.listing_id AND kind NOT IN ('sell-account','buy-account')
     AND owner_id IN (SELECT id FROM launch_members))));
END;

CREATE TRIGGER launch_quote AFTER UPDATE OF quote_cents,quote_usdt ON listing_matches
WHEN NEW.quote_cents IS NOT NULL OR NEW.quote_usdt IS NOT NULL BEGIN
 SELECT RAISE(ABORT,'launch_paused') WHERE 'quote' IN (SELECT operation FROM launch_stops)
  OR NOT EXISTS(SELECT 1 FROM launch_current WHERE stage='sandbox' OR
   (stage='S2' AND NEW.matcher_id IN (SELECT id FROM launch_members)
    AND EXISTS(SELECT 1 FROM listings WHERE id=NEW.listing_id AND kind NOT IN ('sell-account','buy-account')
     AND owner_id IN (SELECT id FROM launch_members))));
 SELECT RAISE(ABORT,'launch_limit') WHERE (SELECT stage FROM launch_current)='S2'
  AND coalesce(NEW.quote_cents,NEW.quote_usdt*100)>50000;
END;

CREATE TRIGGER launch_invite AFTER INSERT ON invitations
BEGIN
 SELECT RAISE(ABORT,'launch_paused') WHERE 'order' IN (SELECT operation FROM launch_stops)
  OR NOT EXISTS(SELECT 1 FROM launch_current WHERE stage='sandbox' OR
   (stage='S2' AND NEW.buyer IN (SELECT id FROM launch_members)
    AND NEW.seller IN (SELECT id FROM launch_members)
    AND json_extract(NEW.terms,'$.kind') NOT IN ('account','sell-account','buy-account')));
 SELECT RAISE(ABORT,'launch_limit') WHERE (SELECT stage FROM launch_current)='S2' AND NEW.principal>500000000;
END;

CREATE TRIGGER launch_order AFTER INSERT ON orders
BEGIN
 SELECT RAISE(ABORT,'launch_paused') WHERE 'order' IN (SELECT operation FROM launch_stops)
  OR NOT EXISTS(SELECT 1 FROM launch_current WHERE stage='sandbox' OR
   (stage='S2' AND NEW.buyer IN (SELECT id FROM launch_members)
    AND NEW.seller IN (SELECT id FROM launch_members)
    AND json_extract(NEW.terms,'$.kind') NOT IN ('account','sell-account','buy-account')
    AND (NEW.network IS NULL OR (NEW.network='BEP20' OR (NEW.network='TRC20' AND trc=1)))));
 SELECT RAISE(ABORT,'launch_paused') WHERE NEW.network IN (SELECT operation FROM launch_stops);
 SELECT RAISE(ABORT,'launch_limit') WHERE (SELECT stage FROM launch_current)='S2'
  AND (typeof(NEW.original_amount)<>'integer' OR NEW.original_amount NOT BETWEEN 1 AND 500000000);
 INSERT INTO launch_usage(day,order_id,buyer,seller,amount)
 SELECT unixepoch()/86400,NEW.id,NEW.buyer,NEW.seller,NEW.original_amount
 WHERE (SELECT stage FROM launch_current)='S2'
 ON CONFLICT(day,order_id) DO UPDATE SET amount=excluded.amount;
END;

CREATE TRIGGER launch_payment AFTER UPDATE OF network,starts_at,original_amount,payable_amount ON orders
BEGIN
 SELECT RAISE(ABORT,'launch_paused') WHERE 'order' IN (SELECT operation FROM launch_stops)
  OR NOT EXISTS(SELECT 1 FROM launch_current WHERE stage='sandbox' OR
   (stage='S2' AND NEW.buyer IN (SELECT id FROM launch_members)
    AND NEW.seller IN (SELECT id FROM launch_members)
    AND json_extract(NEW.terms,'$.kind') NOT IN ('account','sell-account','buy-account')
    AND (NEW.network IS NULL OR (NEW.network='BEP20' OR (NEW.network='TRC20' AND trc=1)))));
 SELECT RAISE(ABORT,'launch_paused') WHERE NEW.network IN (SELECT operation FROM launch_stops);
 SELECT RAISE(ABORT,'launch_limit') WHERE (SELECT stage FROM launch_current)='S2'
  AND (typeof(NEW.original_amount)<>'integer' OR NEW.original_amount NOT BETWEEN 1 AND 500000000);
 INSERT INTO launch_usage(day,order_id,buyer,seller,amount)
 SELECT unixepoch()/86400,NEW.id,NEW.buyer,NEW.seller,NEW.original_amount
 WHERE (SELECT stage FROM launch_current)='S2'
 ON CONFLICT(day,order_id) DO UPDATE SET amount=excluded.amount;
END;

CREATE TRIGGER launch_withdraw AFTER INSERT ON withdrawals
BEGIN
 SELECT RAISE(ABORT,'launch_paused') WHERE 'withdraw' IN (SELECT operation FROM launch_stops)
  OR NOT EXISTS(SELECT 1 FROM launch_current WHERE stage='sandbox' OR
   (stage='S2' AND NEW.applicant IN (SELECT id FROM launch_members) AND (NEW.network='BEP20' OR (NEW.network='TRC20' AND trc=1))));
 SELECT RAISE(ABORT,'launch_limit') WHERE (SELECT stage FROM launch_current)='S2' AND (
  typeof(NEW.amount)<>'integer' OR NEW.amount>500000000 OR NEW.created/86400<>unixepoch()/86400 OR
  (SELECT sum(amount) FROM withdrawals WHERE applicant=NEW.applicant AND created>=unixepoch()/86400*86400)>1000000000);
END;

CREATE TRIGGER launch_reserve AFTER INSERT ON launch_usage BEGIN
 SELECT RAISE(ABORT,'launch_limit') WHERE (SELECT total FROM launch_exposure)>10000000000
  OR (SELECT sum(amount)>5000000000
    OR sum(CASE WHEN NEW.buyer IN (buyer,seller) THEN amount ELSE 0 END)>1000000000
    OR sum(CASE WHEN NEW.seller IN (buyer,seller) THEN amount ELSE 0 END)>1000000000
    FROM launch_usage WHERE day=NEW.day);
END;

CREATE TRIGGER launch_reprice AFTER UPDATE ON launch_usage BEGIN
 SELECT RAISE(ABORT,'launch_limit') WHERE (SELECT total FROM launch_exposure)>10000000000
  OR (SELECT sum(amount)>5000000000
    OR sum(CASE WHEN NEW.buyer IN (buyer,seller) THEN amount ELSE 0 END)>1000000000
    OR sum(CASE WHEN NEW.seller IN (buyer,seller) THEN amount ELSE 0 END)>1000000000
    FROM launch_usage WHERE day=NEW.day);
END;

CREATE TRIGGER launch_claim BEFORE UPDATE OF status ON withdrawals
WHEN NEW.status='processing' AND OLD.status<>'processing'
 AND 'payout' IN (SELECT operation FROM launch_stops)
BEGIN
 SELECT RAISE(ABORT,'launch_paused');
END;

CREATE TRIGGER launch_refund BEFORE UPDATE OF state ON deposit_actions
WHEN NEW.state='processing' AND OLD.state<>'processing'
 AND 'payout' IN (SELECT operation FROM launch_stops)
BEGIN
 SELECT RAISE(ABORT,'launch_paused');
END;

CREATE TRIGGER launch_credit BEFORE INSERT ON chain_events
WHEN NEW.status='credited'
 AND 'credit' IN (SELECT operation FROM launch_stops)
BEGIN
 SELECT RAISE(ABORT,'launch_paused');
END;

CREATE TRIGGER launch_final BEFORE UPDATE OF status ON chain_events
WHEN NEW.status='credited' AND OLD.status<>'credited'
 AND 'credit' IN (SELECT operation FROM launch_stops)
BEGIN
 SELECT RAISE(ABORT,'launch_paused');
END;

CREATE TRIGGER launch_timeout BEFORE INSERT ON settlements
WHEN NEW.reason='timeout'
 AND 'settle' IN (SELECT operation FROM launch_stops)
BEGIN
 SELECT RAISE(IGNORE);
END;

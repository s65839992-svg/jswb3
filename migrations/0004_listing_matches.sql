CREATE TABLE listing_matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id INTEGER NOT NULL REFERENCES listings(id),
  matcher_id INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  quote_deadline INTEGER,
  quote_usdt INTEGER CHECK (quote_usdt BETWEEN 1 AND 9007199254740991),
  quote_revision INTEGER NOT NULL DEFAULT 0,
  confirmed_at INTEGER,
  expired_at INTEGER,
  cancelled_at INTEGER,
  paid_at INTEGER,
  payment_evidence_at INTEGER
);

CREATE UNIQUE INDEX listing_matches_active
ON listing_matches(listing_id) WHERE expired_at IS NULL AND cancelled_at IS NULL;

CREATE INDEX listing_matches_quote_deadline ON listing_matches(quote_deadline)
WHERE confirmed_at IS NULL AND expired_at IS NULL AND cancelled_at IS NULL;

CREATE TRIGGER listing_match_lock
BEFORE INSERT ON listing_matches
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM listings
    WHERE id = NEW.listing_id AND status = 'open' AND owner_id <> NEW.matcher_id
  ) THEN RAISE(ABORT, 'listing_unavailable') END;

  UPDATE listings SET status = 'matched', updated_at = NEW.created_at
  WHERE id = NEW.listing_id;
END;

CREATE TRIGGER listing_match_release
AFTER UPDATE OF expired_at ON listing_matches
WHEN OLD.expired_at IS NULL AND NEW.expired_at IS NOT NULL
BEGIN
  UPDATE listings SET status = 'open', updated_at = NEW.expired_at
  WHERE id = NEW.listing_id AND status = 'matched';
END;

CREATE TABLE match_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id INTEGER NOT NULL REFERENCES listing_matches(id),
  recipient_id INTEGER NOT NULL REFERENCES users(id),
  event TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER,
  attempted_at INTEGER,
  UNIQUE (match_id, recipient_id, event, revision)
);

CREATE TRIGGER match_created_notifications
AFTER INSERT ON listing_matches
BEGIN
  INSERT INTO match_notifications (match_id, recipient_id, event)
  SELECT NEW.id, owner_id, CASE WHEN NEW.quote_deadline IS NULL THEN 'matched' ELSE 'quote_requested' END
  FROM listings WHERE id = NEW.listing_id;
  INSERT INTO match_notifications (match_id, recipient_id, event)
  VALUES (NEW.id, NEW.matcher_id, 'matched');
END;

CREATE TRIGGER match_updated_notifications
AFTER UPDATE ON listing_matches
BEGIN
  INSERT INTO match_notifications (match_id, recipient_id, event, revision)
  SELECT NEW.id, NEW.matcher_id, 'quote_submitted', NEW.quote_revision
  WHERE NEW.quote_revision <> OLD.quote_revision;
  INSERT INTO match_notifications (match_id, recipient_id, event)
  SELECT NEW.id, owner_id, 'quote_confirmed' FROM listings
  WHERE id = NEW.listing_id AND OLD.confirmed_at IS NULL AND NEW.confirmed_at IS NOT NULL;
  INSERT INTO match_notifications (match_id, recipient_id, event)
  SELECT NEW.id, NEW.matcher_id, 'cancelled'
  WHERE OLD.cancelled_at IS NULL AND NEW.cancelled_at IS NOT NULL;
END;

CREATE TRIGGER match_cancel_listing
AFTER UPDATE OF cancelled_at ON listing_matches
WHEN OLD.cancelled_at IS NULL AND NEW.cancelled_at IS NOT NULL
BEGIN
  UPDATE listings SET status = 'cancelled', updated_at = NEW.cancelled_at
  WHERE id = NEW.listing_id AND status = 'matched';
END;

INSERT INTO app_metadata(key, value) VALUES ('matching_schema_version', '4');

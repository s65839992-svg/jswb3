ALTER TABLE listing_matches ADD COLUMN matcher_contact TEXT;

-- Only confirmed demand and accepted invitations start before network selection.
-- starts_at remains the earliest valid on-chain payment timestamp.
CREATE TRIGGER confirmation_window AFTER INSERT ON orders
WHEN NEW.state='ready' AND (NEW.invitation_id IS NOT NULL OR
  EXISTS(SELECT 1 FROM listing_matches WHERE id=NEW.match_id AND confirmed_at IS NOT NULL))
BEGIN
  UPDATE orders SET deadline=NEW.created_at+2700 WHERE id=NEW.id;
END;

UPDATE orders SET deadline=created_at+2700
WHERE state='ready' AND deadline IS NULL AND (invitation_id IS NOT NULL OR
  EXISTS(SELECT 1 FROM listing_matches WHERE id=orders.match_id AND confirmed_at IS NOT NULL));

INSERT INTO app_metadata(key,value) VALUES ('window_schema_version','8');

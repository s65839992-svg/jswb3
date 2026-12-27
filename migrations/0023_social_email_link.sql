CREATE VIEW linkable_social_users AS
SELECT a.id FROM users a WHERE a.frozen=0 AND a.registration_method IN ('apple','github','telegram','x')
          AND a.email IS NULL AND a.username='' AND a.account_label='' AND a.password_hash IS NULL
          AND (SELECT count(*) FROM oauth_identities WHERE user_id=a.id)=1
          AND NOT EXISTS(SELECT 1 FROM orders WHERE buyer=a.id OR seller=a.id)
          AND NOT EXISTS(SELECT 1 FROM invitations WHERE creator=a.id OR recipient=a.id)
          AND NOT EXISTS(SELECT 1 FROM listings WHERE owner_id=a.id)
          AND NOT EXISTS(SELECT 1 FROM listing_matches WHERE matcher_id=a.id)
          AND NOT EXISTS(SELECT 1 FROM staging_credits WHERE user_id=a.id)
          AND NOT EXISTS(SELECT 1 FROM withdrawals WHERE applicant=a.id)
          AND NOT EXISTS(SELECT 1 FROM deposit_actions WHERE beneficiary=a.id)
          AND NOT EXISTS(SELECT 1 FROM settlements WHERE beneficiary=a.id);
CREATE TABLE social_link_history (
  old_user INTEGER PRIMARY KEY REFERENCES users(id),
  new_user INTEGER NOT NULL REFERENCES users(id),
  provider TEXT NOT NULL CHECK(provider IN ('apple','github','telegram','x')),
  linked_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK(old_user<>new_user)
);
CREATE TRIGGER social_link_move AFTER UPDATE OF user_id ON oauth_identities
WHEN OLD.provider IN ('apple','github','telegram','x') AND OLD.user_id<>NEW.user_id
BEGIN
  INSERT INTO social_link_history(old_user,new_user,provider) VALUES(OLD.user_id,NEW.user_id,OLD.provider);
  DELETE FROM sessions WHERE kind='user' AND actor=OLD.user_id;
  DELETE FROM email_codes WHERE owner=OLD.user_id;
END;

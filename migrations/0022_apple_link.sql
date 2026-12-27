-- Keep a minimal audit record, never an address, token or Apple subject.
CREATE TABLE apple_link_history (
  old_user INTEGER PRIMARY KEY REFERENCES users(id),
  new_user INTEGER NOT NULL REFERENCES users(id),
  linked_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK(old_user<>new_user)
);
CREATE TRIGGER apple_link_move AFTER UPDATE OF user_id ON oauth_identities
WHEN OLD.provider='apple' AND OLD.user_id<>NEW.user_id
BEGIN
  INSERT INTO apple_link_history(old_user,new_user) VALUES(OLD.user_id,NEW.user_id);
  DELETE FROM sessions WHERE kind='user' AND actor=OLD.user_id;
END;

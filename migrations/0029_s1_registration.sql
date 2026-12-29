CREATE TABLE IF NOT EXISTS s1_registration (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  challenge TEXT UNIQUE,
  expires_at INTEGER,
  terms_version TEXT,
  privacy_version TEXT,
  confirmed_at INTEGER,
  CHECK ((confirmed_at IS NULL AND terms_version IS NULL AND privacy_version IS NULL)
    OR (confirmed_at IS NOT NULL AND terms_version IS NOT NULL AND privacy_version IS NOT NULL
        AND challenge IS NULL AND expires_at IS NULL))
);

CREATE TRIGGER IF NOT EXISTS s1_registration_start AFTER INSERT ON users
WHEN (SELECT stage FROM launch_current)='S1'
BEGIN
  INSERT INTO s1_registration(user_id) VALUES(NEW.id);
END;

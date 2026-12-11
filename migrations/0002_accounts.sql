CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE,
  username TEXT NOT NULL DEFAULT '',
  account_label TEXT NOT NULL DEFAULT '',
  registration_method TEXT NOT NULL,
  password_hash TEXT,
  frozen INTEGER NOT NULL DEFAULT 0 CHECK (frozen IN (0, 1)),
  created_at INTEGER NOT NULL
);

INSERT INTO sqlite_sequence (name, seq)
SELECT 'users', 144 WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'users');

CREATE TABLE IF NOT EXISTS oauth_identities (
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY (provider, subject)
);

CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY,
  verifier TEXT NOT NULL,
  destination TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS email_codes (
  email TEXT NOT NULL,
  purpose TEXT NOT NULL,
  owner INTEGER NOT NULL,
  digest TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (email, purpose, owner)
);

CREATE TABLE IF NOT EXISTS auth_limits (
  key TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  count INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  permissions TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  totp_ciphertext TEXT NOT NULL,
  last_totp_step INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  role_id INTEGER NOT NULL REFERENCES admin_roles(id)
);

CREATE TABLE IF NOT EXISTS sessions (
  digest TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('user', 'admin')),
  actor INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_actor ON sessions(kind, actor);

CREATE TABLE IF NOT EXISTS admin_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  occurred_at INTEGER NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  admin_id INTEGER NOT NULL REFERENCES admins(id),
  admin_username TEXT NOT NULL
);

INSERT INTO app_metadata(key, value) VALUES ('accounts_schema_version', '2')
ON CONFLICT(key) DO NOTHING;

CREATE TABLE IF NOT EXISTS admin_enrollments (
  digest TEXT PRIMARY KEY,
  creator INTEGER REFERENCES admins(id),
  username TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  totp_ciphertext TEXT NOT NULL,
  role_id INTEGER NOT NULL REFERENCES admin_roles(id),
  expires_at INTEGER NOT NULL
);

INSERT INTO admin_roles(id, name, permissions) VALUES (1, 'Owner', '["users.read","users.write","audit.read"]')
ON CONFLICT(id) DO NOTHING;

INSERT INTO admin_roles(id, name, permissions) VALUES (2, 'Read only', '["users.read"]')
ON CONFLICT(id) DO NOTHING;

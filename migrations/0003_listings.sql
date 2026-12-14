CREATE TABLE listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  owner_email TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  submission_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('sell-app','service','sell-account','buy-app','buy-account')),
  title TEXT NOT NULL,
  channel TEXT NOT NULL,
  contact TEXT NOT NULL,
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','hidden','matched','cancelled')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (owner_id, submission_key)
);
CREATE INDEX listings_public_order ON listings(status, kind, created_at DESC, id DESC);
CREATE INDEX listings_owner_order ON listings(owner_id, created_at DESC, id DESC);

UPDATE admin_roles
SET permissions = json_insert(permissions, '$[#]', 'listings.manage')
WHERE id = 1;

INSERT INTO app_metadata(key, value) VALUES ('listings_schema_version', '3');

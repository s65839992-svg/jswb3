ALTER TABLE admins ADD COLUMN created_at INTEGER;
ALTER TABLE admin_roles ADD COLUMN created_at INTEGER;
UPDATE admins SET created_at=(SELECT min(occurred_at) FROM admin_audit WHERE action='admin.create' AND target=admins.username);
INSERT INTO app_metadata(key,value) VALUES ('support_configured','0');
UPDATE app_metadata SET value='11' WHERE key='admin_schema_version';

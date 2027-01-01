-- After s2-consent-review.sql, before enabling any customer access.
CREATE VIEW s2_consent_state AS SELECT m.id,t.version,coalesce(l.id,0) revision,
 CASE WHEN l.step='apply' AND l.version=t.version THEN 'pending'
 WHEN l.step IN ('apply','withdraw','reject') THEN 'blocked'
 WHEN a.account IS NOT NULL OR (l.step='approve' AND l.version=t.version) THEN 'active'
 ELSE 'new' END state
 FROM launch_members m JOIN s2_terms t ON t.version=(SELECT max(version) FROM s2_terms)
 LEFT JOIN s2_acceptances a ON a.account=m.id AND a.version=t.version
 LEFT JOIN s2_consent_log l ON l.id=(SELECT max(id) FROM s2_consent_log WHERE account=m.id);
CREATE TABLE s2_access_events(id INTEGER PRIMARY KEY,account INTEGER NOT NULL REFERENCES users(id),
 step TEXT NOT NULL CHECK(step IN ('pause','request','restore','reject')),actor INTEGER NOT NULL REFERENCES admins(id),
 version INTEGER NOT NULL,expires INTEGER,note TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE INDEX s2_access_latest ON s2_access_events(account,id);
CREATE VIEW s2_access_state AS SELECT c.id,c.version,c.state consent,coalesce(e.id,0) revision,e.actor,e.expires,
 CASE WHEN e.step='request' AND e.version=c.version THEN 'pending'
 WHEN e.step IN ('pause','request','reject') THEN 'paused'
 WHEN e.step='restore' AND (e.expires IS NULL OR e.expires<=unixepoch()) THEN 'expired'
 ELSE 'active' END state FROM s2_consent_state c LEFT JOIN s2_access_events e
 ON e.id=(SELECT max(id) FROM s2_access_events WHERE account=c.id);
CREATE VIEW s2_eligible AS SELECT id FROM s2_access_state WHERE consent='active' AND state='active';
CREATE TRIGGER s2_access_events_UPDATE BEFORE UPDATE ON s2_access_events BEGIN SELECT RAISE(ABORT,'access_immutable'); END;
CREATE TRIGGER s2_access_events_DELETE BEFORE DELETE ON s2_access_events BEGIN SELECT RAISE(ABORT,'access_immutable'); END;
CREATE TRIGGER s2_access_closed BEFORE INSERT ON s2_access_events BEGIN SELECT RAISE(ABORT,'access_closed'); END;

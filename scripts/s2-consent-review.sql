-- Release review only. Add empty consent storage without changing any S1 object or enabling writes.
CREATE TABLE s2_terms(version INTEGER PRIMARY KEY,zh TEXT NOT NULL,en TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE TABLE s2_acceptances(account INTEGER NOT NULL REFERENCES users(id),version INTEGER NOT NULL REFERENCES s2_terms(version),
 locale TEXT NOT NULL CHECK(locale IN ('zh','en')),created INTEGER NOT NULL DEFAULT(unixepoch()),PRIMARY KEY(account,version));
CREATE TABLE s2_consent_log(
 id INTEGER PRIMARY KEY,account INTEGER NOT NULL REFERENCES users(id),version INTEGER NOT NULL REFERENCES s2_terms(version),
 step TEXT NOT NULL CHECK(step IN ('withdraw','apply','approve','reject')),
 locale TEXT NOT NULL,actor INTEGER REFERENCES admins(id),note TEXT NOT NULL,created INTEGER NOT NULL DEFAULT(unixepoch()),
 CHECK((actor IS NULL)=(step IN ('withdraw','apply')))
);
CREATE INDEX s2_consent_account ON s2_consent_log(account,id);
CREATE VIEW s2_consent_audit AS SELECT account,version,'accept' step,locale,NULL actor,created,0 revision FROM s2_acceptances
 UNION ALL SELECT account,version,step,locale,actor,created,id FROM s2_consent_log;
CREATE TRIGGER s2_terms_UPDATE BEFORE UPDATE ON s2_terms BEGIN SELECT RAISE(ABORT,'consent_immutable'); END;
CREATE TRIGGER s2_terms_DELETE BEFORE DELETE ON s2_terms BEGIN SELECT RAISE(ABORT,'consent_immutable'); END;
CREATE TRIGGER s2_acceptances_UPDATE BEFORE UPDATE ON s2_acceptances BEGIN SELECT RAISE(ABORT,'consent_immutable'); END;
CREATE TRIGGER s2_acceptances_DELETE BEFORE DELETE ON s2_acceptances BEGIN SELECT RAISE(ABORT,'consent_immutable'); END;
CREATE TRIGGER s2_consent_log_UPDATE BEFORE UPDATE ON s2_consent_log BEGIN SELECT RAISE(ABORT,'consent_immutable'); END;
CREATE TRIGGER s2_consent_log_DELETE BEFORE DELETE ON s2_consent_log BEGIN SELECT RAISE(ABORT,'consent_immutable'); END;
CREATE TRIGGER s2_terms_closed BEFORE INSERT ON s2_terms BEGIN SELECT RAISE(ABORT,'consent_closed'); END;
CREATE TRIGGER s2_acceptances_closed BEFORE INSERT ON s2_acceptances BEGIN SELECT RAISE(ABORT,'consent_closed'); END;
CREATE TRIGGER s2_consent_log_closed BEFORE INSERT ON s2_consent_log BEGIN SELECT RAISE(ABORT,'consent_closed'); END;

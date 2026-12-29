-- Pending decisions never alter the effective policy. Only a distinct reviewer
-- can release an unchanged request for the current revision within 30 minutes.
CREATE TABLE launch_review_start(base INTEGER PRIMARY KEY);
INSERT INTO launch_review_start SELECT revision FROM launch_current;
CREATE TABLE launch_requests(
 id INTEGER PRIMARY KEY,
 base INTEGER NOT NULL REFERENCES launch_history(revision),
 applicant INTEGER NOT NULL REFERENCES admins(id),
 requested INTEGER NOT NULL DEFAULT(unixepoch()),
 action TEXT NOT NULL CHECK(action IN ('resume','configure')),
 reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 stage TEXT NOT NULL CHECK(stage IN ('sandbox','S0','S1','S2')),
 members TEXT NOT NULL CHECK(json_type(members)='array'),
 trc INTEGER NOT NULL CHECK(trc IN (0,1)),
 stopped TEXT NOT NULL CHECK(json_type(stopped)='array')
);
CREATE INDEX launch_pending ON launch_requests(base,requested);
CREATE TABLE launch_decisions(
 request_id INTEGER PRIMARY KEY REFERENCES launch_requests(id),
 reviewer INTEGER NOT NULL REFERENCES admins(id),
 reviewed INTEGER NOT NULL DEFAULT(unixepoch()),
 verdict TEXT NOT NULL CHECK(verdict IN ('approve','reject')),
 note TEXT NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 200)
);
CREATE VIEW launch_waiting AS SELECT r.* FROM launch_requests r
 JOIN launch_current p ON p.revision=r.base
 WHERE r.requested BETWEEN unixepoch()-1799 AND unixepoch()
 AND NOT EXISTS(SELECT 1 FROM launch_decisions WHERE request_id=r.id);

CREATE TRIGGER launch_request_immutable BEFORE UPDATE ON launch_requests BEGIN
 SELECT RAISE(ABORT,'launch_locked');
END;
CREATE TRIGGER launch_request_keep BEFORE DELETE ON launch_requests BEGIN
 SELECT RAISE(ABORT,'launch_locked');
END;
CREATE TRIGGER launch_decision_immutable BEFORE UPDATE ON launch_decisions BEGIN
 SELECT RAISE(ABORT,'launch_locked');
END;
CREATE TRIGGER launch_decision_keep BEFORE DELETE ON launch_decisions BEGIN
 SELECT RAISE(ABORT,'launch_locked');
END;

CREATE TRIGGER launch_decide AFTER INSERT ON launch_decisions BEGIN
 SELECT RAISE(ABORT,'launch_changed') WHERE NOT EXISTS(
  SELECT 1 FROM launch_requests r JOIN launch_current p ON p.revision=r.base
  JOIN admins a ON a.id=r.applicant AND a.enabled=1 AND a.role_id=1
  JOIN admins b ON b.id=NEW.reviewer AND b.enabled=1 AND b.role_id<>1 AND b.id<>r.applicant
  JOIN admin_roles role ON role.id=b.role_id
  WHERE r.id=NEW.request_id AND r.requested BETWEEN unixepoch()-1799 AND unixepoch()
   AND EXISTS(SELECT 1 FROM json_each(role.permissions) WHERE value='launch.review')
   AND (NEW.verdict='reject' OR r.action='resume' OR NOT EXISTS(
    SELECT 1 FROM json_each(r.members) m LEFT JOIN users u ON u.id=m.value WHERE u.id IS NULL OR u.frozen<>0)));
 INSERT INTO launch_history(revision,actor,reason,stage,members,trc,stopped)
 SELECT base+1,NEW.reviewer,reason,stage,members,trc,stopped FROM launch_requests
 WHERE id=NEW.request_id AND NEW.verdict='approve';
END;

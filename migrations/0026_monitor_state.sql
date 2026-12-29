-- One heartbeat per check. A missing observation never clears a previous incident.
CREATE TABLE monitor_state (
  name TEXT PRIMARY KEY,
  scheduled INTEGER NOT NULL,
  observed INTEGER NOT NULL,
  incident TEXT,
  unavailable INTEGER NOT NULL CHECK(unavailable IN (0,1))
);
CREATE TABLE monitor_transitions (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  scheduled INTEGER NOT NULL,
  incident TEXT,
  unavailable INTEGER NOT NULL
);
CREATE TRIGGER monitor_first_fault AFTER INSERT ON monitor_state
WHEN NEW.incident IS NOT NULL OR NEW.unavailable=1
BEGIN
  INSERT INTO monitor_transitions(name,scheduled,incident,unavailable)
    VALUES(NEW.name,NEW.scheduled,NEW.incident,NEW.unavailable);
END;
CREATE TRIGGER monitor_change AFTER UPDATE ON monitor_state
WHEN NEW.incident IS NOT OLD.incident OR NEW.unavailable<>OLD.unavailable
BEGIN
  INSERT INTO monitor_transitions(name,scheduled,incident,unavailable)
    VALUES(NEW.name,NEW.scheduled,NEW.incident,NEW.unavailable);
END;

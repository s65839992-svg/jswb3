-- Review only. Run once in a transaction after the S1 inventory. No balance or stage changes.
CREATE TABLE s2_event_ids(id INTEGER PRIMARY KEY,network TEXT NOT NULL,tx TEXT NOT NULL,idx INTEGER NOT NULL,UNIQUE(network,tx,idx));
INSERT INTO s2_event_ids(network,tx,idx) SELECT network,tx,event_index FROM chain_events ORDER BY network,tx,event_index;
CREATE TRIGGER s2_event_id AFTER INSERT ON chain_events BEGIN
 INSERT INTO s2_event_ids(network,tx,idx) VALUES(NEW.network,NEW.tx,NEW.event_index) ON CONFLICT DO NOTHING;
END;

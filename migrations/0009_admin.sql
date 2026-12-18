UPDATE admin_roles SET permissions=json_insert(permissions,'$[#]','orders.read','$[#]','settings.manage','$[#]','payments.review') WHERE id=1;
ALTER TABLE chain_events ADD COLUMN decimals INTEGER CHECK(decimals BETWEEN 6 AND 36);
CREATE TABLE payment_reviews (
 network TEXT NOT NULL, tx TEXT NOT NULL, event_index INTEGER NOT NULL,
 reviewer INTEGER NOT NULL REFERENCES admins(id), reviewed INTEGER NOT NULL, note TEXT NOT NULL,
 PRIMARY KEY(network,tx,event_index),
 FOREIGN KEY(network,tx,event_index) REFERENCES chain_events(network,tx,event_index)
);
CREATE TABLE operations (
 id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL CHECK(kind IN ('support','word','link')),
 payload TEXT NOT NULL, updated INTEGER NOT NULL, UNIQUE(kind,payload)
);
INSERT INTO operations(kind,payload,updated) VALUES('link','{"name":"jsweb3.dev","url":"https://jsweb3.dev"}',unixepoch());

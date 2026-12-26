-- No existing order is opted in. Only the staging administrator endpoint inserts.
CREATE TABLE staging_corrections(
 order_id INTEGER PRIMARY KEY REFERENCES orders(id),
 admin_id INTEGER NOT NULL REFERENCES admins(id),
 armed INTEGER NOT NULL,
 micros INTEGER NOT NULL CHECK(micros>0),
 version INTEGER NOT NULL
);
CREATE UNIQUE INDEX one_manual_receipt ON chain_events(order_id) WHERE status='manual';
CREATE VIEW staging_correctable AS
 SELECT * FROM correctable
 UNION ALL
 SELECT e.network,e.tx,e.event_index,e.status,o.id target
 FROM staging_corrections s JOIN orders o ON s.order_id=o.id
 JOIN chain_events e ON e.order_id=o.id AND e.network=o.network AND e.token=o.token AND e.address=o.address
 JOIN listing_matches m ON m.id=o.match_id
 WHERE e.status='manual' AND e.network='BEP20' AND e.final_micros=s.micros
 AND o.payable_amount=s.micros AND s.version=o.price_version AND o.state='pay' AND o.paid_at IS NULL
 AND e.block_time BETWEEN s.armed AND o.deadline
 AND m.payment_evidence_at IS NULL AND m.paid_at IS NULL AND m.cancelled_at IS NULL AND m.expired_at IS NULL
 AND NOT EXISTS(SELECT 1 FROM chain_events x WHERE x.order_id=o.id AND x.rowid<>e.rowid AND x.status<>'duplicate')
 AND NOT EXISTS(SELECT 1 FROM payout_links l WHERE l.network=e.network AND l.tx=e.tx)
 AND NOT EXISTS(SELECT 1 FROM deposit_actions d WHERE d.network=e.network AND
   ((d.tx=e.tx AND d.event_index=e.event_index AND d.state<>'rejected') OR d.refund_tx=e.tx));
INSERT INTO app_metadata(key,value) VALUES('staging_correction_version','21');

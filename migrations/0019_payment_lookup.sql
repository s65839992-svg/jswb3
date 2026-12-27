-- Match the exact expression in apps/orders/payment-slots.js.
CREATE INDEX chain_event_amount_lookup ON chain_events(
 network,token,address,coalesce(final_micros,CAST(substr(amount,1,length(amount)-(decimals-6)) AS INTEGER))
);
INSERT INTO app_metadata(key,value) VALUES('payment_lookup_version','19');

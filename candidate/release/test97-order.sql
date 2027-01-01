-- Synthetic 0.24 XUSDT principal, 0.002359 platform discount. One isolated order only.
INSERT INTO invitations(id,creator,recipient,buyer,seller,submission,terms,principal,payer,created_at)
 SELECT 1,1,2,1,2,'test97-e6279b4','{"kind":"app","agreedFee":7200}',240000,'seller',unixepoch()
 FROM test97_window WHERE id=1 AND until_ts>unixepoch()+3000 AND last_ok>=unixepoch()-180 AND failure IS NULL
 AND EXISTS(SELECT 1 FROM app_metadata WHERE key='environment' AND value='s2-isolated')
 AND EXISTS(SELECT 1 FROM scan_progress WHERE network='BEP20' AND token='0xc41dccd9e632e1cca2b992c9301e5447ad5122e2'
 AND address='0xc9ef170c1a5ed1012ca1ffec7bf61ef9c92bcae0' AND covered_at BETWEEN unixepoch()-180 AND unixepoch())
 AND NOT EXISTS(SELECT 1 FROM chain_events WHERE final_micros=237641);
UPDATE invitations SET accepted_at=unixepoch() WHERE id=1 AND accepted_at IS NULL AND submission='test97-e6279b4';
UPDATE orders SET state='pay',network='BEP20',token='0xc41dccd9e632e1cca2b992c9301e5447ad5122e2',
 address='0xc9ef170c1a5ed1012ca1ffec7bf61ef9c92bcae0',starts_at=unixepoch(),coupon_discount=2359,payable_amount=237641
 WHERE invitation_id=1 AND state='ready' AND EXISTS(SELECT 1 FROM invitations WHERE id=1 AND submission='test97-e6279b4');
SELECT id,state,starts_at,deadline,payable_amount FROM orders;

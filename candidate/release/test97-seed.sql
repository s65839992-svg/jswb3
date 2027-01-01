-- Only for the new empty closed test97 database, never the shared staging service.
CREATE TABLE test97_window(id INTEGER PRIMARY KEY CHECK(id=1), start_height INTEGER NOT NULL, until_ts INTEGER NOT NULL, last_ok INTEGER, failure TEXT);
INSERT INTO test97_window VALUES(
 CASE WHEN EXISTS(SELECT 1 FROM app_metadata WHERE key='environment' AND value='s2-isolated')
 AND EXISTS(SELECT 1 FROM s2_install23 WHERE marker='s2-isolated')
 AND NOT EXISTS(SELECT 1 FROM users) AND NOT EXISTS(SELECT 1 FROM orders)
 AND EXISTS(SELECT 1 FROM launch_current WHERE stage='S1' AND revision=0) THEN 1 ELSE 0 END,
 151667566,unixepoch()+5400,NULL,NULL);
UPDATE admin_roles SET permissions='["launch.review","finance.read"]' WHERE id=2;
INSERT INTO admins(username,password_hash,totp_ciphertext,last_totp_step,role_id) VALUES
 ('test97-maker','disabled','disabled',1,1),('test97-review','disabled','disabled',1,2);
WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n<20)
 INSERT INTO users(id,email,registration_method,created_at) SELECT n,n||'@example.test','email',unixepoch() FROM ids;
INSERT INTO s2_terms(version,zh,en) VALUES(1,'仅限隔离测试','Testnet only');
INSERT INTO s2_acceptances(account,version,locale) SELECT id,1,'zh' FROM users;
INSERT INTO s2_closes(day,version,actor,summary,note)
 SELECT date('now','-1 day'),1,1,json_object('day',date('now','-1 day'),'issues',json_array(),'businessRows',0,'status','awaiting_review'),'empty synthetic fixture';
INSERT INTO s2_reviews(close_id,reviewer,verdict,note) VALUES(1,2,'approve','simulated review only');
INSERT INTO launch_requests(base,applicant,action,reason,stage,members,trc,stopped)
 SELECT 0,1,'configure','isolated XUSDT fixture','S2',json_group_array(id),0,'[]' FROM users;
INSERT INTO launch_decisions(request_id,reviewer,verdict,note) VALUES(1,2,'approve','isolated simulation only');
SELECT stage,(SELECT count(*) FROM s2_eligible) eligible FROM launch_current;

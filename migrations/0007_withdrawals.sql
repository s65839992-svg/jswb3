-- Only isolated simulator accounts may receive staging fixtures. No application write endpoint.
CREATE TABLE staging_credits (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 10000000),
  reference TEXT NOT NULL UNIQUE,
  created INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TRIGGER staging_only BEFORE INSERT ON staging_credits
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM users WHERE id=NEW.user_id AND email GLOB 'delivered+jswb5-*@resend.dev')
    THEN RAISE(ABORT,'not a simulator') END;
END;

CREATE TABLE withdrawals (
  id INTEGER PRIMARY KEY,
  applicant INTEGER NOT NULL REFERENCES users(id),
  submission TEXT NOT NULL,
  network TEXT NOT NULL CHECK(network IN ('BEP20','TRC20')),
  token TEXT NOT NULL,
  sender TEXT NOT NULL,
  recipient TEXT NOT NULL CHECK(recipient<>sender),
  amount INTEGER NOT NULL CHECK(amount>2500000),
  fee INTEGER NOT NULL DEFAULT 2500000 CHECK(fee=2500000),
  created INTEGER NOT NULL DEFAULT (unixepoch()),
  updated INTEGER NOT NULL DEFAULT (unixepoch()),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','processing','broadcast','checking','paid','released')),
  operator INTEGER REFERENCES admins(id),
  handler INTEGER REFERENCES admins(id),
  started INTEGER,
  tx TEXT,
  note TEXT NOT NULL DEFAULT '',
  checked INTEGER NOT NULL DEFAULT 0,
  confirmed_block INTEGER,
  UNIQUE(applicant,submission),
  UNIQUE(network,tx),
  CHECK(status!='paid' OR (tx IS NOT NULL AND confirmed_block IS NOT NULL))
);
CREATE INDEX withdrawal_owner ON withdrawals(applicant,created DESC,id DESC);
CREATE INDEX payout_queue ON withdrawals(status,checked);
CREATE TABLE withdrawal_events (
  id INTEGER PRIMARY KEY,
  withdrawal INTEGER NOT NULL REFERENCES withdrawals(id),
  status TEXT NOT NULL,
  occurred INTEGER NOT NULL,
  actor INTEGER REFERENCES admins(id),
  actor_name TEXT NOT NULL,
  tx TEXT,
  note TEXT NOT NULL
);
CREATE INDEX events_by_request ON withdrawal_events(withdrawal,id);
CREATE VIEW funds AS
WITH earned AS (
  SELECT beneficiary AS uid,credit FROM settlements
  UNION ALL SELECT user_id,amount FROM staging_credits
), balances AS (
  SELECT uid,sum(credit) income FROM earned GROUP BY uid
), debits AS (
  SELECT applicant,sum(CASE WHEN status='paid' THEN amount ELSE 0 END) spent,
    sum(CASE WHEN status='paid' THEN fee ELSE 0 END) fees,
    sum(CASE WHEN status NOT IN ('paid','released') THEN amount ELSE 0 END) held
  FROM withdrawals GROUP BY applicant
)
SELECT u.id,coalesce(income,0)-coalesce(spent,0)-coalesce(held,0) available,
  coalesce(held,0) reserved,coalesce(spent,0) withdrawn,coalesce(fees,0) fees
FROM users u LEFT JOIN balances b ON b.uid=u.id LEFT JOIN debits d ON d.applicant=u.id;

CREATE TRIGGER reserve_log AFTER INSERT ON withdrawals
BEGIN
  INSERT INTO withdrawal_events(withdrawal,status,occurred,actor_name,note)
    VALUES(NEW.id,NEW.status,NEW.created,'U'||printf('%05d',NEW.applicant),'');
  INSERT INTO order_mail(recipient_id,event,source_id) VALUES(NEW.applicant,'withdraw_requested',NEW.id);
END;
CREATE TRIGGER withdrawal_log AFTER UPDATE OF status,tx ON withdrawals
WHEN OLD.status<>NEW.status OR OLD.tx IS NOT NEW.tx
BEGIN
  INSERT INTO withdrawal_events(withdrawal,status,occurred,actor,actor_name,tx,note)
    VALUES(NEW.id,NEW.status,NEW.updated,NEW.operator,coalesce((SELECT username FROM admins WHERE id=NEW.operator),'系统'),NEW.tx,NEW.note);
  INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username)
    SELECT NEW.updated,'withdraw.'||NEW.status,'withdrawal '||NEW.id,id,username FROM admins WHERE id=NEW.operator;
  INSERT OR IGNORE INTO order_mail(recipient_id,event,source_id)
    SELECT NEW.applicant,'withdraw_'||NEW.status,NEW.id WHERE NEW.status IN ('released','paid','checking');
END;
UPDATE admin_roles SET permissions=json_insert(permissions,'$[#]','finance.read','$[#]','withdrawals.review','$[#]','withdrawals.manage') WHERE id=1;
INSERT INTO app_metadata VALUES('withdrawals_schema_version','7');

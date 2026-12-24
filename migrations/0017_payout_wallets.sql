-- The environment address remains the fallback. Never infer authorization from old payouts.
CREATE TABLE payout_wallets (
  id INTEGER PRIMARY KEY,
  network TEXT NOT NULL CHECK(network IN ('BEP20','TRC20')),
  token TEXT NOT NULL,
  address TEXT NOT NULL CHECK(length(address)=42 AND address=lower(address) AND address<>token),
  preferred INTEGER NOT NULL CHECK(preferred IN (0,1)),
  added INTEGER NOT NULL DEFAULT (unixepoch()),
  creator INTEGER NOT NULL REFERENCES admins(id),
  revoked INTEGER,
  revoker INTEGER REFERENCES admins(id)
);
CREATE UNIQUE INDEX active_wallet ON payout_wallets(network,token,address) WHERE revoked IS NULL;
CREATE TRIGGER wallet_added AFTER INSERT ON payout_wallets BEGIN
  INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username)
  SELECT NEW.added,'wallet.add',NEW.network||' #'||NEW.id,id,username FROM admins WHERE id=NEW.creator;
END;
CREATE TRIGGER wallet_revoked AFTER UPDATE OF revoked ON payout_wallets WHEN OLD.revoked IS NULL BEGIN
  INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username)
  SELECT NEW.revoked,'wallet.revoke',NEW.network||' #'||NEW.id,id,username FROM admins WHERE id=NEW.revoker;
END;
ALTER TABLE withdrawals ADD COLUMN suggested TEXT;
ALTER TABLE withdrawals ADD COLUMN actual_sender TEXT;
ALTER TABLE withdrawals ADD COLUMN verified_wallet INTEGER REFERENCES payout_wallets(id);
-- Exception approvals are scoped to a specific finalized transfer, never an address grant.
CREATE TABLE payout_reviews(
  withdrawal INTEGER NOT NULL REFERENCES withdrawals(id),
  tx TEXT NOT NULL,
  sender TEXT NOT NULL,
  block INTEGER NOT NULL,
  stage TEXT NOT NULL CHECK(stage IN ('attest','countersign')),
  actor INTEGER NOT NULL REFERENCES admins(id),
  reason TEXT NOT NULL,
  created INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(withdrawal,stage),
  UNIQUE(withdrawal,actor)
);
CREATE TRIGGER payout_review_log AFTER INSERT ON payout_reviews BEGIN
  INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username)
  SELECT NEW.created,'withdraw.'||NEW.stage,'withdrawal '||NEW.withdrawal,id,username FROM admins WHERE id=NEW.actor;
END;
INSERT INTO app_metadata(key,value) VALUES ('payout_version','17');

// Large fixture restricted to a private in-memory SQLite instance.
// Never export executable batches or accept a caller-provided database.
import {DatabaseSync} from "node:sqlite";
const setup=`CREATE TABLE credits(id INTEGER PRIMARY KEY,uid INTEGER,amount INTEGER);
CREATE TABLE holds(id INTEGER PRIMARY KEY,uid INTEGER,amount INTEGER);
CREATE TABLE audit(id INTEGER PRIMARY KEY,uid INTEGER,amount INTEGER);
CREATE TRIGGER record AFTER INSERT ON holds BEGIN INSERT INTO audit VALUES(new.id,new.uid,new.amount); END;
WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<100000) INSERT INTO credits SELECT i,(i-1)%10000+1,4500000 FROM n;
CREATE INDEX byuser ON credits(uid);
CREATE INDEX byholder ON holds(uid);
SELECT count(*) n,sum(amount) total FROM credits;
WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<10000)
INSERT INTO holds SELECT i,i,3000000 FROM n;`;
const audit=`SELECT (SELECT count(*) FROM credits) credits,(SELECT count(*) FROM holds) holds,(SELECT count(*) FROM audit) audits,(SELECT count(*) FROM holds h LEFT JOIN audit a ON h.id=a.id WHERE h.uid IS NOT a.uid OR h.amount IS NOT a.amount OR h.uid<>(h.id-1)%10000+1 OR h.amount<>3000000) bad,(SELECT sum(amount) FROM holds) total,(SELECT count(*) FROM (SELECT uid FROM credits GROUP BY uid HAVING sum(amount)<>45000000)) wrong`;

function write(i){
  const uid=(i-1)%10000+1;
  return `INSERT OR IGNORE INTO holds SELECT ${i},${uid},3000000
    WHERE (SELECT sum(amount) FROM credits WHERE uid=${uid})>=3000000+
      (SELECT coalesce(sum(amount),0) FROM holds WHERE uid=${uid})`;
}
const waves=Array.from({length:6},(_,w)=>{
  const start=10001+w*4;
  return [write(start),write(start+1),write(start+2),write(start+3),write(1),
    "SELECT sum(amount) FROM credits WHERE uid="+((start+5)%10000),
    "SELECT * FROM holds WHERE uid="+((start+6)%10000),
    "SELECT * FROM audit ORDER BY id DESC LIMIT 10"];
});
const replay=waves.flatMap(w=>w.slice(0,4)).join(";");

export function localFixture(){
  const db=new DatabaseSync(":memory:");
  try{
    db.exec(setup);
    for(const wave of waves)for(const sql of wave)db.exec(sql);
    db.exec(replay);
    return db.prepare(audit).get();
  }finally{db.close();}
}

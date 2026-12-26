import test from 'node:test';
import assert from 'node:assert/strict';
import {observedPayment} from '../apps/orders/payment-slots.js';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';

test("0019 indexed payment lookup agrees with the original exclusion set",t=>{
  const db=new DatabaseSync(':memory:');
  for(const file of readdirSync("migrations").sort().filter(f=>f.endsWith(".sql")&&f<"0019"))db.exec(readFileSync("migrations/"+file,"utf8"));
  db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<50000)
  INSERT INTO chain_events(network,tx,event_index,block_height,block_time,token,address,amount,status,decimals,final_micros)
  SELECT 'BEP20',printf('tx%d',i),0,i,1,'token','base',cast(i*1000000 as text)||'000000000000','unassigned',18,CASE WHEN i%2=0 THEN i*1000000 END FROM n`);

  t.after(()=>db.close());
  const legacy=db.prepare(`SELECT ? NOT IN (
    SELECT coalesce(final_micros,CAST(substr(amount,1,length(amount)-(decimals-6)) AS INTEGER))
    FROM chain_events WHERE network='BEP20' AND token='token' AND address='base'
      AND (final_micros IS NOT NULL OR (decimals IS NOT NULL AND length(amount)>decimals-6
        AND substr(amount,length(amount)-(decimals-6)+1)=substr('000000000000000000000000000000',1,decimals-6)))
  ) AS free`);
  const sql="SELECT NOT EXISTS ("+observedPayment("'BEP20'","'token'","'base'","?1")+") AS free";
  const samples=Array.from({length:60},(_,i)=>(i+1)*1000000+Number(i%3===2));
  function measure(stmt){
    const times=[];
    const result=samples.map(n=>{
      const started=performance.now();
      const value=stmt.get(n).free;
      times.push(performance.now()-started);
      return value;
    });
    return {result,p95:times.sort((a,b)=>a-b)[56].toFixed(4)};
  }
  const before=measure(legacy);
  const migration=readFileSync("migrations/0019_payment_lookup.sql","utf8");
  db.exec("BEGIN;"+migration+"ROLLBACK;");
  db.exec(migration);
  assert.match(db.prepare("EXPLAIN QUERY PLAN "+sql).all({"1":1}).map(r=>r.detail).join(" "),/SEARCH .*chain_event_amount_lookup.*<expr>=/);
  const query=db.prepare(sql);
  const indexed={get:n=>query.get({"1":n})};
  const after=measure(indexed);
  assert.deepEqual(after.result,before.result);
  assert.deepEqual(after.result,samples.map(n=>Number(n%1000000!==0)));
  t.diagnostic("50k events, 60 lookups, local SQLite P95 ms "+before.p95+" -> "+after.p95);
  for(const [i,decimals,raw,expected] of [[1,6,"7",0],[2,18,"8000000000001",1],[3,36,"9"+"0".repeat(30),0]]){
    db.prepare(`INSERT INTO chain_events(network,tx,event_index,block_height,block_time,token,address,amount,status,decimals)
      VALUES('BEP20',?,0,1,1,'token','base',?,'unassigned',?)`).run("extra"+i,raw,decimals);
    assert.equal(indexed.get(i+6).free,expected);
  }
  for(const [i,raw] of ["11","12"+"0".repeat(12),"13"+"0".repeat(30)].entries()){
    db.prepare(`INSERT INTO chain_events(network,tx,event_index,block_height,block_time,token,address,amount,status)
      VALUES('BEP20',?,0,1,1,'token','base',?,'unassigned')`).run("unknown"+i,raw);
    assert.equal(indexed.get(i+11).free,0,"legacy raw transfer must exclude a possible exact match");
  }
  assert.equal(indexed.get(14).free,1);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
});

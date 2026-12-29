// An isolated simulator, with its own fixed balance and synthetic policies.
// No wallet, network client, Worker binding or wallet keys.
import {generateKeyPairSync,sign} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
if(!process.send || !process.permission || process.permission.has("child") ||
   process.permission.has("worker") || process.permission.has("fs.write","/"))throw Error("Isolation required");
// Logical UTC day fixed at launch for deterministic rollover tests.
const day=Number(process.argv[3]);
if(!Number.isSafeInteger(day)||day<0)throw Error("Fixture day required");
const db=new DatabaseSync(process.argv[2]);
db.exec(`CREATE TABLE IF NOT EXISTS holds(
  sequence INTEGER PRIMARY KEY,id TEXT UNIQUE NOT NULL,amount INTEGER NOT NULL,
  reviewer TEXT NOT NULL,operator TEXT NOT NULL,day INTEGER NOT NULL)`);
const hold=db.prepare(`INSERT INTO holds(id,amount,reviewer,operator,day)
  SELECT ?1,?2,?3,?4,?5 WHERE ?3<>?4 AND ?2 BETWEEN 1 AND 3000000
    AND ?2+(SELECT coalesce(sum(amount),0) FROM holds WHERE day=?5)<=6000000
    AND ?2+(SELECT coalesce(sum(amount),0) FROM holds)<=10000000
  ON CONFLICT(id) DO NOTHING RETURNING sequence,id,amount`);
const existing=db.prepare("SELECT sequence,id,amount FROM holds WHERE id=? AND amount=? AND reviewer=? AND operator=?");
const roles=new Set(["demo-A","demo-B","demo-C"]);
const {publicKey,privateKey}=generateKeyPairSync("ed25519");
process.send({ready:true,pid:process.pid,publicKey:publicKey.export({format:"jwk"})});
process.on("message",item=>{
  if(!item||Object.keys(item).sort().join()!=="amount,id,operator,reviewer"||
     typeof item.id!=="string"||!/^fixture-[0-9]{1,6}$/.test(item.id)||
     !Number.isSafeInteger(item.amount)||!roles.has(item.reviewer)||!roles.has(item.operator)){
    process.send({error:"invalid_fixture"});return;
  }
  const args=[item.id,item.amount,item.reviewer,item.operator];
  const row=hold.get(Object.fromEntries([...args,day].map((v,i)=>[i+1,v])));
  const held=row??existing.get(...args);
  if(!held){process.send({error:"denied"});return;}
  const record=JSON.stringify(["jswb3-isolated-hold-v1",held.sequence,held.id,held.amount]);
  process.send({...held,proof:sign(null,Buffer.from(record),privateKey).toString("base64")});
});

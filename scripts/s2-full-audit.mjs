// Offline only. No remote bindings, transaction signing or writes to the source.
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";

const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const fields=["delta","held","spent","fees"];
const zero=()=>[0,0,0,0];
const key=r=>JSON.stringify([r.source,r.kind,r.ref,r.account,r.source==="chain"?r.tx:null]);
const shape=r=>JSON.stringify([r.ts,...fields.map(f=>r[f]),r.tx,r.status,r.raw,r.decimals]);
function index(rows){
  const map=new Map();
  for(const r of rows){
    assert.ok(["ledger","chain","withdrawal","deposit"].includes(r.source)&&typeof r.kind==="string"&&
      Number.isSafeInteger(r.ref)&&(r.account===null||Number.isSafeInteger(r.account))&&Number.isSafeInteger(r.ts)&&
      fields.every(f=>Number.isSafeInteger(r[f])||(r.source==="chain"&&f==="delta"&&r.delta===null))&&(r.tx===null||typeof r.tx==="string")&&
      (r.status===null||typeof r.status==="string"),"invalid_row");
    assert.ok(!map.has(key(r)),"duplicate");
    map.set(key(r),r);
  }
  return map;
}
export function capture(db){
  db.exec("BEGIN");
  try{
    assert.equal(db.prepare("SELECT value FROM app_metadata WHERE key='environment'").get()?.value,"s2-isolated");
    const rows=db.prepare("SELECT * FROM s2_full_flow ORDER BY ts,source,kind,ref,account").all();
    const balances=db.prepare("SELECT id,available,reserved,withdrawn,fees,mismatch FROM s2_balances ORDER BY id").all();
    return {rows,balances};
  }finally{db.exec("ROLLBACK");}
}
function roll(rows){
  const byDay=new Map(),accounts=new Map();
  const total=zero();
  for(const r of [...rows].sort((a,b)=>a.ts-b.ts)){
    const day=new Date(r.ts*1000).toISOString().slice(0,10);
    if(!byDay.has(day))byDay.set(day,{day,opening:[...total],closing:[...total],count:0});
    const record=byDay.get(day);
    record.count++;
    if(r.source!=="ledger")continue;
    const balance=accounts.get(r.account)??zero();
    fields.forEach((field,i)=>{
      total[i]+=r[field];balance[i]+=r[field];
      assert.ok(Number.isSafeInteger(total[i])&&Number.isSafeInteger(balance[i]),"overflow");
    });
    accounts.set(r.account,balance);
    record.closing=[...total];
  }
  return {days:[...byDay.values()],accounts};
}
export function reconcileFull(local,external){
  assert.equal(external.source,"fixture-full-97");
  const a=index(local.rows),b=index(external.rows),differences=[];
  for(const id of new Set([...a.keys(),...b.keys()])){
    const reason=!a.has(id)?"external_only":!b.has(id)?"local_only":shape(a.get(id))!==shape(b.get(id))?"changed":null;
    if(reason)differences.push({id,reason,local:a.get(id)??null,external:b.get(id)??null});
  }
  const {days,accounts}=roll(local.rows),peer=roll(external.rows);
  const mismatches=[];
  for(const r of local.balances){
    const expected=accounts.get(r.id)??zero();
    if(r.mismatch||[r.available,r.reserved,r.withdrawn,r.fees].some((n,i)=>n!==expected[i]))mismatches.push(r.id);
    accounts.delete(r.id);
  }
  mismatches.push(...accounts.keys());
  const carryOK=JSON.stringify(days)===JSON.stringify(peer.days);
  return {ok:carryOK&&!differences.length&&!mismatches.length,days,externalDays:peer.days,differences,mismatches};
}

const put=(dir,name,bytes)=>writeFileSync(join(dir,name),bytes,{flag:"wx",mode:0o600});
export function writeVolumes(snapshot,dir){
  index(snapshot.rows);
  mkdirSync(dir,{mode:0o700});
  let previous=null;
  const parts=[];
  for(const [name,rows] of Object.entries({rows:snapshot.rows,balances:snapshot.balances})){
    for(let offset=0;offset<rows.length;offset+=500){
      const number=parts.length+1;
      const bytes=JSON.stringify({number,name,previous,offset,rows:rows.slice(offset,offset+500)});
      put(dir,number+".json",bytes);
      previous=hash(bytes);
      parts.push(previous);
    }
  }
  const manifest=JSON.stringify({version:1,rows:snapshot.rows.length,balances:snapshot.balances.length,parts});
  put(dir,"manifest.json",manifest);
  return hash(manifest);
}
export function restoreVolumes(dir,expected,{signal}={}){
  const manifest=readFileSync(join(dir,"manifest.json"));
  assert.equal(hash(manifest),expected,"manifest");
  const {version,rows,balances,parts}=JSON.parse(manifest);
  assert.equal(version,1);
  const copy={rows:[],balances:[]};
  let previous=null;
  for(const [i,checksum] of parts.entries()){
    signal?.throwIfAborted();
    const bytes=readFileSync(join(dir,(i+1)+".json"));
    assert.equal(hash(bytes),checksum,"part");
    const part=JSON.parse(bytes);
    assert.ok(["rows","balances"].includes(part.name)&&part.number===i+1&&part.previous===previous&&
      part.offset===copy[part.name].length&&part.rows.length>0&&part.rows.length<=500,"sequence");
    copy[part.name].push(...part.rows);
    previous=checksum;
  }
  assert.equal(copy.rows.length,rows);assert.equal(copy.balances.length,balances);
  index(copy.rows);
  return copy;
}

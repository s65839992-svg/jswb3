import {DatabaseSync} from "node:sqlite";
import {schema,handle,run} from "../scripts/isolated/write39.mjs";
import test from "node:test";
import assert from "node:assert/strict";
test("bounded contention requires complete previous window, unique claims and a fresh budget",async t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 const setup=n=>schema(n).forEach(sql=>db.exec(sql.replace("date('now')='2026-12-29'","1")));
 setup(1);setup(2);
 assert.equal(db.prepare("SELECT count(*) n FROM b17_write39_2").get().n,0);
 const mock={prepare:sql=>({bind:id=>({all:()=>{
   const results=db.prepare(sql).all({1:id});
   return {results,meta:{rows_read:1,rows_written:results.length}};
 }})})};
 const send=(url,opts)=>handle(new Request(url,opts),mock,{key:"test",end:Date.now()+10000});
 assert.throws(()=>schema(5));
 await assert.rejects(run("test",2,send,0),/Stopped/);
 const result=await run("test",1,send,0);
 assert.equal(result.written,216);assert.equal(result.requests,648);
 await assert.rejects(run("test",1,send,0),/Stopped/);
 db.exec("DROP TABLE b17_write39_2");setup(2);
 db.exec("UPDATE b17_write39_2 SET created=unixepoch()-110");
 await assert.rejects(run("test",2,send,0),/Stopped/);
 await assert.rejects(run("wrong",2,send,0),/Route/);
});

import {restoreMixed} from "../scripts/isolated/restore-mixed.mjs";
test("a cold replay requires a complete 216-row window",()=>{
 const rows=Array.from({length:216},(_,i)=>[i+1,1000000]);
 assert.equal(restoreMixed(rows,216).total,216000000);
 assert.throws(()=>restoreMixed(rows.slice(1),216));
 rows[0][1]--;
 rows[1][1]++;
 assert.throws(()=>restoreMixed(rows,216));
});

import {sinkModule} from "../scripts/isolated/watch-receipt39.mjs";
import {randomUUID} from "node:crypto";
test("watch replay binds recovery to one source and tolerates a lost ACK",async t=>{
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE b17_ack39_budget AS SELECT unixepoch() started,40 reserved;
    CREATE TABLE b17_ack39(health TEXT PRIMARY KEY,token TEXT UNIQUE NOT NULL,seen INTEGER NOT NULL)`);
  const DB={prepare:sql=>({bind:(a,b,c)=>({first:()=>sql.includes("?1")?db.prepare(sql).get({1:a,2:b,3:c}):db.prepare(sql).get(a,b,c)})})};
  const key="a".repeat(64),source=randomUUID();
  const {default:sink}=await import("data:text/javascript,"+encodeURIComponent(sinkModule(key,Date.now()+60000)));
  async function replay(ok,id=source){
    const token="staging-"+id+(ok?"-2":"-1");
    const response=await sink.fetch(new Request("https://example.invalid/receipt",{
      method:"POST",headers:{"X-Sample":key,"Idempotency-Key":token},
      body:JSON.stringify({key:token,environment:"staging",name:"watch_target",
        health:ok?"ok":"unavailable",seen:ok?1798428420000:1798428120000})
    }),{DB});
    if(response.ok)assert.equal((await response.json()).ack,token);
    return response.status;
  }
  assert.equal(await replay(true),409);
  assert.equal(await replay(false),200);
  assert.equal(await replay(false),200);
  assert.equal(await replay(true,randomUUID()),409);
  assert.equal(await replay(true),200);
  assert.equal(db.prepare("SELECT count(*) n FROM b17_ack39").get().n,2);
});

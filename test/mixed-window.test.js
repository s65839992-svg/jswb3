import test from "node:test";
import assert from "node:assert/strict";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {readFileSync} from "node:fs";
import {schema,mixedModule,run} from "../scripts/isolated/mixed-window.mjs";
test("mixed window accepts one per four requests, refuses replay, skipped ids and stale budget",async t=>{
 const key="a".repeat(64);
 const mf=new Miniflare(convertV4MiniflareOptions({modules:[
   {type:"ESModule",path:"mix.js",contents:mixedModule(key,Date.now()+60000)},
   {type:"ESModule",path:"app.js",contents:readFileSync(".cloudflare/output/v1/workers/default/bundle/index.js","utf8")}],
   d1Databases:["DB"],compatibilityDate:"2026-12-10",compatibilityFlags:["nodejs_compat"]}));
 t.after(()=>mf.dispose());
 const db=await mf.getD1Database("DB");
 await db.batch(["CREATE TABLE app_metadata(key TEXT PRIMARY KEY,value TEXT)",
   "INSERT INTO app_metadata VALUES('schema_version','1'),('accounts_schema_version','2')",
   "CREATE TABLE operations(id INTEGER,kind TEXT,payload TEXT,updated INTEGER)",
   "CREATE TABLE b17_watch25_budget AS SELECT unixepoch() started,120 reserved",...schema].map(q=>db.prepare(q)));
 const send=(url,{method,headers})=>mf.dispatchFetch(url,{method,headers});
 const post=n=>send("https://fixture.invalid/hold/"+n,{method:"POST",headers:{"X-Sample":key}});
 assert.equal((await (await post(2)).json()).result,0);
 assert.equal((await post(62)).status,404);
 await db.prepare("UPDATE b17_mix26_budget SET started=1").run();
 assert.equal((await (await post(1)).json()).result,0);
 await db.prepare("UPDATE b17_mix26_budget SET started=unixepoch()").run();
 const result=await run(key,send,0);
 assert.equal(result.written,61);
 assert.equal(result.reads.n,367);
 assert.equal((await (await post(1)).json()).result,0);
 await assert.rejects(run(key,send,0),/Unexpected wave/);
});

import {restoreMixed} from "../scripts/isolated/restore-mixed.mjs";
test("restore refuses gaps, duplicate IDs and equal-total substitution",()=>{
 const rows=Array.from({length:31},(_,i)=>[i+1,1000000]);
 assert.throws(()=>restoreMixed(rows,61));
 assert.equal(restoreMixed(Array.from({length:61},(_,i)=>[i+1,1000000]),61).total,61000000);
 assert.equal(restoreMixed(rows).total,31000000);
 assert.throws(()=>restoreMixed(rows.slice(1)));
 assert.throws(()=>restoreMixed([rows[1],...rows.slice(1)]));
 assert.throws(()=>restoreMixed([[1,999999],[2,1000001],...rows.slice(2)]));
});

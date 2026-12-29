import assert from "node:assert/strict";
import test from "node:test";
import {soakModule,run} from "../scripts/isolated/read-soak.mjs";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {readFileSync} from "node:fs";
test("anonymous soak refuses unbounded access and stops on writes",async t=>{
 const key="b".repeat(64);
 const mf=new Miniflare(convertV4MiniflareOptions({modules:[
   {type:"ESModule",path:"soak.js",contents:soakModule(key,Date.now()+90000)},
   {type:"ESModule",path:"app.js",contents:readFileSync(".cloudflare/output/v1/workers/default/bundle/index.js","utf8")}],
   d1Databases:["DB"],compatibilityDate:"2026-12-10",compatibilityFlags:["nodejs_compat"]}));
 t.after(()=>mf.dispose());
 const db=await mf.getD1Database("DB");
 await db.batch(["CREATE TABLE app_metadata(key TEXT PRIMARY KEY,value TEXT)",
   "INSERT INTO app_metadata VALUES('schema_version','1'),('accounts_schema_version','2')",
   "CREATE TABLE operations(id INTEGER,kind TEXT,payload TEXT,updated INTEGER)",
   "CREATE TABLE b17v37_launch_usage AS SELECT 1 buyer,2 seller,1000000000 amount"].map(q=>db.prepare(q)));
 const send=(url,opts)=>mf.dispatchFetch(url,{headers:opts.headers});
 assert.equal((await run(key,send,1)).written,0);
 await assert.rejects(run("bad",send,1),/404/);
 await assert.rejects(run(key,async()=>Response.json({ok:true,queries:1,written:1,read:1}),1),/Invalid sample/);
});

import {sinkModule} from "../scripts/isolated/receipt-drill.mjs";
import {drill} from "../scripts/isolated/relay-drill.mjs";
test("receipt sink caps writes, retries a lost ack and rejects another incident",async t=>{
 const key="a".repeat(64);
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:sinkModule(key,Date.now()+60000),
   d1Databases:["DB"],compatibilityDate:"2026-12-10"}));
 t.after(()=>mf.dispose());
 const db=await mf.getD1Database("DB");
 await db.batch(["CREATE TABLE b17_receipt_budget24 AS SELECT unixepoch() started,40 reserved",
   "CREATE TABLE b17_receipts24(health TEXT PRIMARY KEY,token TEXT UNIQUE,seen INTEGER)"].map(q=>db.prepare(q)));
 const send=(url,init)=>mf.dispatchFetch(String(url),{method:"POST",body:init.body,headers:{...init.headers,"X-Sample":key}});
 const url="https://fixture.invalid/receipt";
 assert.deepEqual(await drill(url,send),{attempts:3,confirmed:2,unique:2});
 await assert.rejects(drill(url,send));
 assert.equal(await db.prepare("SELECT count(*) n FROM b17_receipts24").first("n"),2);
});

import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { Miniflare,convertV4MiniflareOptions } from "miniflare";
import { sendMatchNotifications } from "../apps/matching/notifications.js";

test("D1 mail backlog drains after throttling with stable retry keys",async t=>{
  const runtime=new Miniflare(convertV4MiniflareOptions({
    script:"export default {fetch(){return new Response()}}",modules:true,
    compatibilityDate:"2026-12-10",d1Databases:["DB"]
  }));
  t.after(()=>runtime.dispose());
  const db=await runtime.getD1Database("DB");
  await db.batch([
    "CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT)",
    "INSERT INTO users VALUES(1,'fixture@example.test')",
    ...["order_mail","match_notifications"].flatMap((table,i)=>[
      `CREATE TABLE ${table}(id INTEGER PRIMARY KEY,${i?"match_id":"source_id"} INTEGER,recipient_id INTEGER,event TEXT,sent_at INTEGER,attempted_at INTEGER)`,
      `WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<200)
        INSERT INTO ${table} SELECT i,i,1,'${i?"matched":"payment"}',NULL,1 FROM seq`
    ])
  ].map(s=>db.prepare(s)));
  const migration=await readFile("migrations/0024_notification_queue.sql","utf8");
  await db.batch(migration.trim().split(";").filter(Boolean).map(sql=>db.prepare(sql)));
  let reads=0;
  const measured={prepare(sql){
    const stmt=db.prepare(sql);
    return {bind(...args){
      const s=stmt.bind(...args);
      async function run(){
        const response=await s.all();
        reads+=response.meta.rows_read;
        return response;
      }
      return {all:run,run,first:async()=> (await run()).results[0]};
    }};
  }};
  const delivered=new Set(),limited=new Set(),times=[];
  t.mock.method(globalThis,"fetch",async(_,init)=>{
    const key=init.headers["Idempotency-Key"];
    if(times.length===0){limited.add(key);return new Response(null,{status:429});}
    if(delivered.has(key)) delivered.add("duplicate");
    delivered.add(key);
    return new Response();
  });
  for(let i=0;i<22;i++){
    const start=performance.now();
    await sendMatchNotifications({db:measured,env:{AUTH_EMAIL_FROM:"demo@example.test",RESEND_API_KEY:"fixture"}});
    times.push(performance.now()-start);
    if(i===0) for(const table of ["order_mail","match_notifications"])
      await db.prepare("UPDATE "+table+" SET attempted_at=1").run();
  }
  assert.equal(limited.size,20);
  assert.equal(delivered.size,400);
  assert.ok([...limited].every(k=>delivered.has(k)));
  assert.ok(reads>0 && reads<13661, "Expected under half the previous 27322 reads, got "+reads);
  console.log("mail D1 rows read",reads,"P95 ms",times.sort((a,b)=>a-b)[20].toFixed(2));
});

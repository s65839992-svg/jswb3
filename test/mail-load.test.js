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
    return Response.json({id:key});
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

test("staging payment mail requires a provider receipt and retries the identical isolated notice",async t=>{
  const runtime=new Miniflare(convertV4MiniflareOptions({
    script:"export default {fetch(){return new Response()}}",modules:true,
    compatibilityDate:"2026-12-10",d1Databases:["DB"]
  }));
  t.after(()=>runtime.dispose());
  const db=await runtime.getD1Database("DB");
  await db.batch([
    "CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT)",
    "INSERT INTO users VALUES(1,'payment@example.invalid')",
    "CREATE TABLE order_mail(id INTEGER PRIMARY KEY,source_id INTEGER,recipient_id INTEGER,event TEXT,sent_at INTEGER,attempted_at INTEGER)",
    "CREATE TABLE match_notifications(id INTEGER PRIMARY KEY,match_id INTEGER,recipient_id INTEGER,event TEXT,sent_at INTEGER,attempted_at INTEGER)",
    "INSERT INTO order_mail VALUES(1,990001,1,'payment',NULL,NULL)"
  ].map(s=>db.prepare(s)));
  const replies=[new Response(),new Response("<html>gateway</html>"),Response.json({id:" "}),
    Response.json({id:"ignored",error:"failed"}),Response.json({id:"accepted"})];
  const calls=[];
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    calls.push({url,redirect:init.redirect,key:init.headers["Idempotency-Key"],body:init.body});
    if(calls.length===1)throw new DOMException("Lost receipt","TimeoutError");
    return replies.shift();
  });
  for(let attempt=1;attempt<=6;attempt++){
    await sendMatchNotifications({db,env:{AUTH_EMAIL_FROM:"test@example.invalid",RESEND_API_KEY:"fixture"}});
    assert.equal(calls.length,attempt);
    assert.deepEqual(calls.at(-1),calls[0]);
    const row=await db.prepare("SELECT sent_at FROM order_mail").first();
    assert.equal(row.sent_at!==null,attempt===6);
    await db.prepare("UPDATE order_mail SET attempted_at=1").run();
  }
  const {url,redirect,key,body}=calls[0],mail=JSON.parse(body);
  assert.equal(url,"https://api.resend.com/emails");
  assert.equal(redirect,"manual");
  assert.equal(key,"jswb3-staging-order-1");
  assert.deepEqual(mail.to,["payment@example.invalid"]);
  assert.match(mail.subject,/订单已生成，请查看当前状态/);
  for(const part of [mail.html,mail.text]){
    assert.ok(part.includes("请勿转账")&&part.includes("Do not pay"));
    assert.ok(part.includes("https://jswb3-staging.bitmorgan.workers.dev/orders/990001"));
  }
});

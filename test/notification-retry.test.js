import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { sendMatchNotifications } from "../apps/matching/notifications.js";

test("Failed notices do not block new messages or duplicate successful deliveries",async t=>{
  const sqlite=new DatabaseSync(":memory:");
  t.after(()=>sqlite.close());
  sqlite.exec(`
    CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT);
    INSERT INTO users VALUES(1,'demo@example.test');
    CREATE TABLE order_mail(id INTEGER PRIMARY KEY,source_id INTEGER,recipient_id INTEGER,event TEXT,sent_at INTEGER,attempted_at INTEGER);
    CREATE TABLE match_notifications(id INTEGER PRIMARY KEY,match_id INTEGER,recipient_id INTEGER,event TEXT,sent_at INTEGER,attempted_at INTEGER);
    WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n<11)
      INSERT INTO order_mail SELECT n,n,1,'payment',NULL,CASE WHEN n<=10 THEN 1 END FROM ids;
    INSERT INTO match_notifications SELECT id,id,1,'matched',NULL,attempted_at FROM order_mail;
  `);
  const db={prepare(sql){
    const s=sqlite.prepare(sql);
    return {bind(...args){return {
      all:()=>({results:s.all({"1":args[0]})}),first:()=>s.get(...args),run:()=>s.run(...args)
    };}};
  }};
  const context={db,env:{AUTH_EMAIL_FROM:"demo@example.test",RESEND_API_KEY:"fixture"}};
  const keys=[];
  let unavailable=true;
  t.mock.method(globalThis,"fetch",async(url,request)=>{
    const key=request.headers["Idempotency-Key"];
    keys.push(key);
    if(unavailable&&!key.endsWith("-11")) return new Response(null,{status:503});
    return Response.json({id:key});
  });
  const accepted=table=>sqlite.prepare("SELECT count(*) n FROM "+table+" WHERE sent_at IS NOT NULL").get().n;
  await sendMatchNotifications(context);
  for(const table of ["order_mail","match_notifications"]) assert.equal(accepted(table),1);
  const failedKey=keys.find(key=>!key.endsWith("-11"));
  await sendMatchNotifications(context);
  assert.equal(keys.filter(k=>k===failedKey).length,1);
  unavailable=false;
  sqlite.exec("UPDATE order_mail SET attempted_at=1; UPDATE match_notifications SET attempted_at=1;");
  await Promise.all([sendMatchNotifications(context),sendMatchNotifications(context)]);
  for(const table of ["order_mail","match_notifications"]) assert.equal(accepted(table),11);
  assert.equal(keys.filter(k=>k===failedKey).length,2);
  assert.equal(new Set(keys).size,22);
  assert.equal(keys.filter(k=>k.endsWith("-11")).length,2);
});

test("an order dispatches before a blocked matching queue without increasing concurrency",async()=>{
  const calls=[];
  let unblock;
  const stalled=new Promise(resolve=>{unblock=resolve;});
  const db={prepare(sql){
    const table=sql.includes("order_mail")?"order":"match";
    return {bind:()=>({all:async()=>{
      calls.push(table);
      if(table==="match")await stalled;
      return {results:[]};
    }})};
  }};
  const env={AUTH_EMAIL_FROM:"test@example.invalid",RESEND_API_KEY:"fixture"};
  const request=new Request("https://staging.invalid/api/orders/accept");
  const task=sendMatchNotifications({db,env,request});
  await new Promise(resolve=>setImmediate(resolve));
  unblock();
  assert.deepEqual(calls,["order","match"]);
  await task;
  calls.length=0;
  await sendMatchNotifications({db,env});
  assert.deepEqual(calls,["match","order"]);
});

test("slow payment receipt cannot overwrite a later retry or delay a sibling confirmation",async t=>{
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT);
    INSERT INTO users VALUES(1,'test@example.invalid');
    CREATE TABLE order_mail(id INTEGER PRIMARY KEY,source_id INTEGER,recipient_id INTEGER,event TEXT,sent_at INTEGER,attempted_at INTEGER);
    CREATE TABLE match_notifications(id INTEGER PRIMARY KEY,match_id INTEGER,recipient_id INTEGER,event TEXT,sent_at INTEGER,attempted_at INTEGER);
    INSERT INTO order_mail VALUES(1,1,1,'payment',NULL,NULL),(2,2,1,'payment',NULL,NULL);`);
  const context={env:{RESEND_API_KEY:"fixture",AUTH_EMAIL_FROM:"test@example.invalid"},
    request:new Request("https://staging.invalid/api/orders/accept"),
    db:{prepare(sql){
      const s=db.prepare(sql);
      return {bind:(...args)=>({all:()=>({results:s.all({"1":args[0]})}),first:()=>s.get(...args),run:()=>s.run(...args)})};
    }}};
  let clock=1700000000000,release;
  t.mock.method(Date,"now",()=>clock);
  const keys=[];
  t.mock.method(globalThis,"fetch",async(_,init)=>{
    const key=init.headers["Idempotency-Key"];
    keys.push(key);
    if(key.endsWith("-1")&&!release)await new Promise(resolve=>{release=resolve;});
    return Response.json({id:key});
  });
  const sent=()=>db.prepare("SELECT sent_at FROM order_mail ORDER BY id").all().map(r=>r.sent_at);
  const slow=sendMatchNotifications(context);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(sent(),[null,1700000000]);
  clock+=59000;
  await sendMatchNotifications(context);
  assert.equal(keys.length,2);
  clock+=1000;
  await sendMatchNotifications(context);
  assert.deepEqual(sent(),[1700000060,1700000000]);
  assert.equal(keys.filter(k=>k==="jswb3-staging-order-1").length,2);
  clock+=5000;
  release();
  await slow;
  assert.deepEqual(sent(),[1700000060,1700000000]);
});

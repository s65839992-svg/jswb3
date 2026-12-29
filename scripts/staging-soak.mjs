// Offline only. Full migrations, isolated Miniflare D1, no outbound requests.
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {readFile,readdir} from "node:fs/promises";
import assert from "node:assert/strict";
import {apply} from "../apps/finance/service.js";
import {digest} from "../apps/worker/auth/crypto.js";
import {alertQueue} from "./staging-alerts.mjs";
import {poll} from "./staging-poller.mjs";

const runtime=new Miniflare(convertV4MiniflareOptions({
  modules:true,script:"export default {fetch(){return new Response()}}",
  compatibilityDate:"2026-12-10",d1Databases:["DB"]
}));
const queue=alertQueue(":memory:");
const stop=new AbortController();
let polling;
try{
  const db=await runtime.getD1Database("DB");
  for(const file of (await readdir("migrations")).sort().filter(f=>f.endsWith(".sql"))){
    const sql=await readFile("migrations/"+file,"utf8");
    const statements=sql.split(/(CREATE TRIGGER[\s\S]*?^END;)/gm).flatMap(s=>
      s.startsWith("CREATE TRIGGER")?[s]:s.split(";").map(x=>x.trim()).filter(Boolean));
    await db.batch(statements.map(s=>db.prepare(s)));
  }
  const token="q".repeat(43);
  const env={DB:db,BEP20_RPC:"https://fixture.invalid",BEP20_TOKEN:"0x"+"1".repeat(40),
    BEP20_ADDRESS:"0x"+"2".repeat(40),BEP20_START_BLOCK:"1"};
  const request=new Request("https://fixture.invalid",{headers:{Cookie:"jswb3_user="+token}});
  const query=await readFile("scripts/staging-monitor.sql","utf8");
  const rows=(await db.prepare(query).all()).results;
  await db.batch(rows.map(r=>db.prepare("INSERT INTO monitor_state VALUES(?,unixepoch(),unixepoch(),NULL,0)").bind(r.name)));
  await db.batch([
    db.prepare("INSERT INTO users(id,email,registration_method,created_at) VALUES(1,'one@example.test','email',1),(2,'two@example.test','email',1)"),
    db.prepare("INSERT INTO sessions VALUES(?,'user',1,unixepoch()+3600)").bind(await digest(token)),
    db.prepare("INSERT INTO invitations(creator,recipient,buyer,seller,submission,terms,principal,payer,created_at) VALUES(1,2,2,1,'seed','{}',999999000000,'seller',1)"),
    db.prepare("UPDATE invitations SET accepted_at=2"),
    db.prepare("UPDATE orders SET state='paid',paid_at=3,coupon_discount=0,payable_amount=original_amount"),
    db.prepare("INSERT INTO settlements SELECT id,'confirmed',4,seller,payable_amount,0 FROM orders")
  ]);
  const events=[],times=[];
  let cycles=0;
  polling=poll({queue,signal:stop.signal,interval:1000,read:async()=>{
    cycles++;
    if(cycles===5||cycles===15)await db.prepare("UPDATE monitor_state SET incident=? WHERE name='BEP20'").bind(cycles===5?"scan_stale":null).run();
    return (await db.prepare(query).all()).results;
  },deliver:()=>queue.flush("https://fixture.invalid",async(_,opts)=>{
    const event=JSON.parse(opts.body);
    events.push(event.health);
    return Response.json({ack:event.key});
  })});
  const fixed=process.argv.includes("--fixed");
  const stages=new Map();
  const measured={prepare(sql){
    const stmt=db.prepare(sql);
    const key=sql.trim().startsWith("INSERT")?"reservation":sql.match(/FROM (\w+)/i)?.[1]??"read";
    const record=async bound=>{
      const started=performance.now();
      try{return await bound.first();}
      finally{
        if(!stages.has(key))stages.set(key,[]);
        stages.get(key).push(performance.now()-started);
      }
    };
    return {first:()=>record(stmt),bind:(...args)=>({first:()=>record(stmt.bind(...args))})};
  }};
  const start=performance.now();
  let next=0;
  await Promise.all(Array.from({length:16},async()=>{
    while(fixed ? next<4000 : performance.now()-start<60000){
      const id=next++;
      const t=performance.now();
      await apply({db:measured,request,env},{submission:String(id).padStart(22,"0"),network:"BEP20",
        recipient:"0x"+"3".repeat(40),amount:"3"});
      times.push(performance.now()-t);
    }
  }));
  const elapsed=performance.now()-start;
  stop.abort();
  await polling;
  const counts=await db.prepare("SELECT available,reserved,(SELECT count(*) FROM withdrawals) n,(SELECT count(*) FROM withdrawal_events) audits,(SELECT count(*) FROM order_mail WHERE event='withdraw_requested') mail FROM funds WHERE id=1").first();
  assert.deepEqual([counts.n,counts.audits,counts.mail],[next,next,next]);
  assert.equal(counts.reserved,next*3000000);
  assert.equal(counts.available+counts.reserved,999999000000);
  if(!fixed)assert.deepEqual(events,["open","ok"]);
  for(const [key,values] of stages){
    values.sort((a,b)=>a-b);
    console.log(key,values.length,"P95",values[Math.ceil(values.length*.95)-1].toFixed(2));
  }
  times.sort((a,b)=>a-b);
  console.log({next,elapsed,cycles,events,p95:times[Math.ceil(next*.95)-1],p99:times[Math.ceil(next*.99)-1],max:times.at(-1)});
}finally{
  stop.abort();
  await polling?.catch(()=>{});
  queue.close();
  await runtime.dispose();
}

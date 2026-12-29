// No remote bindings. Exercise the compiled staging HTTP handler and a fresh D1.
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {readFile,readdir,mkdtemp,cp,rm} from "node:fs/promises";
import assert from "node:assert/strict";
import {digest} from "../apps/worker/auth/crypto.js";
import {monitor} from "../apps/orders/monitor.js";
const sustained=process.argv.includes("--sustained");
const active=sustained?10000:1000;
const unique=active*(sustained?4:2);
const origin="https://capacity.invalid";
let outbound=0;
const bindings={BEP20_RPC:"https://fixture.invalid",BEP20_TOKEN:"0x"+"1".repeat(40),
  BEP20_ADDRESS:"0x"+"2".repeat(40),BEP20_START_BLOCK:"1"};
const root=await mkdtemp(join(tmpdir(),"jswb3-capacity-"));
const open=name=>new Miniflare({...convertV4MiniflareOptions({
  modules:true,scriptPath:".cloudflare/output/v1/workers/default/bundle/index.js",
  compatibilityDate:"2026-12-10",compatibilityFlags:["nodejs_compat"],d1Databases:["DB"],
  bindings,outboundService:()=>{outbound++;return new Response(null,{status:503});}
}),resourcePersistencePath:join(root,name)});
let runtime=open("source");
try{
  let db=await runtime.getD1Database("DB");
  for(const file of (await readdir("migrations")).sort().filter(f=>f.endsWith(".sql"))){
    const sql=await readFile("migrations/"+file,"utf8");
    const statements=sql.split(/(CREATE TRIGGER[\s\S]*?^END;)/gm).flatMap(s=>
      s.startsWith("CREATE TRIGGER")?[s]:s.split(";").map(x=>x.trim()).filter(Boolean));
    await db.batch(statements.map(s=>db.prepare(s)));
  }
  await db.prepare(`WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n<10000)
    INSERT INTO users(id,email,registration_method,created_at)
    SELECT n,n||'@example.invalid','email',1 FROM ids`).run();
  for(let start=1;start<=100000;start+=1000){
    await db.batch([
      db.prepare(`WITH RECURSIVE ids(n) AS (SELECT ? UNION ALL SELECT n+1 FROM ids WHERE n<?)
        INSERT INTO invitations(id,creator,recipient,buyer,seller,submission,terms,principal,payer,created_at)
        SELECT n,n%10000+1,(n+1)%10000+1,n%10000+1,(n+1)%10000+1,n,
          '{"agreedFee":500000}',5000000,'seller',1 FROM ids`).bind(start,start+999),
      db.prepare("UPDATE invitations SET accepted_at=2 WHERE id BETWEEN ? AND ?").bind(start,start+999),
      db.prepare("UPDATE orders SET state='paid',paid_at=3,coupon_discount=0,payable_amount=original_amount WHERE id BETWEEN ? AND ?").bind(start,start+999),
      db.prepare("INSERT INTO settlements SELECT id,'confirmed',4,seller,4500000,500000 FROM orders WHERE id BETWEEN ? AND ?").bind(start,start+999)
    ]);
  }
  const sessions=Array.from({length:active},(_,i)=>String(i+1).padStart(43,"A"));
  for(let i=0;i<active;i+=50)await db.batch(await Promise.all(sessions.slice(i,i+50).map(async (token,j)=>
    db.prepare("INSERT INTO sessions VALUES(?,'user',?,unixepoch()+3600)").bind(await digest(token),i+j+1))));
  const check=async n=>{
    const row=await db.prepare(`SELECT count(*) accounts,sum(available) free,sum(reserved) held,min(available) low,
      (SELECT count(*) FROM settlements) settlements,(SELECT count(*) FROM withdrawals) requests,
      (SELECT count(*) FROM withdrawal_events) audits,
      (SELECT count(*) FROM order_mail WHERE event='withdraw_requested') notices FROM funds`).first();
    assert.deepEqual([row.accounts,row.settlements,row.free,row.held,row.requests,row.audits,row.notices],
      [10000,100000,450000000000-n*3000000,n*3000000,n,n,n]);
    assert.ok(row.low>=0);
    const mismatch=await db.prepare(`SELECT count(*) AS failures FROM funds
      WHERE available+reserved<>45000000 OR reserved<>CASE WHEN id<=? THEN ? ELSE 0 END`)
      .bind(active,n/active*3000000).first();
    assert.equal(mismatch.failures,0);
  };
  await check(0);
  console.log("fixture ready");
  let total=0;
  for(const concurrency of [8,16,32]){
    const times=[];
    let cursor=0;
    const start=performance.now();
    await Promise.all(Array.from({length:concurrency},async()=>{
      while(cursor<unique+unique/10){
        const i=cursor++, id=i%unique;
        const t=performance.now();
        const res=await runtime.dispatchFetch(origin+"/api/withdrawals",{method:"POST",headers:{
          "Content-Type":"application/json",Origin:origin,Cookie:"jswb3_user="+sessions[id%active]
        },body:JSON.stringify({network:"BEP20",recipient:"0x"+"3".repeat(40),amount:"3",
          submission:String(total+id).padStart(22,"0")})});
        assert.equal(res.status,200);
        assert.equal((await res.json()).ok,true);
        times.push(performance.now()-t);
      }
    }));
    const elapsed=performance.now()-start;
    total+=unique;
    await check(total);
    times.sort((a,b)=>a-b);
    const pct=q=>Math.round(times[Math.ceil(times.length*q)-1]);
    console.log({concurrency,n:times.length,seconds:elapsed/1000,rps:Math.round(times.length*1000/elapsed),p95:pct(.95),p99:pct(.99),max:times.at(-1)});
  }
  await runtime.dispose();
  const cold=performance.now();
  await cp(join(root,"source"),join(root,"restore"),{recursive:true});
  runtime=open("restore");
  db=await runtime.getD1Database("DB");
  await check(total);
  console.log({coldRestoreAndCheckMs:performance.now()-cold});
  const faults=[],t=performance.now();
  await monitor({DB:db},0,code=>faults.push(code));
  assert.deepEqual(faults,["scan_unconfigured","scan_unconfigured"]);
  assert.equal(outbound,0);
  console.log({ledgerMs:performance.now()-t,total,outbound});
}finally{await runtime.dispose();await rm(root,{recursive:true,force:true});}

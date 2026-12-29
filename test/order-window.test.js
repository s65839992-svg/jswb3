import test from "node:test";
import assert from "node:assert/strict";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {orderModule,runWave,preflight} from "../scripts/isolated/order-window.mjs";
import {readFileSync,readdirSync} from "node:fs";
const load=process.env.JSWB3_LOCAL_ORDERS;
const burst=load==="five-minute-burst";
const soak=burst||load==="ten-minute";
const rounds=burst?1500:soak?600:load==="sustained"?200:load==="scale"?40:1;
const parallel=burst||load==="sustained"?5:1;
test("continuous order waves on the same local D1 with isolated namespaces",async t=>{
  const gate="a".repeat(64);
  const expiry=Date.now()+240000;
  const source=orderModule(gate,expiry);
  // Only the in-memory Miniflare fixture gets a longer lifetime.
  const template=soak?source.replace('"end":'+expiry,'"end":'+(expiry+540000)):source;
  if(soak)assert.notEqual(template,source);
  const modules=Array.from({length:rounds},(_,i)=>({
    type:"ESModule",path:"wave"+i+".js",
    contents:template.replaceAll("b17_order38_budget_${Math.ceil(slot/3)}","b17_wave_"+i)
      .replace("170120+",String(180000+i*20)+"+")
      .replace('"3".repeat(39)',JSON.stringify((1000+i).toString(16).padStart(39,"b")))
      .replace('"4".repeat(63)',JSON.stringify((1000+i).toString(16).padStart(63,"e")))
  }));
  const router=modules.map((m,i)=>"import w"+i+" from './"+m.path+"';").join("\n")+
    "const waves=["+modules.map((_,i)=>"w"+i).join(",")+"];export default {fetch:(r,e)=>waves[Number(r.headers.get('X-Wave'))].fetch(r,e)}";
  const mf=new Miniflare(convertV4MiniflareOptions({
    modules:[{type:"ESModule",path:"router.js",contents:router},...modules,
      {type:"ESModule",path:"app.js",contents:readFileSync(".cloudflare/output/v1/workers/default/bundle/index.js","utf8")}],
    d1Databases:["DB"],compatibilityDate:"2026-12-10",compatibilityFlags:["nodejs_compat"],
    outboundService:()=>{throw Error("Unexpected outbound request");}
  }));
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database("DB");
  for(const file of readdirSync("migrations").sort().filter(f=>f.endsWith(".sql"))){
    const statements=readFileSync("migrations/"+file,"utf8").split(/(CREATE TRIGGER[\s\S]*?^END;)/gm)
      .flatMap(s=>s.startsWith("CREATE TRIGGER")?[s]:s.split(";").map(x=>x.trim()).filter(Boolean));
    await db.batch(statements.map(q=>db.prepare(q)));
  }
  const times=[];
  const exercise=async wave=>{
    const offset=wave%3*3;
    await db.prepare(`CREATE TABLE b17_wave_${wave} AS SELECT value+${offset} slot,0 spent,unixepoch() started,240 reserved FROM json_each('[1,2,3]')`).run();
    const run=i=>mf.dispatchFetch("https://fixture.invalid/sample/"+i,{method:"POST",headers:{"X-Sample":gate,"X-Wave":String(wave)}});
    if(wave===0){
      const checks=await preflight(gate,(url,init)=>mf.dispatchFetch(url,{...init,headers:{...init.headers,"X-Wave":"0"}}),0);
      assert.equal(checks.ready,true);
      assert.equal(await db.prepare("SELECT sum(spent) n FROM b17_wave_0").first("n"),0);
    }
    assert.equal((await run(10)).status,404);
    const rows=await Promise.all([1,2,3].map(async i=>{
      const start=performance.now();
      const res=await run(i+offset);
      times.push(performance.now()-start);
      assert.equal(res.status,200,(await res.clone().text()).slice(0,200));
      return res.json();
    }));
    assert.ok(rows.every(r=>r.ok&&r.written<=68));
    assert.equal((await run(1+offset)).status,409);
  };
  const started=performance.now();
  let maxLag=0;
  for(let wave=0;wave<rounds;wave+=parallel){
    if(soak){
      const due=started+(wave/parallel)*1000;
      await new Promise(resolve=>setTimeout(resolve,Math.max(0,due-performance.now())));
      maxLag=Math.max(maxLag,performance.now()-due);
      if(wave%(60*parallel)===0)console.log("local waves completed",wave);
    }
    await Promise.all(Array.from({length:parallel},(_,i)=>exercise(wave+i)));
    assert.equal(await db.prepare("SELECT count(*) n FROM settlements").first("n"),(wave+parallel)*3);
  }
  if(soak){
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,started+(rounds/parallel)*1000-performance.now())));
    t.diagnostic(JSON.stringify({elapsed:performance.now()-started,maxLag}));
    assert.ok(maxLag<1000,"missed a scheduled second");
  }
  const matched=await db.prepare(`SELECT count(DISTINCT o.id) n FROM orders o
    JOIN settlements s ON s.order_id=o.id AND s.beneficiary=o.seller AND s.reason='confirmed'
      AND s.credit+s.revenue=o.payable_amount AND s.credit=70000000
    JOIN deliveries d ON d.order_id=o.id
    JOIN chain_events e ON e.order_id=o.id AND e.status='credited' AND e.final_micros=o.payable_amount`).first("n");
  assert.equal(matched,3*rounds);
  if(rounds>1){
    times.sort((a,b)=>a-b);
    t.diagnostic(JSON.stringify({n:times.length,concurrency:parallel*3,p95:times[Math.ceil(.95*times.length)-1],p99:times[Math.ceil(.99*times.length)-1]}));
  }
  for(const table of ["orders","chain_events","deliveries","settlements"])
    assert.equal(await db.prepare("SELECT count(*) n FROM "+table).first("n"),3*rounds);

});

test("HTTP failure does not cancel a pending sibling or retry a spent slot",async()=>{
  const calls=[];
  let finish;
  const slow=new Promise(resolve=>{finish=resolve;});
  const wave=runWave("fixture",async (url,init)=>{
    const slot=Number(url.at(-1));
    if(init.method==="GET")return new Response(null,{status:204,headers:{"X-B17-Route":"order-reserved-"+slot}});
    calls.push(slot);
    if(slot===2)return new Response(null,{status:404});
    if(slot===3)await slow;
    return Response.json({slot,ok:true,written:63},{headers:{"X-B17-Route":"order-complete"}});
  });
  await new Promise(resolve=>setImmediate(resolve));
  finish();
  const {rows}=await wave;
  assert.deepEqual(calls,[1,2,3]);
  assert.equal(rows[1].route,"unmarked");
  assert.deepEqual(rows.map(r=>r.ok||r.error),[true,"HTTP 404",true]);
});

test("recovery client only dispatches the selected in-wave slot",async()=>{
  const calls=[];
  const send=async (url,init)=>{
    const slot=Number(url.at(-1));
    if(init.method==="GET")return new Response(null,{status:204,headers:{"X-B17-Route":"order-reserved-"+slot}});
    calls.push(slot);
    return Response.json({ok:true,written:64,slot},{headers:{"X-B17-Route":"order-complete"}});
  };
  await assert.rejects(runWave("fixture",send,2,7),/ticket/);
  await runWave("fixture",send,2,6);
  assert.deepEqual(calls,[6]);
});

test("one missing budget stops every order before dispatch",async()=>{
 const methods=[];
 await assert.rejects(runWave("fixture",async(url,init)=>{
   methods.push(init.method);
   const slot=url.at(-1);
   return new Response(null,{status:slot==="2"?409:204,headers:{"X-B17-Route":"order-reserved-"+slot}});
 }),/Missing ticket/);
 assert.deepEqual(methods,["GET","GET","GET"]);
});

test("order40 distinguishes an edge placeholder from a marked rejection without logging content",async()=>{
  const {traced,module40}=await import("../scripts/isolated/order40.mjs");
  assert.doesNotMatch(module40("a".repeat(64),Date.now()+10000),/b17_order38_budget_|170120\+/);
  const reports=[];
  const send=traced(async url=>{
    assert.equal(new URL(url).hostname,"jswb3-staging-b17-order40-20261229.bitmorgan.workers.dev");
    return new Response("<html>No route PRIVATE</html>",{status:404,headers:url.endsWith("1")?
      {"cf-ray":"123456789abcdef0-SIN",server:"cloudflare"}:{"X-B17-Route":"order-gate"}});
  },e=>reports.push(e));
  for(const id of [1,2])assert.equal((await send("https://fixture.invalid/sample/"+id,{redirect:"error",method:"GET"})).status,404);
  assert.equal(reports.length,1);
  assert.equal(reports[0].placeholder,true);
  assert.doesNotMatch(JSON.stringify(reports),/PRIVATE/);
});

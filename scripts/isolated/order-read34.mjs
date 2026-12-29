// Fixed synthetic buyer in the dedicated clone. No caller-controlled queries.
import {ready} from "./route-trace.mjs";
import {randomBytes} from "node:crypto";
import {readFileSync} from "node:fs";
export function readModule(key,end){
  if(!/^[a-f0-9]{64}$/.test(key)||!Number.isSafeInteger(end)||end<=Date.now()||end>Date.now()+300000)throw Error("Bounds");
  const token=randomBytes(32).toString("base64url");
  return 'import app from "./app.js";export default {fetch:(req,env)=>('+dispatch.toString()+')(req,env.DB,app,'+JSON.stringify({key,end,token})+')};';
}
export async function dispatch(req,db,app,c){
  const path=new URL(req.url).pathname.slice(5);
  const reply=(tag,status,data={})=>Response.json(data,{status,headers:{"X-B17-Route":"read36-"+tag,"Cache-Control":"no-store"}});
  if(Date.now()>=c.end||req.headers.get("X-Sample")!==c.key||req.method!=="POST")return reply("gate",404);
  if(path==="/ready")return reply("ready",200);
  if(path==="/start"){
    const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(c.token));
    const digest=btoa(String.fromCharCode(...new Uint8Array(hash))).replaceAll("+","-").replaceAll("/","_").slice(0,43);
    const r=await db.prepare(`INSERT INTO sessions SELECT ?,'user',170062,started+240 FROM b17_read38_budget
      WHERE reserved=40 AND started BETWEEN unixepoch()-55 AND unixepoch() AND started/86400=unixepoch()/86400
      AND EXISTS(SELECT 1 FROM orders WHERE id=506 AND buyer=170062 AND seller=170063)
      AND EXISTS(SELECT 1 FROM orders WHERE id=508 AND buyer=170064 AND seller=170065)
      ON CONFLICT DO NOTHING RETURNING actor`).bind(digest).all();
    return reply("setup",r.results.length===1?200:409,{written:r.meta.rows_written});
  }
  if(!/^\/sample\/[1-9]$/.test(path))return reply("path",404);
  const own=Number(path.at(-1))%3!==0;
  let read=0;
  const DB={prepare(sql){
    if(!/^\s*SELECT\s/i.test(sql)||sql.includes(";"))throw Error("Denied");
    let s=db.prepare(sql);
    return {bind(...args){s=s.bind(...args);return this;},async first(){
      const r=await s.all();
      if(r.meta.rows_written!==0)throw Error("Mutation");
      read+=r.meta.rows_read;
      return r.results[0]??null;
    }};
  }};
  const r=await app.fetch(new Request("https://fixture.invalid/api/orders/version?id="+(own?506:508),
    {headers:{Cookie:"jswb3_user="+c.token}}),{DB});
  const body=await r.json();
  const ok=own?r.status===200&&body.state==="paid":r.status===404&&body.error==="not_found";
  return reply(own?"owner":"denied",ok?200:502,{read});
}
export async function run(key,send=fetch,delay=1000,trade=null){
  const call=path=>send("https://jswb3-staging-b17-mixed38-20261229.bitmorgan.workers.dev/read/"+path,
    {method:"POST",headers:{"X-Sample":key},redirect:"error",signal:AbortSignal.timeout(5000)});
  const checks=await ready(async()=>{
    const results=await Promise.allSettled(Array.from({length:9},async()=>{
      const r=await call("ready");
      await r.body?.cancel();
      if(r.status!==200||r.headers.get("X-B17-Route")!=="read36-ready")throw Error("Route");
    }));
    if(delay)await new Promise(resolve=>setTimeout(resolve,1500));
    return {n:9,errors:results.filter(r=>r.status==="rejected")};
  });
  if(!checks.ready)throw Error("No session created: unstable route");
  let written=0;
  if(!trade?.resume){
    const setup=await call("start");
    if(!setup.ok||setup.headers.get("X-B17-Route")!=="read36-setup")throw Error("Setup "+setup.status);
    written=(await setup.json()).written;
    if(!Number.isSafeInteger(written)||written<1||written>10)throw Error("Setup stop");
  }
  const start=performance.now(),times=[],counts={};
  let read=0,entryCheck;
  for(let wave=0;wave<151;wave++){
    if(delay)await new Promise(resolve=>setTimeout(resolve,Math.max(0,start+wave*delay-performance.now())));
    if(read>30000||performance.now()-start>185000)throw Error("Limit");
    if(trade&&[7,64,122].includes(wave))entryCheck=trade.ready().catch(()=>false);
    const index=[20,77,135].indexOf(wave);
    const batch=trade&&index>=0;
    if(batch&&(counts.unmarked404||!await entryCheck))throw Error("Order gate closed");
    const writes=batch?Promise.allSettled([trade.execute(index+1)]):null;
    const results=await Promise.allSettled(Array.from({length:18},async(_,i)=>{
      const t=performance.now();
      const r=await call("sample/"+(i%9+1));
      const tag=r.headers.get("X-B17-Route");
      if(r.status===404&&!tag){await r.body?.cancel();return "unmarked404";}
      if(r.status!==200||tag!==(i%3===2?"read36-denied":"read36-owner"))throw Error("Unexpected route");
      const row=await r.json();
      if(!Number.isSafeInteger(row.read)||row.read<1||row.read>100)throw Error("Usage");
      read+=row.read;times.push(performance.now()-t);
      return tag;
    }));
    if(writes&&(await writes)[0].status!=="fulfilled")throw Error("Write failure, verify tickets");
    for(const item of results){
      if(item.status!=="fulfilled")throw Error("Stopped at wave "+wave);
      counts[item.value]=(counts[item.value]??0)+1;
    }
    if(trade&&counts.unmarked404)throw Error("Read instability, writes stopped at wave "+wave);

    if(counts.unmarked404>5)break;
  }
  times.sort((a,b)=>a-b);
  return {preflight:checks.log.map(r=>r.bad),counts,p99:times[Math.ceil(times.length*.99)-1],ms:Math.round(performance.now()-start),read,written,p95:times[Math.ceil(times.length*.95)-1]};
}
if(import.meta.main){
  const result=await run(readFileSync(0,"utf8").trim());
  console.log(result);
  if(result.counts.unmarked404||result.counts["read36-owner"]!==1812||result.counts["read36-denied"]!==906)process.exitCode=1;
}

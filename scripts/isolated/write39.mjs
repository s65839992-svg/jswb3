// Fixed clone-only contention workload. No business tables or external calls.
import {readFileSync} from "node:fs";
export function schema(n){
  if(!Number.isInteger(n)||n<1||n>4)throw Error("Invalid window");
  return [`CREATE TABLE b17_write39_${n}(id INTEGER PRIMARY KEY CHECK(id BETWEEN 0 AND 216),amount INTEGER NOT NULL,created INTEGER NOT NULL)`,
    `INSERT INTO b17_write39_${n} SELECT 0,240,unixepoch() WHERE date('now')='2026-12-29'`+
    (n===1?"":` AND (SELECT count(*) FROM b17_write39_${n-1} WHERE id>0)=216`)];
}
export function moduleSource(key,end){
  if(!/^[a-f0-9]{64}$/.test(key)||!Number.isSafeInteger(end)||end<=Date.now()||end>Date.now()+300000)throw Error("Bounds");
  return 'export default {fetch:(req,env)=>('+handle.toString()+')(req,env.DB,'+JSON.stringify({key,end})+')};';
}
export async function handle(req,db,c){
  const path=new URL(req.url).pathname;
  const match=/^\/([1-4])\/([1-9][0-9]{0,2})$/.exec(path);
  const reply=(status,tag,data={})=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-B17-Route":"write39-"+tag}});
  if(Date.now()>=c.end||req.headers.get("X-Sample")!==c.key||req.method!=="POST")return reply(404,"gate");
  if(path==="/ready")return reply(200,"ready");
  if(!match||Number(match[2])>216)return reply(404,"path");
  const id=Number(match[2]);
  const row=await db.prepare(`INSERT INTO b17_write39_${match[1]}(id,amount,created)
    SELECT ?1,1000000,unixepoch() FROM b17_write39_${match[1]} WHERE id=0 AND amount=240
    AND created BETWEEN unixepoch()-105 AND unixepoch() AND created/86400=unixepoch()/86400
    ON CONFLICT(id) DO NOTHING RETURNING id`).bind(id).all();
  return reply(200,"result",{id,inserted:row.results.length,read:row.meta.rows_read,written:row.meta.rows_written});
}
export async function run(key,n,send=fetch,interval=750){
  schema(n);
  const call=async(path,tag)=>{
    const r=await send("https://jswb3-staging-b17-write39-20261229.bitmorgan.workers.dev/"+path,
      {method:"POST",redirect:"error",headers:{"X-Sample":key},signal:AbortSignal.timeout(5000)});
    if(r.status!==200||r.headers.get("X-B17-Route")!=="write39-"+tag){
      await r.body?.cancel();throw Error("Unverified response "+r.status);
    }
    return r.json();
  };
  let streak=0,failed=0;
  for(let round=0;round<12&&streak<3;round++){
    const results=await Promise.allSettled(Array.from({length:18},()=>call("ready","ready")));
    const bad=results.filter(x=>x.status==="rejected").length;
    failed+=bad;
    streak=bad?0:streak+1;
    if(interval)await new Promise(resolve=>setTimeout(resolve,1500));
  }
  if(streak<3)throw Error("Route not ready");
  const start=performance.now(),times=[];
  let read=0,written=0;
  for(let wave=0;wave<36;wave++){
    if(interval)await new Promise(resolve=>setTimeout(resolve,Math.max(0,start+wave*interval-performance.now())));
    if(performance.now()-start>65000||written+6>216||read>10000)throw Error("Budget stop");
    const claims=Array(6).fill(0);
    const results=await Promise.allSettled(Array.from({length:18},async(_,i)=>{
      const id=wave*6+i%6+1,t=performance.now();
      const row=await call(n+"/"+id,"result");
      if(row.id!==id||![0,1].includes(row.inserted)||row.written!==row.inserted||
        !Number.isSafeInteger(row.read)||row.read<0||row.read>10)throw Error("Invalid usage");
      read+=row.read;written+=row.written;claims[i%6]+=row.inserted;times.push(performance.now()-t);
    }));
    if(results.some(r=>r.status==="rejected")||claims.some(x=>x!==1))
      throw Error("Stopped, verify window "+n+" wave "+wave+" confirmed writes "+written);
  }
  times.sort((a,b)=>a-b);
  return {n,failed,requests:times.length,ms:Math.round(performance.now()-start),read,written,
    p95:Math.round(times[615]),p99:Math.round(times[641])};
}
if(import.meta.main)console.log(JSON.stringify(await run(readFileSync(0,"utf8").trim(),Number(process.argv[2]))));

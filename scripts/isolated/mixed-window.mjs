// Fixed staging clone only. One UTC-bound reservation, no business writes.
import {readFileSync} from "node:fs";
export const schema=[
 "CREATE TABLE b17_mix26_budget AS SELECT unixepoch() started,180 reserved FROM b17_watch25_budget WHERE reserved=120 AND started/86400=unixepoch()/86400",
 "CREATE TABLE b17_mix26(id INTEGER PRIMARY KEY CHECK(id BETWEEN 1 AND 61),amount INTEGER CHECK(amount=1000000))"
];
export function mixedModule(key,expires){
  if(!/^[a-f0-9]{64}$/.test(key)||!Number.isSafeInteger(expires)||expires<=Date.now()||expires>Date.now()+300000)throw Error("Bounds");
  return 'import app from "./app.js";export default {fetch:(req,env)=>('+handler.toString()+')(req,env.DB,app,'+JSON.stringify(key)+','+expires+')};';
}
async function handler(req,db,app,key,expires){
  const path=new URL(req.url).pathname;
  const write=/^\/hold\/([1-9]|[1-5][0-9]|6[01])$/.exec(path);
  if(Date.now()>=expires||req.headers.get("X-Sample")!==key||req.method!==(write?"POST":"GET")||
    (!write&&!["/login","/api/health","/summary"].includes(path)))return new Response(null,{status:404});
  let read=0,written=0;
  function tally({meta,results}){
    read+=meta.rows_read;written+=meta.rows_written;
    return results;
  }
  let result;
  if(write){
    const rows=tally(await db.prepare(`INSERT INTO b17_mix26(id,amount)
      SELECT ?1,1000000 FROM b17_mix26_budget WHERE reserved=180 AND started/86400=unixepoch()/86400
      AND started BETWEEN unixepoch()-180 AND unixepoch()
      AND (SELECT count(*) FROM b17_mix26)=?1-1 ON CONFLICT DO NOTHING RETURNING id`).bind(Number(write[1])).all());
    result=rows.length;
  }else if(path==="/summary"){
    result=tally(await db.prepare("SELECT coalesce(sum(amount),0) total FROM b17_mix26").all())[0].total;
  }else{
    const DB={prepare(sql){
      if(!/^SELECT [^;]+ FROM (app_metadata|operations) WHERE /.test(sql)||sql.includes(";"))throw Error("Denied");
      let s=db.prepare(sql);
      return {bind(...args){s=s.bind(...args);return this;},async all(){const row=await s.all();tally(row);return row;}};
    }};
    const r=await app.fetch(new Request("https://fixture.invalid"+path),{DB});
    result=r.status===200&&(path==="/login"?(await r.text()).includes("<form"):(await r.json()).environment==="staging");
  }
  return Response.json({result,read,written},{headers:{"Cache-Control":"no-store"}});
}
export async function run(key,send=fetch,interval=2000){
  const base="https://jswb3-staging-b17-mix26-20261228.bitmorgan.workers.dev";
  const start=performance.now(),reads=[],writes=[];
  let read=0,written=0;
  async function call(path){
    const write=path.startsWith("/hold/"),t=performance.now();
    const res=await send(base+path,{method:write?"POST":"GET",headers:{"X-Sample":key},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(3600)});
    if(res.status!==200)throw Error("Unexpected HTTP "+res.status);
    const row=await res.json();
    if(!Number.isSafeInteger(row.read)||row.read<0||row.read>80||
       !Number.isSafeInteger(row.written)||row.written<0||row.written>(write?1:0))throw Error("Usage stop");
    read+=row.read;written+=row.written;
    (write?writes:reads).push(performance.now()-t);
    return row.result;
  }
  for(let i=1;i<=61;i++){
    if(interval)await new Promise(r=>setTimeout(r,Math.max(0,start+(i-1)*interval-performance.now())));
    if(performance.now()-start>155000||read+880>32000||written+4>70)throw Error("Budget stop");
    const p="/hold/"+i;
    const batch=await Promise.all([p,p,p,p,"/api/health","/login","/summary","/api/health","/login","/summary"].map(call));
    const claims=batch.slice(0,4);
    if(claims.filter(n=>n===1).length!==1||claims.filter(n=>n===0).length!==3||
       ![4,5,7,8].every(k=>batch[k]===true)||
       ![6,9].every(k=>[i*1000000,(i-1)*1000000].includes(batch[k])))throw Error("Unexpected wave "+i);
  }
  if(await call("/summary")!==61000000)throw Error("Final balance mismatch");
  const stats=list=>{
    list.sort((a,b)=>a-b);
    const q=n=>Math.round(list[Math.ceil(n*list.length)-1]);
    return {n:list.length,p50:q(.5),p95:q(.95),p99:q(.99)};
  };
  return {ms:Math.round(performance.now()-start),read,written,reads:stats(reads),writes:stats(writes)};
}
if(import.meta.main)console.log(JSON.stringify(await run(readFileSync(0,"utf8").trim())));

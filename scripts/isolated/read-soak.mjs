// Compiled app plus a narrow D1 adapter. No caller-selected paths, SQL or session.
export function soakModule(key,expires){
  if(!/^[a-f0-9]{64}$/.test(key)||!Number.isSafeInteger(expires)||expires<=Date.now()||expires>Date.now()+300000)
    throw Error("Invalid bounds");
  return 'import app from "./app.js";export default {fetch:(req,env)=>('+handle.toString()+')(req,env.DB,app,'+JSON.stringify(key)+','+expires+')};';
}
async function handle(req,db,app,key,expires){
  const route=new URL(req.url).pathname;
  if(req.method!=="GET"||!["/api/health","/login","/limits"].includes(route)||
     req.headers.get("X-Sample")!==key||Date.now()>=expires)return new Response(null,{status:404});
  let read=0,written=0,queries=0;
  const DB={prepare(sql){
    if(!/^SELECT [^;]+ FROM (app_metadata|operations|b17v37_launch_usage) WHERE /.test(sql)||sql.includes(";")||++queries>2)
      throw Error("Blocked SQL");
    let statement=db.prepare(sql);
    return {bind(...params){statement=statement.bind(...params);return this;},async all(){
      const result=await statement.all();
      read+=result.meta.rows_read;written+=result.meta.rows_written;
      return result;
    }};
  }};
  let ok=false;
  if(route==="/limits"){
    const row=await DB.prepare("SELECT sum(amount) amount FROM b17v37_launch_usage WHERE buyer=1 OR seller=1").all();
    ok=row.results[0].amount===1000000000;
  }else{
    const res=await app.fetch(new Request("https://fixture.invalid"+route),{DB});
    ok=res.status===200&&(route==="/login"?(await res.text()).includes("<form"):(await res.json()).environment==="staging");
  }
  return Response.json({ok,queries,read,written},{headers:{"Cache-Control":"no-store"}});
}
export async function run(key,send=fetch,waves=31,interval=4000){
  const routes=["/api/health","/login","/limits"],times=routes.map(()=>[]);
  const start=performance.now();
  let read=0;
  for(let i=0;i<waves;i++){
    if(i)await new Promise(r=>setTimeout(r,Math.max(0,start+i*interval-performance.now())));
    if(read+6*40>10000||performance.now()-start>175000)throw Error("Budget stop");
    await Promise.all(Array.from({length:6},async(_,n)=>{
      const k=n%3,t=performance.now();
      const res=await send("https://jswb3-staging-b17-read-20261228.bitmorgan.workers.dev"+routes[k],
        {headers:{"X-Sample":key},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(3500)});
      if(res.status!==200)throw Error("HTTP "+res.status);
      const row=await res.json();
      if(!row.ok||row.written!==0||!Number.isSafeInteger(row.read)||row.read<0||row.read>40||row.queries!==1)
        throw Error("Invalid sample "+routes[k]+" "+JSON.stringify(row));
      read+=row.read;times[k].push(performance.now()-t);
    }));
  }
  return {read,written:0,elapsed:Math.round(performance.now()-start),results:times.map((list,i)=>{
    list.sort((a,b)=>a-b);
    const q=f=>Math.round(list[Math.ceil(list.length*f)-1]);
    return {path:routes[i],n:list.length,p50:q(.5),p95:q(.95),p99:q(.99)};
  })};
}
if(import.meta.main){
  const {readFileSync}=await import("node:fs");
  console.log(JSON.stringify(await run(readFileSync(0,"utf8").trim())));
}

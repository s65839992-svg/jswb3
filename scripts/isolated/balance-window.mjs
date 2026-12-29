// Dedicated clone only. No forwarded headers, caller-supplied identities or HTML output.
import {readFileSync} from "node:fs";
import {randomBytes} from "node:crypto";
export function balanceModule(key,expires){
  if(!/^[a-f0-9]{64}$/.test(key)||!Number.isSafeInteger(expires)||expires<=Date.now()||expires>Date.now()+300000)throw Error("Bounds");
  const token=randomBytes(32).toString("base64url");
  return 'import app from "./app.js";export default {fetch:(req,env)=>('+sample.toString()+')(req,env.DB,app,'+JSON.stringify({key,expires,token})+')};';
}
export async function sample(req,db,app,c){
  const path=new URL(req.url).pathname;
  if(Date.now()>=c.expires||req.headers.get("X-Sample")!==c.key||
    !(req.method==="POST"&&path==="/start"||req.method==="GET"&&["/requests","/credits"].includes(path)))
    return new Response(null,{status:404});
  if(path==="/start"){
    const digest=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(c.token))))).replaceAll("+","-").replaceAll("/","_").slice(0,43);
    const result=await db.prepare(`INSERT INTO sessions
      SELECT ?,'user',170023,started+180 FROM b17_balance28c_budget
      WHERE reserved=40 AND started BETWEEN unixepoch()-55 AND unixepoch()
      AND started/86400=unixepoch()/86400 AND
      (SELECT sum(amount) FROM withdrawals WHERE applicant=170023)=1000000000
      ON CONFLICT DO NOTHING RETURNING actor`).bind(digest).all();
    return Response.json({ok:result.results.length===1,written:result.meta.rows_written});
  }
  let read=0;
  const DB={prepare(sql){
    if(!/^\s*SELECT\s/i.test(sql)||sql.includes(";"))throw Error("Denied");
    let s=db.prepare(sql);
    return {bind(...args){s=s.bind(...args);return this;},async all(){
      const r=await s.all();
      if(r.meta.rows_written!==0)throw Error("Mutation");
      read+=r.meta.rows_read;
      return r;
    },async first(col){const row=(await this.all()).results[0];return (col?row?.[col]:row)??null;}};
  }};
  const res=await app.fetch(new Request("https://fixture.invalid/my/balance?view="+path.slice(1),
    {headers:{Cookie:"jswb3_user="+c.token}}),{DB});
  const html=await res.text();
  return Response.json({ok:res.status===200&&html.includes("?view=activity")&&html.includes("<h2>"),read},
    {headers:{"Cache-Control":"no-store"}});
}
export async function run(key,send=fetch){
  const base="https://jswb3-staging-b17-balance28c-20261228.bitmorgan.workers.dev";
  const headers={"X-Sample":key};
  const start=performance.now();
  const init=await send(base+"/start",{method:"POST",headers,redirect:"error",signal:AbortSignal.timeout(5000)});
  if(!init.ok)throw Error("Setup HTTP "+init.status);
  const setup=await init.json();
  const written=setup.written;
  if(!setup.ok||!Number.isSafeInteger(written)||written<1||written>10)throw Error("Setup stop");
  let read=0;
  const times=[];
  for(let i=0;i<80;i++){
    if(read>90000||performance.now()-start>105000)throw Error("Budget stop "+i);
    await Promise.all(Array.from({length:8},async(_,j)=>{
      const t=performance.now();
      const r=await send(base+(j%2?"/requests":"/credits")+"?wave="+i,{headers,redirect:"error",signal:AbortSignal.timeout(5000)});
      if(!r.ok)throw Error("HTTP "+r.status);
      const row=await r.json();
      if(!row.ok||!Number.isSafeInteger(row.read)||row.read<1||row.read>1000)throw Error("Read stop "+i+" "+row.read);
      read+=row.read;times.push(performance.now()-t);
    }));
  }
  times.sort((a,b)=>a-b);
  return {n:times.length,read,written,ms:Math.round(performance.now()-start),p95:Math.round(times[607]),p99:Math.round(times[633])};
}
if(import.meta.main)console.log(await run(readFileSync(0,"utf8").trim()));

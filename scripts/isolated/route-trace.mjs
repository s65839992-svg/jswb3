// Dedicated staging control only, no bindings. Never persist raw headers or bodies.
import {readFileSync} from "node:fs";
export function routeModule(key,end){
  if(!/^[a-f0-9]{64}$/.test(key)||!Number.isSafeInteger(end)||end<=Date.now()||end>Date.now()+300000)throw Error("Bounds");
  return 'export default {fetch:req=>('+probe.toString()+')(req,'+JSON.stringify({key,end})+')};';
}
export function probe(req,c){
  const id=req.headers.get("X-B17-Id");
  const ok=Date.now()<c.end&&req.method==="POST"&&req.headers.get("X-Sample")===c.key&&
    /^t[0-9]{4}$/.test(id)&&/^\/sample\/[1-9]$/.test(new URL(req.url).pathname);
  return Response.json({id:ok?id:null},{status:ok?200:404,
    headers:{"X-B17-Route":ok?id:"rejected","Cache-Control":"no-store"}});
}
export async function inspect(r,id){
  const tag=r.headers.get("X-B17-Route");
  if(r.status===200&&tag===id)return (await r.json()).id===id?"ok":{id,mismatch:true};
  const ray=r.headers.get("cf-ray")??"";
  const server=r.headers.get("server");
  // HTML placeholders can span multiple network chunks. Keep a bounded prefix only.
  const reader=r.body?.getReader(),prefix=new Uint8Array(16384);
  let bytes=0;
  try{
    while(reader&&bytes<prefix.length){
      const {value,done}=await reader.read();
      if(done)break;
      const chunk=value.subarray(0,prefix.length-bytes);
      prefix.set(chunk,bytes);
      bytes+=chunk.length;
    }
  }finally{if(reader)void reader.cancel().catch(()=>{});}
  const body=new TextDecoder().decode(prefix.subarray(0,bytes));
  const code=body.match(/(?:error |error code: |cf-error-code">)(1[0-9]{3})/i)?.[1];
  return {id,status:r.status,marker:tag==="rejected"?"rejected":tag?"other":"missing",
    ray:/^[a-f0-9]{12,24}-[A-Z]{3}$/i.test(ray)?ray:null,
    notFound:/not found/i.test(body),workers:/workers\.dev/i.test(body),noRoute:/no route|nothing here|not configured|not yet|no worker|nothing is here|just been set up|a few minutes|yet to be configured/i.test(body),edge:server==="cloudflare",code,html:body.includes("<html"),bytes};
}
export async function trace(key,send=fetch,delay=750,rounds=100){
  const base="https://jswb3-staging-b17-trace35-20261228.bitmorgan.workers.dev";
  const start=performance.now(),errors=[];
  let n=0;
  for(let wave=0;wave<rounds;wave++){
    if(performance.now()-start>120000||errors.length>=10)break;
    await Promise.all(Array.from({length:9},async(_,i)=>{
      const id="t"+String(++n).padStart(4,"0");
      const unique=(wave+i)%2===0;
      try{
        const res=await send(base+"/sample/"+(i+1)+(unique?"?id="+id:""),{method:"POST",
          redirect:"error",headers:{"X-Sample":key,"X-B17-Id":id},signal:AbortSignal.timeout(5000)});
        const result=await inspect(res,id);
        if(result!=="ok")errors.push({...result,unique});
      }catch{errors.push({id,unique,transport:true});}
    }));
    if(delay)await new Promise(resolve=>setTimeout(resolve,Math.max(0,start+(wave+1)*delay-performance.now())));
  }
  return {n,errors,ms:Math.round(performance.now()-start)};
}
export async function ready(check){
  const log=[];
  let streak=0;
  for(let i=0;i<10;i++){
    const {n,errors}=await check();
    streak=n===9&&!errors.length?streak+1:0;
    log.push({n,bad:errors.length,placeholder:errors.filter(e=>e.noRoute).length});
    if(streak===3)return {ready:true,log};
  }
  return {ready:false,log};
}
if(import.meta.main){
  const key=readFileSync(0,"utf8").trim();
  const result=await ready(()=>trace(key,fetch,2000,1));
  console.log(result);
  if(result.ready)console.log(JSON.stringify(await trace(key)));
}

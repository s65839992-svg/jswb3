// A short-lived, binding-free control. No request contents are echoed.
import {readFileSync} from "node:fs";
export function routeModule(key,end){
  if(!/^[a-f0-9]{64}$/.test(key)||!Number.isSafeInteger(end)||end<=Date.now()||end>Date.now()+300000)throw Error("Bounds");
  return 'export default {fetch:req=>('+probe.toString()+')(req,'+JSON.stringify({key,end})+')};';
}
export function probe(req,c){
  const path=new URL(req.url).pathname;
  const result=Date.now()>=c.end?"expired":req.method!=="POST"?"method":
    !/^\/sample\/[1-9]$/.test(path)?"path":req.headers.get("X-Sample")!==c.key?"header":"ok";
  return new Response(null,{status:result==="ok"?204:404,
    headers:{"X-B17-Route":"control34-"+result,"Cache-Control":"no-store"}});
}
export async function check(key,send=fetch,delay=1000){
  const base="https://jswb3-staging-b17-route34-20261228.bitmorgan.workers.dev";
  const results=[];
  const start=performance.now();
  for(let wave=0;wave<24;wave++){
    if(performance.now()-start>90000)throw Error("Deadline");
    const counts={};
    await Promise.all(Array.from({length:wave%2?9:3},async(_,i)=>{
      let category="transport";
      try{
        const r=await send(base+"/sample/"+(i+1),{method:"POST",redirect:"error",
          headers:{"X-Sample":key},signal:AbortSignal.timeout(5000)});
        const tag=r.headers.get("X-B17-Route");
        category=r.status+"-"+(/^control34-(ok|header|path|expired|method)$/.test(tag)?tag:"unmarked");
        await r.body?.cancel();
      }catch{/* fixed labels only */}
      counts[category]=(counts[category]??0)+1;
    }));
    results.push(counts);
    if(counts.transport||counts["404-control34-expired"])break;
    if(delay&&wave<23)await new Promise(resolve=>setTimeout(resolve,delay));
  }
  return results;
}
if(import.meta.main)console.log(JSON.stringify(await check(readFileSync(0,"utf8").trim())));

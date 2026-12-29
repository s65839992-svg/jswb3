import {inspect} from "./route-trace.mjs";
export async function sample(send=fetch,rounds=45,interval=1000,width=6){
  if(![6,9].includes(width)||!Number.isInteger(rounds)||rounds<1||rounds>60)throw Error("Bounds");
  const base="https://jswb3-staging-b17-entry41-20261229.bitmorgan.workers.dev/sample/";
  const start=performance.now(),errors=[];
  let n=0;
  for(let wave=0;wave<rounds&&errors.length<36;wave++){
    const ms=Math.round(performance.now()-start);
    await Promise.all(Array.from({length:width},async(_,i)=>{
      const id=++n,unique=i%2===1,method=i<2?"GET":"POST";
      const req={id,unique,method,ms};
      try{
        const r=await send(base+(unique?"?i="+id:""),{method,redirect:"error",signal:AbortSignal.timeout(3000)});
        if(r.status===204&&r.headers.get("X-B17-Route")==="entry41")return;
        const info=await inspect(r,String(id));
        const placeholder=!!(info.status===404&&info.marker==="missing"&&info.edge&&info.ray&&info.html&&info.noRoute);
        errors.push({...info,...req,placeholder});
      }catch{errors.push({...req,transport:true});}
    }));
    if(interval&&wave+1<rounds)await new Promise(r=>setTimeout(r,Math.max(0,start+(wave+1)*interval-performance.now())));
  }
  return {n,errors,ms:Math.round(performance.now()-start)};
}
if(import.meta.main)console.log(JSON.stringify(await sample()));

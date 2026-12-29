// Read-only bounded bursts. No account cookies, custom targets, redirects or retries.
import { setTimeout as pause } from "node:timers/promises";

const endpoint="https://jswb3-staging.bitmorgan.workers.dev/api/health";
async function probe(){
  const start=performance.now();
  try {
    const res=await fetch(endpoint,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)});
    if(!res.ok){await res.body?.cancel();return {error:res.status};}
    const data=await res.json();
    if(data.environment!=="staging" || data.status!=="ok" || data.depositVersion!=="20") return {error:"unexpected"};
    return {ms:performance.now()-start,cached:res.headers.get("cf-cache-status")==="HIT"};
  } catch(e){return {error:e.cause?.code??e.name};}
}

for(const concurrency of [1,4,8,16,32]){
  const times=[];
  let hits=0;
  for(let wave=0;wave<3;wave++){
    const results=await Promise.all(Array.from({length:concurrency},probe));
    const errors=results.filter(r=>r.error).map(r=>r.error);
    if(errors.length){
      console.error({concurrency,wave,errors});
      process.exitCode=1;
      break;
    }
    times.push(...results.map(r=>r.ms));
    hits+=results.filter(r=>r.cached).length;
    await pause(1500);
  }
  if(process.exitCode)break;
  times.sort((a,b)=>a-b);
  const pct=q=>Math.round(times[Math.ceil(times.length*q)-1]);
  console.log({concurrency,n:times.length,hits,p50:pct(.5),p95:pct(.95),max:pct(1)});
  if(pct(.95)>3000 || hits){process.exitCode=1;break;}
}

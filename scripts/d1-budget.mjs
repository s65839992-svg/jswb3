// Account-wide, read-only analytics. No database filter, D1 query or write endpoint.
import {quotaNotice} from "./d1-notice.mjs";
const account="3f936d5e498e806fb6f514c7436dd091";
const day=86400000;
const start=t=>Math.floor(t/day)*day;
const iso=t=>new Date(t).toISOString();
const count=n=>Number.isSafeInteger(n)&&n>=0;
export const policy=Object.freeze({daily:100000,warn:50000,stop:70000,drill:5000,
  drillWarn:4000,wave:250,maxAgeMs:60000,remotePaused:true});

export function queryAt(now){
  return {query:`query($a:String!){viewer{accounts(filter:{accountTag:$a}){
    d1AnalyticsAdaptiveGroups(limit:1,filter:{datetime_geq:"${iso(start(now))}",datetime_lt:"${iso(now)}"}){
      sum{rowsWritten}
    }
  }}}`,variables:{a:account}};
}

export function sample(result,at){
  const accounts=result?.data?.viewer?.accounts;
  const groups=accounts?.[0]?.d1AnalyticsAdaptiveGroups;
  const used=groups?.[0]?.sum?.rowsWritten;
  if((result?.errors!=null&&(!Array.isArray(result.errors)||result.errors.length))||
     !Array.isArray(accounts)||accounts.length!==1||!Array.isArray(groups)||groups.length!==1||
     !count(used)||!count(at))throw Error("Missing account usage");
  return {at,used};
}

export async function readUsage(token,send=fetch,clock=Date.now){
  if(!token)throw Error("No analytics credential");
  const at=clock();
  const res=await send("https://api.cloudflare.com/client/v4/graphql",{
    method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000),
    headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify(queryAt(at))
  });
  if(!res.ok)throw Error("Analytics unavailable");
  return sample(await res.json(),at);
}

// For offline planning only. Reservations are charged in full, even on
// timeout. Analytics may include them already; double counting is intentional.
export function budget(now,prior=0){
  if(!count(now)||!count(prior))throw Error("Invalid budget baseline");
  const epoch=start(now);
  let charged=prior,peak=0,last=-1,lastReservation=-1,halted=null;
  let previousTime=now;
  function check(usage,time,wave=0){
    const stop=reason=>{halted??=reason;return {level:"stop",reason:halted,remoteAllowed:false,charged};};
    if(halted)return stop(halted);
    if(!count(time)||start(time)!==epoch)return stop("new_day");
    if(time<previousTime)return stop("clock_regressed");
    previousTime=time;
    if(!count(usage?.at)||!count(usage.used)||start(usage.at)!==epoch||
       usage.at>time||time-usage.at>policy.maxAgeMs||usage.at<last)return stop("invalid_usage");
    if(usage.used<peak)return stop("usage_regressed");
    peak=usage.used;
    last=usage.at;
    if(!count(wave)||wave>policy.wave)return stop("unbounded_wave");
    const projected=peak+charged+wave;
    if(peak>=policy.daily)return stop("quota_exhausted");
    if(projected>=policy.stop)return stop("business_reserve");
    if(charged+wave>policy.drill)return stop("drill_cap");
    if(wave>0&&usage.at===lastReservation)return stop("fresh_sample_required");
    if(wave>0)lastReservation=usage.at;
    charged+=wave;
    return {level:projected>=policy.warn||charged>=policy.drillWarn?"warn":"ok",projected,charged,
      remoteAllowed:!policy.remotePaused&&wave>0};
  }
  return {check};
}

export function report(usage,now=Date.now()){
  return {...budget(now).check(usage,now),used:usage?.used??null,reset:iso(start(now)+day)};
}

// No remote write callback. A stop terminates the watch, including at midnight.
export async function monitor({watch=false,read,emit,clock=Date.now,
  sleep=()=>new Promise(resolve=>setTimeout(resolve,60000))}){
  const guard=budget(clock());
  do{
    let state;
    try{
      const usage=await read();
      const now=clock();
      state={...guard.check(usage,now),used:usage.used,reset:iso(start(now)+day)};
    }
    catch{state={level:"stop",reason:"analytics_unavailable",remoteAllowed:false};}
    try{await emit(state);}catch{return 2;}
    if(!watch||state.level==="stop")return {ok:0,warn:1,stop:2}[state.level];
    await sleep();
  }while(true);
}

if(import.meta.main){
  let notify;
  if(process.argv.includes("--notify")){
    try{notify=quotaNotice(process.env.JSWB3_D1_ALERT_URL);}
    catch{console.error("Invalid staging quota receiver");process.exit(2);}
  }
  process.exitCode=await monitor({
    watch:process.argv.includes("--watch"),
    read:()=>readUsage(process.env.CLOUDFLARE_API_TOKEN),
    emit:async state=>{
      (state.level==="ok"?console.log:console.error)(JSON.stringify(state));
      try{await notify?.(state);}
      catch{console.error("Quota alert not acknowledged. Monitoring stopped.");throw Error();}
    }
  });
}

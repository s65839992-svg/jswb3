import {execFileSync} from "node:child_process";
import {manual,manifest,account,database,receipt} from "./staging-schema.mjs";
import {policy,readUsage} from "./d1-budget.mjs";

async function applied(token){
  const res=await fetch("https://api.cloudflare.com/client/v4/accounts/"+account+"/d1/database/"+database+"/query",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
    headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify({sql:"SELECT name FROM d1_migrations ORDER BY id"})
  });
  if(!res.ok)throw Error("Cannot read staging migration history");
  const data=await res.json();
  if(!data.success||data.result?.length!==1||!data.result[0].success)throw Error("Invalid D1 response");
  return data.result[0].results.map(row=>row.name);
}

function apply(token){
  // Never pass the analytics credential or a fallback user profile to cf.
  execFileSync("node_modules/.bin/cf",["d1","migrations","apply",database,"--mode","staging"],{
    stdio:"ignore",env:{PATH:process.env.PATH,CI:"true",HOME:process.env.RUNNER_TEMP,
      CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token}
  });
}

export async function migrate(e,{history=applied,execute=apply,usage=readUsage,clock=Date.now,plan=manifest()}={}){
  manual(e,"staging-d1");
  const write=e.MODE==="apply";
  if(!["verify","apply"].includes(e.MODE)||!e.D1_TOKEN||e.APPROVED_DIGEST!==plan.digest)
    throw Error("Missing staging credential or invalid migration plan");
  const before=await history(e.D1_TOKEN);
  if(before.length<29||before.some((name,i)=>name!==plan.names[i]))throw Error("Unexpected D1 history");
  if(before.length!==plan.names.length){
    if(!write||e.CONFIRM!=="MIGRATE jswb3-staging"||!e.RECOVERY_REF?.trim()||
       !e.ANALYTICS_TOKEN||e.ANALYTICS_TOKEN===e.D1_TOKEN)throw Error("Pending migrations without approval");
    const reserve=JSON.parse(e.RESERVATION||"{}");
    const {at,used}=await usage(e.ANALYTICS_TOKEN);
    const now=clock();
    if(![at,used,reserve.at,reserve.rows,reserve.other].every(n=>Number.isSafeInteger(n)&&n>=0)||
       [at,reserve.at].some(t=>t>now||now-t>policy.maxAgeMs||Math.floor(t/86400000)!==Math.floor(now/86400000))||
       reserve.sha!==e.GITHUB_SHA||reserve.run!==e.GITHUB_RUN_ID||!reserve.rows||
       used+reserve.rows+reserve.other>=policy.warn)throw Error("Missing, stale or unsafe UTC write budget");
    await execute(e.D1_TOKEN);
    const after=await history(e.D1_TOKEN);
    if(after.length!==plan.names.length||after.some((n,i)=>n!==plan.names[i]))throw Error("Incomplete migration");
  }
  return receipt(e.GITHUB_SHA,plan,clock());
}
if(import.meta.main)console.log("Verified staging schema:",await migrate(process.env));

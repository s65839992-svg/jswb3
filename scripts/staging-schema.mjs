import {createHash} from "node:crypto";
import {readFileSync,readdirSync} from "node:fs";

export const account="3f936d5e498e806fb6f514c7436dd091";
export const database="74069c96-e73b-4f8d-b4d5-29aed62a6c99";

export function manifest(dir="migrations"){
  const names=readdirSync(dir).sort();
  if(names.length<29)throw Error("Missing baseline migrations");
  const hash=createHash("sha256");
  for(const [i,name] of names.entries()){
    if(!/^\d{4}_[a-z0-9_]+\.sql$/.test(name)||Number(name.slice(0,4))!==i+1)
      throw Error("Unexpected migration sequence");
    hash.update(name+"\0").update(readFileSync(dir+"/"+name)).update("\0");
    if(dir==="migrations"&&i===28&&hash.copy().digest("hex")!=="acdb296c2fc2ee0bfa53f7405bed6c86edff5d27073472229b81f44a372b32a1")
      throw Error("Historical migration edited");
  }
  return {names,digest:hash.digest("hex")};
}

export function manual(e,workflow){
  if(e.GITHUB_REPOSITORY!=="s65839992-svg/jswb3"||e.GITHUB_REF!=="refs/heads/main"||
    e.GITHUB_EVENT_NAME!=="workflow_dispatch"||e.GITHUB_RUN_ATTEMPT!=="1"||
    e.GITHUB_WORKFLOW_REF!==e.GITHUB_REPOSITORY+"/.github/workflows/"+workflow+".yml@refs/heads/main"||
    !/^[a-f0-9]{40}$/.test(e.GITHUB_SHA??"")||e.APPROVED_SHA!==e.GITHUB_SHA)
    throw Error("Requires fresh manual staging dispatch at approved main SHA");
}

export function receipt(sha,plan,at){
  return [account,database,sha,plan.digest,at].join(":");
}

export function checkRelease(e,now=Date.now(),plan=manifest()){
  manual(e,"staging");
  const at=Number(e.SCHEMA_RECEIPT?.split(":").at(-1));
  if(!Number.isSafeInteger(at)||at>now||now-at>3600000||
    e.SCHEMA_RECEIPT!==receipt(e.GITHUB_SHA,plan,at))throw Error("Missing, stale or mismatched staging D1 verification");
}

if(import.meta.main)console.log(manifest().digest);

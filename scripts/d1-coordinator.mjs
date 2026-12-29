// One staging supervisor owns account telemetry and the UTC-day budget.
// Workers get no token, target URL, database handle or write capability.
import {budget,policy} from "./d1-budget.mjs";

const valid=(id,rows)=>typeof id==="string"&&/^[A-Za-z0-9_-]{1,64}$/.test(id)&&
  Number.isSafeInteger(rows)&&rows>0&&rows<=policy.wave;

// A trusted supervisor supplies the last complete checkpoint, never a worker.
export function coordinator({baseline,read,clock=Date.now,onState=()=>{},resume}){
  const now=clock(),day=Math.floor(now/86400000);
  if(!baseline||baseline.day!==day||!Number.isSafeInteger(baseline.charged)||
     baseline.charged<0||baseline.charged>policy.drill)throw Error("Current baseline required");
  const initial=baseline.charged;
  const requests=new Map();
  let tail=Promise.resolve(),halted=null,charged=baseline.charged;
  let lastAt=-1,peak=0;
  if(resume!==undefined){
    const invalid=()=>{throw Error("Invalid quota checkpoint")};
    if(resume?.version!==1||resume.day!==day||resume.initial!==initial||
       !Array.isArray(resume.requests)||resume.requests.length>policy.drill||
       !Number.isSafeInteger(resume.peak)||resume.peak<0||
       !(resume.halted===null||typeof resume.halted==="string"&&/^[a-z_]{1,40}$/.test(resume.halted)))invalid();
    for(const pair of resume.requests){
      if(!Array.isArray(pair)||pair.length!==2||!valid(...pair)||requests.has(pair[0]))invalid();
      requests.set(...pair);
      charged+=pair[1];
    }
    if(charged!==resume.charged||charged>policy.drill||
       (requests.size?(!Number.isSafeInteger(resume.lastAt)||resume.lastAt>now||
        Math.floor(resume.lastAt/86400000)!==day):resume.lastAt!==-1))invalid();
    ({lastAt,peak,halted}=resume);
  }
  const guard=budget(now,charged);
  const state=(level,reason)=>({level,reason,charged,remoteAllowed:false});
  function stop(reason){
    halted??=reason;
    return state("stop",halted);
  }
  async function decide(request){
    if(halted)return stop(halted);
    if(!valid(request.id,request.rows))return stop("invalid_plan");
    if(Math.floor(clock()/86400000)!==day)return stop("new_day");
    const prior=requests.get(request.id);
    if(prior!==undefined){
      if(request.rows!==prior)return stop("conflicting_plan");
      return state("duplicate","already_charged");
    }
    let usage;
    try{usage=await read();}catch{return stop("analytics_unavailable");}
    if(usage?.at<=lastAt||usage?.used<peak)return stop("usage_regressed");
    const result=guard.check(usage,clock(),request.rows);
    if(result.level==="stop")return stop(result.reason);
    lastAt=usage.at;
    peak=usage.used;
    charged=result.charged;
    requests.set(request.id,request.rows);
    return {...result,remoteAllowed:false};
  }
  function submit(input){
    const request={id:input?.id,rows:input?.rows};
    const next=tail.then(async()=>{
      const result=await decide(request);
      if(result.level!=="duplicate")await onState({...result});
      return result;
    }).catch(()=>stop("coordinator_failure"));
    tail=next;
    return next;
  }
  function attach(child){
    child.on("message",async message=>{
      const result=await submit(message);
      // Lost responses never refund a reservation. A retry must reuse its ID.
      if(child.connected)child.send(result,()=>{});
    });
  }
  function checkpoint(){
    return tail.then(()=>({version:1,day,initial,charged,peak,lastAt,halted,requests:[...requests]}));
  }
  return {submit,attach,checkpoint};
}

// Staging planning only. The store must supply linearizable reads and atomic
// compare-and-swap. A missing record is never interpreted as unused quota.
import {createHash} from "node:crypto";
import {coordinator} from "./d1-coordinator.mjs";
import {policy,queryAt} from "./d1-budget.mjs";

const utcDay=ms=>Math.floor(ms/86400000);
const fail=()=>{throw Error("Invalid shared quota state");};
const scope=ms=>"jswb3/staging/d1/"+queryAt(ms).variables.a+"/"+utcDay(ms);
const digest=body=>createHash("sha256").update(body).digest("hex");
function encode(state){
  const body=JSON.stringify(state);
  return JSON.stringify({body,checksum:digest(body)});
}

// Explicit offline bootstrap from an independently verified starting total.
// Never called on read errors. This function does not create any storage.
export async function initialRecord(baseline,now){
  const guard=coordinator({baseline,clock:()=>now});
  return {key:scope(now),value:encode({version:1,key:scope(now),revision:0,
    savedAt:now,checkpoint:await guard.checkpoint(),pending:null,delivered:null})};
}

function decode(value,key,now,minimum){
  if(typeof value!=="string"||value.length>1000000)fail();
  const {body,checksum}=JSON.parse(value);
  if(typeof body!=="string"||digest(body)!==checksum)fail();
  const s=JSON.parse(body);
  if(s.version!==1||s.key!==key||!Number.isSafeInteger(s.revision)||s.revision<minimum||
     !Number.isSafeInteger(s.savedAt)||s.savedAt>now||utcDay(s.savedAt)!==utcDay(now)||
     ![null,"warn","stop"].includes(s.pending)||![null,"warn","stop"].includes(s.delivered)||
     !s.checkpoint||s.checkpoint.day!==utcDay(now))fail();
  if(s.checkpoint.lastAt>s.savedAt||
     (s.pending!==null&&s.pending===s.delivered)||
     (s.delivered==="stop"&&s.pending!==null)||
     Boolean(s.checkpoint.halted)!==(s.pending==="stop"||s.delivered==="stop"))fail();
  return s;
}

// Retain this small receipt independently from the mutable shared object.
// It identifies the last trusted version without exposing request identifiers.
function receipt(key,revision,value){
  return Object.freeze({key,revision,digest:digest(value)});
}
function validateReceipt(pin,key,revision,value){
  if(!pin)return;
  if(pin.key!==key||!Number.isSafeInteger(pin.revision)||pin.revision<0||
     !/^[a-f0-9]{64}$/.test(pin.digest)||revision<pin.revision||
     (revision===pin.revision&&digest(value)!==pin.digest))fail();
}

export function sharedPlanner({store,read,notify,clock=Date.now,minimumRevision=0,trusted=null}){
  const started=clock(),key=scope(started);
  if(!Number.isSafeInteger(minimumRevision)||minimumRevision<0)fail();
  let floor=minimumRevision,blocked=false,pin=trusted;
  const stopped=reason=>({level:"stop",reason,remoteAllowed:false});
  async function load(){
    const record=await store.get(key);
    const now=clock();
    if(!record||!record.tag||scope(now)!==key||now<started)fail();
    const state=decode(record.value,key,now,floor);
    validateReceipt(pin,key,state.revision,record.value);
    floor=state.revision;
    const cp=state.checkpoint;
    const guard=coordinator({baseline:{day:cp.day,charged:cp.initial},read,clock,resume:cp});
    return {state,tag:record.tag,guard};
  }
  async function save({state,tag}){
    const time=clock();
    if(scope(time)!==key||time<state.savedAt||state.revision<floor)fail();
    state.savedAt=time;
    state.revision++;
    const value=encode(state);
    const accepted=await store.swap(key,tag,value);
    if(accepted===false)return false;
    if(accepted!==true||scope(clock())!==key)fail();
    // Conditional success alone is not evidence of readable persisted state.
    const committed=await store.get(key);
    if(!committed?.tag||scope(clock())!==key)fail();
    const actual=decode(committed.value,key,clock(),Math.max(floor,state.revision));
    validateReceipt(receipt(key,state.revision,value),key,actual.revision,committed.value);
    if(actual.revision>state.revision)return false;
    pin=receipt(key,state.revision,value);
    floor=state.revision;
    return true;
  }
  async function apply(plan){
    if(blocked)return stopped("local_stop");
    let stopReason=null;
    try{
      for(let retry=0;retry<8;retry++){
        const row=await load();
        const {state,guard}=row;
        if(state.pending){
          // A crash after receipt but before clearing this flag can repeat
          // delivery. Each host must use the same receiver idempotency key.
          await notify({level:state.pending,day:state.checkpoint.day});
          state.delivered=state.pending;
          state.pending=null;
          if(!await save(row))continue;
          continue;
        }
        if(state.checkpoint.halted)return stopped(state.checkpoint.halted);
        if(!plan)return {level:"idle",charged:state.checkpoint.charged,remoteAllowed:false};
        // A losing compare-and-swap must not erase an observed stop.
        const decision=stopReason?stopped(stopReason):await guard.submit(plan);
        if(decision.level==="stop")stopReason=decision.reason;
        if(decision.level==="duplicate")return decision;
        state.checkpoint=await guard.checkpoint();
        if(stopReason)state.checkpoint.halted=stopReason;
        if(["warn","stop"].includes(decision.level)&&state.delivered!==decision.level)
          state.pending=decision.level;
        if(!await save(row))continue;
        if(state.pending){
          const status=await apply(null);
          if(status.level==="stop")return status;
        }
        return {...decision,remoteAllowed:false};
      }
      blocked=true;
      return stopped("contention");
    }catch{
      blocked=true;
      return stopped("shared_state_unavailable");
    }
  }
  return {
    async receipt(){
      const row=await load();
      return receipt(key,row.state.revision,encode(row.state));
    },
    submit:plan=>apply({id:plan?.id,rows:plan?.rows}),
    recover:()=>apply(null)
  };
}

// Future dedicated private staging bucket binding only. No credentials,
// endpoint, implicit initialization or unconditional overwrite.
export function stagingStore(bucket){
  const valid=key=>{
    const day=Number(key.split("/").at(-1));
    if(!policy.remotePaused||!Number.isSafeInteger(day)||day<0||key!==scope(day*86400000))fail();
  };
  return {
    async get(key){
      valid(key);
      const item=await bucket.get(key);
      if(!item||item.size>1000000)fail();
      return {tag:item.etag,value:await item.text()};
    },
    async swap(key,tag,value){
      valid(key);
      if(typeof tag!=="string"||!tag||tag==="*")fail();
      const result=await bucket.put(key,value,{onlyIf:{etagMatches:tag}});
      if(result===null)return false;
      if(!result?.etag)fail();
      return true;
    }
  };
}

// Closed-day recovery never creates a baseline, issues plans or reads today's
// quota. A trusted inventory must identify each prior day and revision floor.
export async function recoverClosedDay({day,minimumRevision,clock=Date.now,store,notify,trusted=null}){
  const stopped=reason=>({level:"stop",reason,remoteAllowed:false});
  try{
    if(!Number.isSafeInteger(day)||day<0||!Number.isSafeInteger(minimumRevision)||minimumRevision<0)fail();
    const end=(day+1)*86400000-1,key=scope(end);
    let floor=minimumRevision;
    for(let retry=0;retry<8;retry++){
      if(clock()<=end)fail();
      const record=await store.get(key);
      if(!record?.tag)fail();
      const state=decode(record.value,key,end,floor);
      validateReceipt(trusted,key,state.revision,record.value);
      const cp=state.checkpoint;
      coordinator({baseline:{day,charged:cp.initial},clock:()=>end,resume:cp});
      if(!state.pending)return {level:"settled",day,revision:state.revision,remoteAllowed:false};
      floor=state.revision;
      await notify({day,level:state.pending});
      if(clock()<=end)fail();
      // Keep savedAt as the timestamp of the original budget observation.
      state.delivered=state.pending;
      state.pending=null;
      state.revision++;
      const ok=await store.swap(key,record.tag,encode(state));
      if(ok===true){
        const persisted=await store.get(key);
        if(!persisted?.tag||persisted.value!==encode(state))fail();
        return {level:"settled",day,revision:state.revision,remoteAllowed:false};
      }
      if(ok!==false)fail();
    }
    return stopped("contention");
  }catch{return stopped("closed_day_unavailable");}
}

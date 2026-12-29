// Read the isolated receipt store, never enable another timer on missing evidence.
export const watchQuery="SELECT at,state FROM b17_watch25 ORDER BY at LIMIT 65";
export function report(rows,start,now){
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(now)||start<1||now<start||
    !Array.isArray(rows)||rows.length>64)throw Error("Invalid watch export");
  const end=start+604800;
  let previous=null,incident=null,openings=0,closed=0,gaps=0;
  for(const row of rows){
    if(!row||!Number.isSafeInteger(row.at)||row.at<start||row.at>=end||row.at>now||
        row.at<=(previous?.at??0)||!["ok","invalid","unavailable"].includes(row.state))
      throw Error("Invalid watch observation");
    if(row.at-(previous?.at??start)>(previous?22500:900))gaps++;
    if(row.state!=="ok"&&!incident){incident=row;openings++;}
    if(row.state==="ok"&&incident){incident=null;closed++;}
    previous=row;
  }
  const age=Math.min(now,end)-(previous?.at??start);
  const stale=age>(previous?22500:900);
  const status=rows.length===64?"capacity":now>=end?"expired":stale?"stale":
    !previous?"waiting":incident?"incident":"observed";
  return {status,samples:rows.length,openings,closed,gaps,stale,last:previous?.at??null,
    lastState:previous?.state??null,ends:end};
}

// Compare a complete desktop transition history with a separately scoped
// invocation count. A service binding cannot verify the public network path.
export function compareInterval(fault,recovery,invocations){
  if(!["invalid","unavailable"].includes(fault?.state)||recovery?.state!=="ok"||
    !Number.isSafeInteger(fault.at)||!Number.isSafeInteger(recovery.at)||fault.at<1||recovery.at<=fault.at)
    throw Error("Invalid desktop interval");
  const start=Math.floor(fault.at/1000),end=Math.floor(recovery.at/1000);
  const before=t=>Math.ceil((t-120)/300);
  const expected=before(end)-before(start);
  const rows=Array.isArray(invocations)?invocations:[];
  let success=0,errors=0;
  for(const row of rows){
    const {requests,errors:failed}=row?.sum??{};
    if(!Number.isSafeInteger(requests)||requests<0||!Number.isSafeInteger(failed)||failed<0||
       failed>requests||!row?.dimensions?.status)throw Error("Invalid remote counts");
    if(row.dimensions.status==="success")success+=requests-failed;
    errors+=row.dimensions.status==="success"?failed:requests;
  }
  return {durationMs:recovery.at-fault.at,expected,success,errors,
    result:errors?"remote_errors":expected>0&&success===expected?"paths_disagree":"insufficient_evidence"};
}

// Compare target transitions against an independently exported receiver log.
// Acknowledgement is transport evidence only, not operator intervention.
export function auditDelivery(rows,start,now,receipts,receiver){
  const snapshot=report(rows,start,now);
  const target=receipts.filter(r=>r.name==="watch_target");
  const ids=new Set(),remote=new Map();
  for(const event of receiver){
    if(event.name!=="watch_target")continue;
    if(typeof event.key!=="string"||!event.key||remote.has(event.key))throw Error("Ambiguous receiver log");
    remote.set(event.key,event);
  }
  let state="ok",matched=0,lastAck=0;
  for(const {at,state:raw} of rows){
    const health=raw==="ok"?"ok":"unavailable";
    if(health===state)continue;
    const local=target[matched],event=remote.get(local?.key);
    if(!local||!event||ids.has(local.key)||local.health!==health||event.health!==health||
      local.seen!==at*1000||event.seen!==local.seen||event.environment!=="staging"||
      !Number.isSafeInteger(local.acked)||local.acked<lastAck||local.acked<local.seen||local.acked>now*1000+999)
      throw Error("Unconfirmed target transition");
    lastAck=local.acked;
    ids.add(local.key);
    matched++;
    state=health;
  }
  if(matched!==target.length||matched!==remote.size)throw Error("Unexpected target transition");
  return {matched,closed:snapshot.closed,status:snapshot.status};
}

// Check complete UTC minute buckets, not just totals that can mask a skipped tick.
export function checkTicks(rows,from,to){
  if(!Array.isArray(rows)||![from,to].every(t=>Number.isSafeInteger(t)&&t>0&&t%60===0)||
      to<=from||to-from>604800)throw Error("Invalid window");
  const slots=new Map();
  for(let t=Math.ceil((from-120)/300)*300+120;t<to;t+=300)slots.set(t,0);
  let failures=0,extra=0;
  for(const row of rows){
    const {datetimeMinute,status}=row.dimensions??{};
    const {requests,errors}=row.sum??{};
    const t=Date.parse(datetimeMinute)/1000;
    if(!Number.isInteger(t)||t%60||t<from||t>=to||!status||
       !Number.isSafeInteger(requests)||requests<1||!Number.isSafeInteger(errors)||errors<0||errors>requests)
      throw Error("Invalid minute");
    failures+=status==="success"?errors:requests;
    if(!slots.has(t))extra+=requests;
    else slots.set(t,slots.get(t)+requests);
  }
  let missing=0;
  for(const n of slots.values())if(!n)missing++;else extra+=n-1;
  return {expected:slots.size,missing,extra,failures,ok:slots.size>0&&!missing&&!extra&&!failures};
}

// Optional staging receiver. Never forward provider responses, identities or credentials.
import {confirmDelivery} from "./staging-response.mjs";

export function quotaNotice(endpoint,send=fetch,clock=Date.now){
  const url=new URL(endpoint);
  if(url.protocol!=="https:"||url.username||url.password||url.hash)
    throw Error("Invalid staging receiver");
  const delivered=new Set(),pending=new Map();
  return async state=>{
    if(state.level==="ok")return;
    if(!["warn","stop"].includes(state.level))throw Error("Invalid alert level");
    const day=new Date(Number.isSafeInteger(state.day)?state.day*86400000:clock()).toISOString().slice(0,10);
    const key="staging-d1-"+day+"-"+state.level;
    if(delivered.has(key))return;
    if(pending.has(key))return pending.get(key);
    const task=Promise.resolve().then(()=>deliver(state.level,day,key));
    pending.set(key,task);
    try{await task;}finally{pending.delete(key);}
  };
  async function deliver(level,day,key){
    const body=JSON.stringify({environment:"staging",name:"d1_account_writes",day,level,key});
    for(let attempt=0;attempt<2;attempt++){
      try{
        const response=await send(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
          headers:{"Content-Type":"application/json","Idempotency-Key":key},body});
        await confirmDelivery(response,key);
        delivered.add(key);
        return;
      }catch{
        if(attempt===1)throw Error("Quota alert not acknowledged");
      }
    }
  };
}

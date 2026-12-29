// Offline bridge for an isolated two-message drill. No provider credentials,
// recipient details, inbox contents or network calls are persisted here.
import {alertQueue} from "../staging-alerts.mjs";
export function notice(event){
  const {environment,name,health,key,id,seen}=event;
  if(environment!=="staging"||name!=="launch_feed"||
     ![1,2].includes(id)||health!==(id===1?"unavailable":"ok")||
     !/^staging-[a-f0-9-]{36}-[12]$/.test(key)||!key.endsWith("-"+id)||
     !Number.isSafeInteger(seen)||seen<=0)throw Error("Invalid drill event");
  const state=id===1?"模拟采集异常 / Simulated feed outage":"模拟采集恢复 / Simulated feed recovery";
  return {subject:"[JSwb3 staging 演练] "+state+" "+key.slice(-10),
    text:key+"\n"+state+"\n"+new Date(seen).toISOString()+"\n仅限隔离演练，无需操作。 Test only. No action required.",
    idempotencyKey:key};
}
export async function drill(file,step,receipt){
  const q=alertQueue(file,"launch");
  try{
    const done=q.receipts();
    if(![1,2].includes(step)||done.length!==step-1)throw Error("Unexpected drill sequence");
    if(!q.status().pending)q.observe(step===1?null:
      ["launch_hold","launch_review","launch_integrity"].map(name=>({name,health:"ok"})),Date.now());
    if(q.status().pending!==1)throw Error("Expected one isolated event");
    let mail;
    try{
      await q.flush("https://isolated.invalid/receipt",async(_,init)=>{
        const event=JSON.parse(init.body);
        if(event.id!==step)throw Error();
        mail=notice(event);
        if(receipt?.key!==event.key||receipt.subject!==mail.subject||receipt.inbox!==true||
           receipt.delivered!==true||receipt.addressMatch!==true)throw Error();
        return Response.json({ack:event.key});
      });
    }catch(error){
      if(!receipt&&mail&&q.status().pending===1)return mail;
      throw error;
    }
    return {confirmed:q.receipts().length,pending:q.status().pending};
  }finally{q.close();}
}

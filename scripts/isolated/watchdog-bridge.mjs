// Bounded watchdog drill. One shared reader routes receipts by delivery key.
// Real HTTP delivery continues to use the regular queue and its own timeout.
import {createInterface} from "node:readline";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {alertQueue} from "../staging-alerts.mjs";
import {supervise} from "../staging-watchdog-poller.mjs";

export function bridge(input,output,timeout=20000){
  const lines=createInterface({input,terminal:false});
  const waiting=new Map();
  let closed=false;
  function stop(){
    closed=true;
    for(const {finish} of waiting.values())finish(false);
  }
  lines.on("close",stop);
  lines.on("line",line=>{
    if(line.length>1024)return;
    let row;
    try{row=JSON.parse(line);}catch{return;}
    const entry=waiting.get(row?.key);
    if(entry&&row.subject===entry.subject&&row.inbox===true&&row.delivered===true&&row.addressMatch===true)
      entry.finish(true);
  });
  function send(_,init){
    const e=JSON.parse(init.body);
    if(closed||e.environment!=="staging"||!["poll_stale","delivery_overdue"].includes(e.name)||
      !["heartbeat_stale","open","ok"].includes(e.health)||e.key!==init.headers["Idempotency-Key"]||
      !/^staging-[a-f0-9-]{36}-[1-4]$/.test(e.key)||waiting.has(e.key))return Response.error();
    const subject="[JSwb3 staging 演练] "+(e.name==="poll_stale"?"轮询":"投递")+
      (e.health==="ok"?"恢复":"异常")+" "+e.key.slice(-10);
    return new Promise(resolve=>{
      const finish=ok=>{
        clearTimeout(timer);
        waiting.delete(e.key);
        resolve(ok?Response.json({ack:e.key}):Response.error());
      };
      const timer=setTimeout(()=>finish(false),timeout);
      waiting.set(e.key,{subject,finish});
      output.write(JSON.stringify({key:e.key,subject,text:e.key+"\n仅限隔离演练，无需操作。 "+e.health})+"\n");
    });
  }
  return {send,close:()=>{stop();lines.close();}};
}

export async function concurrentDrill(send){
  const dir=mkdtempSync(join(tmpdir(),"watch57-")),source=join(dir,"source"),file=join(dir,"side");
  const now=Date.now(),first=1798427520;
  const rows=[{at:first,state:"unavailable"},{at:first+300,state:"ok"}];
  for(let at=first+300+21600;at*1000<=now-181000;at+=21600)rows.push({at,state:"ok"});
  const run=()=>supervise({source,file,endpoint:"https://isolated.invalid/receipt",send,limit:1});
  try{
    const q=alertQueue(source,"watch25");
    try{
      q.observe(rows,now-181000);
      await run();
      await q.flush("https://primary.invalid/mock",async(_,init)=>Response.json({ack:JSON.parse(init.body).key}));
      q.observe(rows,Date.now());
    }finally{q.close();}
    await run();
    const side=alertQueue(file,"watchdog");
    try{
      const receipts=side.receipts();
      if(side.status().pending||receipts.length!==4||
        ["poll_stale","delivery_overdue"].some(name=>{
          const pair=receipts.filter(e=>e.name===name);
          return pair.length!==2||pair[0].health==="ok"||pair[1].health!=="ok";
        }))throw Error("Incomplete watchdog drill");
      return receipts.map(e=>({name:e.name,health:e.health,ms:e.acked-e.seen}));
    }finally{side.close();}
  }finally{rmSync(dir,{recursive:true,force:true});}
}
if(import.meta.main){
  const relay=bridge(process.stdin,process.stdout);
  try{console.log(JSON.stringify(await concurrentDrill(relay.send)));}
  finally{relay.close();}
}

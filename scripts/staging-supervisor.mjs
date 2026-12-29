// Foreground supervisor only. No installation, cron, D1 access or notification
// channel here. Run the independent watchdog separately from another host.
import {spawn} from "node:child_process";
import {setTimeout as pause} from "node:timers/promises";
import {fileURLToPath} from "node:url";

export async function supervise(run,signal,sleep=pause,log=console.error){
  let failures=0;
  while(!signal.aborted){
    const start=performance.now();
    const code=await run(signal);
    if(signal.aborted)return;
    if(code===2)throw Error("Poller configuration or state requires review");
    if(performance.now()-start>=300000)failures=0;
    const delay=Math.min(60000,1000*2**Math.min(failures++,6));
    log(JSON.stringify({event:"poller_stopped",restartMs:delay}));
    try{await sleep(delay,undefined,{signal});}
    catch(error){if(!signal.aborted)throw error;}
  }
}

if(import.meta.main){
  const stop=new AbortController();
  for(const name of ["SIGTERM","SIGINT"])process.once(name,()=>stop.abort());
  const env={};
  for(const name of ["JSWB3_ALERT_PROFILE","JSWB3_ALERT_DB","JSWB3_MONITOR_URL","JSWB3_ALERT_URL","NODE_EXTRA_CA_CERTS"])
    if(process.env[name])env[name]=process.env[name];
  try{
    await supervise(signal=>new Promise((resolve,reject)=>{
      const child=spawn(process.execPath,[fileURLToPath(new URL("./staging-poller.mjs",import.meta.url))],
        {env,stdio:["ignore","inherit","inherit"]});
      const terminate=()=>child.kill("SIGTERM");
      signal.addEventListener("abort",terminate,{once:true});
      child.once("error",reject);
      child.once("close",code=>{
        signal.removeEventListener("abort",terminate);
        resolve(code);
      });
    }),stop.signal);
  }catch{
    console.error("Staging supervision stopped");
    process.exitCode=2;
  }
}

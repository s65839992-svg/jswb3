// Independent consumer of staging-monitor.sql. No access to Worker credentials.
// One persistent local DB per monitored environment. Only fixed labels leave the process.
import { DatabaseSync } from "node:sqlite";
const checks=["BEP20","TRC20","settlement_mismatch","negative_balance","payout_audit_missing",
  "payout_audit_orphan","payout_role_overlap","deposit_role_overlap","duplicate_payout"];
const states=new Set(["unobserved","heartbeat_stale","unavailable","open","ok"]);
export function alertQueue(file){
  const db=new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS last_check(name TEXT PRIMARY KEY,health TEXT,seen INTEGER);
    CREATE TABLE IF NOT EXISTS queue(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,health TEXT,seen INTEGER);
    CREATE INDEX IF NOT EXISTS by_check ON queue(name,id);
    CREATE TABLE IF NOT EXISTS source(id TEXT PRIMARY KEY);`);
  db.prepare("INSERT INTO source SELECT ? WHERE NOT EXISTS(SELECT 1 FROM source)").run(crypto.randomUUID());
  const source=db.prepare("SELECT id FROM source").get().id;
  function observe(rows,seen){
    if(!Number.isSafeInteger(seen)||seen<1) throw Error("Invalid observation time");
    const valid=Array.isArray(rows)&&rows.length===checks.length&&
      checks.every(name=>rows.some(r=>r?.name===name&&states.has(r.health)));
    const items=[{name:"monitor_feed",health:valid?"ok":"unavailable"},...valid?rows:[]];
    db.exec("BEGIN IMMEDIATE");
    try{
      for(const {name,health} of items){
        const last=db.prepare("SELECT * FROM last_check WHERE name=?").get(name);
        if(last&&last.seen>=seen) continue;
        if((last?.health??"ok")!==health)
          db.prepare("INSERT INTO queue(name,health,seen) VALUES(?,?,?)").run(name,health,seen);
        db.prepare("INSERT OR REPLACE INTO last_check VALUES(?,?,?)").run(name,health,seen);
      }
      db.exec("COMMIT");
    }catch(e){db.exec("ROLLBACK");throw e;}
    return valid;
  }
  async function flush(endpoint,send=fetch){
    const url=new URL(endpoint);
    if(url.protocol!=="https:"||url.username||url.password)throw Error("Invalid receiver");
    // Preserve order within each check. A failing check cannot starve the others.
    const blocked=new Set();
    const deadline=performance.now()+15000;
    for(let round=0;round<10 && performance.now()<deadline;round++){
      const events=db.prepare(`SELECT * FROM queue WHERE id IN
        (SELECT min(id) FROM queue GROUP BY name) ORDER BY id`).all()
        .filter(event=>!blocked.has(event.name));
      if(!events.length)break;
      await Promise.all(events.map(async event=>{
        const key="staging-"+source+"-"+event.id;
        try{
          const response=await send(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
            headers:{"Content-Type":"application/json","Idempotency-Key":key},
            body:JSON.stringify({environment:"staging",...event,key})});
          if(!response.ok||response.status===202){
            await response.body?.cancel();
            throw Error("Receiver unavailable");
          }
          if((await response.json()).ack!==key)throw Error("Missing matching acknowledgement");
          db.prepare("DELETE FROM queue WHERE id=?").run(event.id);
        }catch{blocked.add(event.name);}
      }));
    }
    if(blocked.size)throw Error("Staging alert delivery incomplete");
    return status().pending;
  }
  function status(){
    const {pending,oldest}=db.prepare("SELECT count(*) pending,min(seen) oldest FROM queue").get();
    return {pending,oldestMs:oldest===null?0:Math.max(0,Date.now()-oldest)};
  }
  return {observe,flush,status,close:()=>db.close()};
}

// Run one polling cycle with a JSON array on stdin. No automatic sends on import.
if(import.meta.main){
  let queue;
  try{
    const {JSWB3_ALERT_DB:file,JSWB3_ALERT_URL:endpoint}=process.env;
    if(!file||file===":memory:"||!endpoint)throw Error();
    queue=alertQueue(file);
    let raw="",rows=null;
    for await(const chunk of process.stdin){
      raw+=chunk;
      if(raw.length>16384)throw Error();
    }
    try{rows=JSON.parse(raw);}catch{/* a malformed feed is an outage */}
    const valid=queue.observe(rows,Date.now());
    const pending=await queue.flush(endpoint);
    console.log(JSON.stringify({valid,pending}));
    if(!valid||pending)process.exitCode=1;
  }catch{
    console.error("Staging monitor delivery incomplete");
    process.exitCode=2;
  }finally{queue?.close();}
}

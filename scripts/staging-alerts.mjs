import {createHash} from "node:crypto";
import {report} from "./isolated/watch-report.mjs";
import {confirmDelivery} from "./staging-response.mjs";
// Independent consumer of staging-monitor.sql. No access to Worker credentials.
// One persistent local DB per monitored environment. Only fixed labels leave the process.
import { DatabaseSync } from "node:sqlite";
const checks=["BEP20","TRC20","settlement_mismatch","negative_balance","payout_audit_missing",
  "payout_audit_orphan","payout_role_overlap","deposit_role_overlap","duplicate_payout"];
const states=new Set(["unobserved","heartbeat_stale","unavailable","open","ok"]);
// Reject partial snapshots as a unit. Never pass payload details to delivery.
const watchdogChecks=["poll_stale","delivery_overdue","target_unavailable","source_unavailable"];
const launchChecks=["launch_hold","launch_review","launch_integrity"];
export function observations(rows,profile="ledger"){
  const expected=profile==="watchdog"?watchdogChecks:profile==="launch"?launchChecks:checks;
  const valid=Array.isArray(rows)&&rows.length===expected.length&&
    expected.every(name=>rows.some(row=>row?.name===name&&states.has(row.health)));
  const items=[{name:profile==="watchdog"?"watchdog_feed":profile==="launch"?"launch_feed":"monitor_feed",health:valid?"ok":"unavailable"}];
  if(valid)for(const {name,health} of rows)items.push({name,health});
  return {valid,items};
}

export function alertQueue(file,profile="ledger"){
  if(!["ledger","launch","watch25","watchdog"].includes(profile))throw Error("Unknown alert profile");
  const guarded=profile==="watch25"||profile==="watchdog";
  const db=new DatabaseSync(file);
  const marked=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='watchdog_queue'").get();
  if(profile==="watchdog"&&!marked){
    if(db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()){
      db.close();
      throw Error("Separate watchdog queue required");
    }
    db.exec("CREATE TABLE watchdog_queue(version INTEGER)");
  }else if(marked&&profile!=="watchdog"){
    db.close();
    throw Error("Dedicated watchdog queue");
  }
  db.exec(`CREATE TABLE IF NOT EXISTS last_check(name TEXT PRIMARY KEY,health TEXT,seen INTEGER);
    CREATE TABLE IF NOT EXISTS queue(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,health TEXT,seen INTEGER);
    CREATE INDEX IF NOT EXISTS by_check ON queue(name,id);
    CREATE TABLE IF NOT EXISTS acknowledged(id INTEGER PRIMARY KEY,name TEXT,health TEXT,seen INTEGER,acked INTEGER);
    CREATE TABLE IF NOT EXISTS delivery_lease(id INTEGER PRIMARY KEY CHECK(id=1),owner TEXT NOT NULL,until_ms INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS watch_receiver(id INTEGER PRIMARY KEY CHECK(id=1),digest TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS source(id TEXT PRIMARY KEY);`);
  if(profile!=="watch25"&&db.prepare("SELECT 1 FROM sqlite_schema WHERE name='watch_export'").get()){
    db.close();
    throw Error("Watch queue requires watch25 profile");
  }
  if(profile==="watch25"&&db.prepare("SELECT 1 FROM last_check WHERE name NOT IN ('watch_target','watch_feed') LIMIT 1").get()){
    db.close();
    throw Error("Separate watch queue required");
  }
  db.prepare("INSERT INTO source SELECT ? WHERE NOT EXISTS(SELECT 1 FROM source)").run(crypto.randomUUID());
  const source=db.prepare("SELECT id FROM source").get().id;
  function observeWatch(rows,seen,resident){
    const start=1798427395;
    db.exec("BEGIN IMMEDIATE");
    try{
      db.exec("CREATE TABLE IF NOT EXISTS watch_export(id INTEGER PRIMARY KEY CHECK(id=1),seen INTEGER,history TEXT)");
      const prior=db.prepare("SELECT * FROM watch_export").get();
      if(prior&&seen<=prior.seen)throw Error("Non-increasing watch clock");
      // Local only. Preserve interruptions even when a later successful poll
      // replaces the current cursor. Never infer polling before this migration.
      db.exec("CREATE TABLE IF NOT EXISTS watch_cadence(id INTEGER PRIMARY KEY CHECK(id=1),first_ms INTEGER,last_ms INTEGER,polls INTEGER,longest_ms INTEGER,interruptions INTEGER)");
      db.prepare(`INSERT INTO watch_cadence VALUES(1,?1,?1,1,0,0)
        ON CONFLICT(id) DO UPDATE SET polls=polls+1,
        longest_ms=max(longest_ms,?1-last_ms),
        interruptions=interruptions+(?1-last_ms>=180000),last_ms=?1`).run({"1":seen});
      const saved=JSON.parse(prior?.history??"[]");
      let snapshot,history=saved;
      try{
        snapshot=report(rows,start,Math.floor(seen/1000));
        if(saved.some(([at,state],i)=>rows[i]?.at!==at||rows[i]?.state!==state))snapshot=null;
      }catch{/* invalid export opens a feed incident */}
      const transition=(name,health,time)=>{
        const last=db.prepare("SELECT health FROM last_check WHERE name=?").get(name);
        if((last?.health??"ok")!==health)
          db.prepare("INSERT INTO queue(name,health,seen) VALUES(?,?,?)").run(name,health,time);
        db.prepare("INSERT OR REPLACE INTO last_check VALUES(?,?,?)").run(name,health,time);
      };
      // A stopped resident cannot report its own outage until it restarts.
      // Preserve the original deadline and keep any existing feed incident open.
      if(resident&&prior&&seen-prior.seen>=180000){
        const feed=db.prepare("SELECT health FROM last_check WHERE name='watch_feed'").get();
        if(feed?.health==="ok")transition("watch_feed","heartbeat_stale",prior.seen+180000);
      }
      if(snapshot){
        history=rows.map(({at,state})=>[at,state]);
        // A full outage may begin and end between exports. Replay the gap even
        // when the newest sample is fresh, without duplicating a live stale alert.
        let previous=saved.at(-1)?.[0];
        for(const [at,state] of history.slice(saved.length)){
          const deadline=previous?previous+22500:start+900;
          if(at>deadline){
            const feed=db.prepare("SELECT health FROM last_check WHERE name='watch_feed'").get();
            if(!feed||feed.health==="ok")transition("watch_feed","heartbeat_stale",(deadline+1)*1000);
            if(feed?.health!=="unavailable")transition("watch_feed","ok",at*1000);
          }
          transition("watch_target",state==="ok"?"ok":"unavailable",at*1000);
          previous=at;
        }
      }
      const status=snapshot?.status;
      transition("watch_feed",!snapshot||status==="expired"||status==="capacity"?"unavailable":
        status==="stale"?"heartbeat_stale":"ok",seen);
      db.prepare("INSERT OR REPLACE INTO watch_export VALUES(1,?,?)").run(seen,JSON.stringify(history));
      db.exec("COMMIT");
      return Boolean(snapshot);
    }catch(e){db.exec("ROLLBACK");throw e;}
  }
  function observe(rows,seen,{resident=false}={}){
    if(!Number.isSafeInteger(seen)||seen<1) throw Error("Invalid observation time");
    if(profile==="watch25")return observeWatch(rows,seen,resident);
    const {valid,items}=observations(rows,profile);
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
    if(!guarded)return deliver(endpoint,send);
    const owner=crypto.randomUUID();
    const now=Date.now();
    const lock=db.prepare(`INSERT INTO delivery_lease VALUES(1,?,?)
      ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,until_ms=excluded.until_ms
      WHERE delivery_lease.until_ms<=? RETURNING owner`).get(owner,now+30000,now);
    if(!lock)throw Error("Watch delivery in progress");
    try{return await deliver(endpoint,send);}
    finally{db.prepare("DELETE FROM delivery_lease WHERE owner=?").run(owner);}
  }
  async function deliver(endpoint,send){
    const url=new URL(endpoint);
    if(url.protocol!=="https:"||url.username||url.password)throw Error("Invalid receiver");
    if(guarded&&status().pending){
      if(url.hash)throw Error("Invalid receiver");
      // Bind retries to the same receiver without persisting the webhook URL.
      const digest=createHash("sha256").update(url.href).digest("hex");
      db.prepare("INSERT OR IGNORE INTO watch_receiver VALUES(1,?)").run(digest);
      if(db.prepare("SELECT digest FROM watch_receiver WHERE id=1").get()?.digest!==digest)
        throw Error("Watch receiver changed");
    }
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
          await confirmDelivery(response,key);
          db.exec("BEGIN IMMEDIATE");
          try{
            db.prepare("INSERT INTO acknowledged SELECT id,name,health,seen,? FROM queue WHERE id=?").run(Date.now(),event.id);
            db.prepare("DELETE FROM queue WHERE id=?").run(event.id);
            // The finite watch25 audit requires every acknowledgement from sequence 1.
            if(profile!=="watch25")db.exec("DELETE FROM acknowledged WHERE id IN (SELECT id FROM acknowledged ORDER BY id DESC LIMIT -1 OFFSET 256)");
            db.exec("COMMIT");
          }catch(error){db.exec("ROLLBACK");throw error;}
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
  function receipts(){
    return db.prepare("SELECT * FROM acknowledged ORDER BY id").all()
      .map(row=>({...row,key:"staging-"+source+"-"+row.id}));
  }
  return {observe,flush,status,receipts,close:()=>db.close()};
}

// Run one polling cycle with a JSON array on stdin. No automatic sends on import.
if(import.meta.main){
  let queue;
  try{
    const {JSWB3_ALERT_DB:file,JSWB3_ALERT_URL:endpoint}=process.env;
    if(!file||file===":memory:"||!endpoint)throw Error();
    queue=alertQueue(file,process.env.JSWB3_ALERT_PROFILE);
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

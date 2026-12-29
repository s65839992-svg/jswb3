// Run independently of the desktop probe. Never treat its local inbox as operator delivery.
import {DatabaseSync} from "node:sqlite";
import {confirmDelivery} from "./staging-response.mjs";
import {setTimeout as sleep} from "node:timers/promises";
const states=new Set(["ok","invalid","unavailable","gap"]);
export function relay(sourceFile,queueFile){
  const source=new DatabaseSync(sourceFile,{readOnly:true});
  const db=new DatabaseSync(queueFile);
  db.exec(`CREATE TABLE IF NOT EXISTS cursor(id INTEGER PRIMARY KEY CHECK(id=1),n INTEGER,lastId TEXT,polls INTEGER,at INTEGER,stale INTEGER);
    CREATE TABLE IF NOT EXISTS outgoing(n INTEGER PRIMARY KEY AUTOINCREMENT,token TEXT UNIQUE,state TEXT,at INTEGER,acked INTEGER);`);
  const current=db.prepare("SELECT * FROM cursor WHERE id=1");
  const append=db.prepare("INSERT INTO outgoing(token,state,at) VALUES(?,?,?)");
  function collect(now){
    if(!Number.isSafeInteger(now)||now<1)throw Error("Invalid time");
    db.exec("BEGIN IMMEDIATE");
    source.exec("BEGIN");
    try{
      const prev=current.get();
      const beat=source.prepare("SELECT at,state,polls FROM heartbeat WHERE id=1").get();
      if(!beat||!states.has(beat.state)||!Number.isSafeInteger(beat.at)||beat.at<1||beat.at>now||
        !Number.isSafeInteger(beat.polls)||beat.polls<1||beat.at<(prev?.at??0)||beat.polls<(prev?.polls??0))
        throw Error("Missing or regressed heartbeat");
      let n=prev?.n??0,last=prev?.lastId??null;
      if(n&&source.prepare("SELECT id FROM event WHERE rowid=?").get(n)?.id!==last)throw Error("Monitor history changed");
      const rows=source.prepare("SELECT rowid AS n,id,state,at FROM event WHERE rowid>? ORDER BY rowid LIMIT 101").all(n);
      for(const row of rows.slice(0,100)){
        if(row.n!==n+1||!states.has(row.state)||!/^[a-f0-9-]{36}$/.test(row.id)||!Number.isSafeInteger(row.at)||row.at<1||row.at>beat.at)
          throw Error("Invalid event");
        append.run("staging-probe-"+row.id,row.state,row.at);
        last=row.id;n=row.n;
      }
      const stale=Number(now-beat.at>=180000);
      if(stale!==(prev?.stale??0))append.run("staging-clock-"+crypto.randomUUID(),stale?"stale":"resumed",now);
      db.prepare("INSERT OR REPLACE INTO cursor VALUES(1,?,?,?,?,?)").run(n,last,beat.polls,beat.at,stale);
      source.exec("COMMIT");db.exec("COMMIT");
      return {stale,backlog:rows.length>100};
    }catch(error){source.exec("ROLLBACK");db.exec("ROLLBACK");throw error;}
  }
  async function flush(endpoint,send=fetch){
    const url=new URL(endpoint);
    if(url.protocol!=="https:"||url.username||url.password||url.hash)throw Error("Invalid receiver");
    for(const row of db.prepare("SELECT * FROM outgoing WHERE acked IS NULL ORDER BY n LIMIT 20").all()){
      const response=await send(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
        headers:{"Content-Type":"application/json","Idempotency-Key":row.token},
        body:JSON.stringify({environment:"staging",name:"health_probe",health:row.state,seen:row.at,key:row.token})});
      await confirmDelivery(response,row.token);
      db.prepare("UPDATE outgoing SET acked=? WHERE n=? AND acked IS NULL").run(Date.now(),row.n);
    }
    return db.prepare("SELECT count(*) n FROM outgoing WHERE acked IS NULL").get().n;
  }
  return {collect,flush,close(){source.close();db.close();}};
}

if(import.meta.main){
  process.umask(0o077);
  const {JSWB3_WATCH_DB:source,JSWB3_RELAY_DB:file,JSWB3_ALERT_URL:url}=process.env;
  if(!source||!file||file===":memory:"||source===file||!url)throw Error("Separate persistent files and receiver required");
  const worker=relay(source,file);
  const stop=new AbortController();
  for(const sig of ["SIGTERM","SIGINT"])process.once(sig,()=>stop.abort());
  try{
    while(!stop.signal.aborted){
      try{console.log(JSON.stringify(worker.collect(Date.now())));}catch{console.error("Probe history requires review");}
      try{console.log(JSON.stringify({pending:await worker.flush(url)}));}catch{console.error("Remote receipt pending");}
      await sleep(60000,undefined,{signal:stop.signal}).catch(()=>{});
    }
  }finally{worker.close();}
}

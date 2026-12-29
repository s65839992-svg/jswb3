// Independent desktop probe. Only GET /api/health, never authenticated.
// The local inbox is not a pager. Keep acknowledged and human-read states separate.
import {DatabaseSync} from "node:sqlite";
import {setTimeout as sleep} from "node:timers/promises";
import {boundedJson} from "./staging-response.mjs";
const endpoint="https://jswb3-staging.bitmorgan.workers.dev/api/health";
const categories=new Set(["healthy","http","redirect","schema","body","dns","timeout","tls","connection","network"]);
export async function diagnose(send=fetch){
  const start=performance.now();
  const result=(state,category,status=null)=>({state,category,status,elapsed:Math.round(performance.now()-start)});
  let response;
  try{
    response=await send(endpoint,{redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(8000)});
    if(response.status!==200)return result("unavailable",response.status>=300&&response.status<400?"redirect":"http",response.status);
    const data=await boundedJson(response);
    return data?.status==="ok"&&data.environment==="staging"&&data.schemaVersion==="1"&&data.accountsSchemaVersion==="2"
      ?result("ok","healthy",200):result("invalid","schema",200);
  }catch(error){
    const code=error?.cause?.code??error?.code;
    const category=error?.name==="TimeoutError"||["ETIMEDOUT","UND_ERR_CONNECT_TIMEOUT"].includes(code)?"timeout":
      ["ENOTFOUND","EAI_AGAIN"].includes(code)?"dns":
      /^(CERT_|ERR_TLS_|ERR_SSL_|UNABLE_TO_VERIFY)/.test(code)?"tls":
      ["ECONNREFUSED","ECONNRESET","ENETUNREACH","EHOSTUNREACH"].includes(code)?"connection":
      response?"body":"network";
    return result("unavailable",category,response?.status);
  }
}
export async function probe(send=fetch){return (await diagnose(send)).state;}
export function monitor(dir){
  const db=new DatabaseSync(dir+"/watch.sqlite");
  db.exec(`CREATE TABLE IF NOT EXISTS heartbeat(id INTEGER PRIMARY KEY,at INTEGER,state TEXT,polls INTEGER);
    CREATE TABLE IF NOT EXISTS samples(at INTEGER PRIMARY KEY,category TEXT,status INTEGER,elapsed INTEGER);
    CREATE TABLE IF NOT EXISTS event(id TEXT PRIMARY KEY,at INTEGER,state TEXT,ack INTEGER);`);
  const last=db.prepare("SELECT * FROM heartbeat WHERE id=1");
  function observe(at,state,detail){
    if(!Number.isSafeInteger(at)||at<=0||!["ok","invalid","unavailable"].includes(state))throw Error("Invalid sample");
    db.exec("BEGIN IMMEDIATE");
    try{
      const prior=last.get();
      if(prior&&at<=prior.at)throw Error("Clock regression");
      if(detail){
        const {category,status,elapsed}=detail;
        if(state!==detail.state||!categories.has(category)||!Number.isSafeInteger(elapsed)||elapsed<0||
          !(status===null||Number.isInteger(status)&&status>=0&&status<=599))throw Error("Invalid diagnostic");
        db.prepare("INSERT INTO samples VALUES(?,?,?,?)").run(at,category,status,elapsed);
        db.prepare("DELETE FROM samples WHERE at<?").run(at-14*86400000);
      }
      const push=value=>db.prepare("INSERT INTO event VALUES(?,?,?,NULL)").run(crypto.randomUUID(),at,value);
      if(prior&&at-prior.at>=180000){push("gap");push(state);}
      else if((prior?.state??"ok")!==state)push(state);
      db.prepare("INSERT OR REPLACE INTO heartbeat VALUES(1,?,?,?)").run(at,state,(prior?.polls??0)+1);
      db.exec("COMMIT");
    }catch(e){db.exec("ROLLBACK");throw e;}
  }
  function flush(receive){
    for(const event of db.prepare("SELECT id,at,state FROM event WHERE ack IS NULL ORDER BY rowid LIMIT 100").all()){
      if(receive(event)!==event.id)throw Error("Missing durable receipt");
      db.prepare("UPDATE event SET ack=? WHERE id=?").run(Date.now(),event.id);
    }
  }
  return {observe,flush,close:()=>db.close()};
}
export function inbox(dir){
  const db=new DatabaseSync(dir+"/inbox.sqlite");
  db.exec("CREATE TABLE IF NOT EXISTS alerts(id TEXT PRIMARY KEY,at INTEGER,state TEXT)");
  return {receive({id,at,state}){
    db.prepare("INSERT INTO alerts VALUES(?,?,?) ON CONFLICT(id) DO NOTHING").run(id,at,state);
    return db.prepare("SELECT id FROM alerts WHERE id=? AND at=? AND state=?").get(id,at,state)?.id;
  },close:()=>db.close()};
}
if(import.meta.main){
  process.umask(0o077);
  const dir=process.argv[2];
  const queue=monitor(dir);
  const stop=new AbortController();
  for(const sig of ["SIGINT","SIGTERM"])process.once(sig,()=>stop.abort());
  try{
    while(!stop.signal.aborted){
      try{
        const detail=await diagnose();
        queue.observe(Date.now(),detail.state,detail);
        const target=inbox(dir);
        try{queue.flush(target.receive);}finally{target.close();}
      }catch{console.error("Staging health check or local receipt failed");}
      if(!stop.signal.aborted)await sleep(60000,undefined,{signal:stop.signal}).catch(()=>{});
    }
  }finally{queue.close();}
}

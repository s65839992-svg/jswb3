import {DatabaseSync} from "node:sqlite";
import {homedir} from "node:os";
import {join} from "node:path";
import {checkTicks} from "./isolated/watch-report.mjs";
import {readFileSync} from "node:fs";

// Remote invocations attest only to the internal service path, never public reachability.
export function gapEvidence(gaps,minutes){
  return gaps.map(({from,at})=>{
    if(!Number.isSafeInteger(from)||!Number.isSafeInteger(at)||at-from<180000)
      throw Error("Missing gap boundaries");
    const start=Math.floor(from/60000)*60+60,end=Math.floor(at/60000)*60+60;
    const rows=minutes.filter(r=>{
      const t=Date.parse(r.dimensions?.datetimeMinute)/1000;
      if(!Number.isInteger(t)||t%60)throw Error("Invalid minute");
      return t>=start&&t<end;
    });
    return {from,at,serviceBinding:checkTicks(rows,start,end)};
  });
}

export function status(dir,now=Date.now(),since=null){
  const db=new DatabaseSync(join(dir,"watch.sqlite"),{readOnly:true});
  try{
    db.exec("BEGIN");
    const row=db.prepare("SELECT at,state,polls,(SELECT count(*) FROM event WHERE ack IS NULL) pending FROM heartbeat WHERE id=1").get();
    if(!row)throw Error("Missing sample");
    if(since!==null&&(!Number.isSafeInteger(since)||since<0||since>now))throw Error("Invalid cutoff");
    const fields="SELECT at,state,ack IS NOT NULL AS localReceipt FROM event";
    // Keep the CLI compatible. Replay includes every transition after the alert start,
    // including both gap and recovery when they share the same timestamp.
    const recent=since===null?db.prepare(fields+" ORDER BY rowid DESC LIMIT 8").all():
      db.prepare(fields+" WHERE at>? ORDER BY rowid").all(since);
    const diagnostics=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='samples'").get()
      ?db.prepare("SELECT at,category,status,elapsed FROM samples ORDER BY at DESC LIMIT 3").all():[];
    const gaps=diagnostics.length?recent.filter(e=>e.state==="gap").map(({at})=>({
      from:db.prepare("SELECT max(at) at FROM samples WHERE at<?").get(at).at,at
    })):[];
    const lastIncident=db.prepare("SELECT rowid,at FROM event WHERE state IN ('unavailable','invalid') ORDER BY rowid DESC LIMIT 1").get();
    let incident=null;
    if(lastIncident){
      const start=db.prepare("SELECT min(at) at FROM event WHERE rowid>coalesce((SELECT max(rowid) FROM event WHERE rowid<? AND state='ok'),0) AND state IN ('unavailable','invalid')").get(lastIncident.rowid).at;
      const recovered=db.prepare("SELECT at FROM event WHERE rowid>? AND state='ok' ORDER BY rowid LIMIT 1").get(lastIncident.rowid)?.at??null;
      const until=recovered??now+1;
      const reasons=diagnostics.length?db.prepare(`SELECT category,status,count(*) AS samples,max(elapsed) AS slowestMs
        FROM samples WHERE at>=? AND at<? GROUP BY category,status ORDER BY samples DESC`).all(start,until):[];
      incident={since:start,recovered,reasons};
    }
    return {...row,diagnostics,gaps,incident,stale:row.at>now||now-row.at>=180000,recent};
  }finally{db.close();}
}
if(import.meta.main){
  try{
    const args=process.argv.slice(2);
    if(args.length&&(args[0]!=="--since"||!/^\d+$/.test(args[1])||args.length>3||
      (args.length===3&&args[2]!=="--coverage")))throw Error("Invalid arguments");
    const report=status(join(homedir(),"Library/Caches/dev.jswb3.staging.health-b17"),Date.now(),
      args.length?Number(args[1]):null);
    if(args[2]==="--coverage")report.coverage=gapEvidence(report.gaps,JSON.parse(readFileSync(0,"utf8")));
    console.log(JSON.stringify(report));
    if(report.state!=="ok"||report.stale||report.pending)process.exitCode=1;
  }catch{console.error("Staging health state unavailable");process.exitCode=2;}
}

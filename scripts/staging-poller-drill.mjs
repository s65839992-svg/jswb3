import {createServer} from "node:https";
import {execFileSync,spawn} from "node:child_process";
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {once} from "node:events";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
const dir=mkdtempSync(tmpdir()+"/b17-check-");
const db=new DatabaseSync(":memory:");
db.exec(readFileSync("migrations/0026_monitor_state.sql","utf8"));
const read=db.prepare(readFileSync("scripts/staging-monitor.sql","utf8"));
for(const row of read.all())db.prepare("INSERT INTO monitor_state VALUES(?,unixepoch(),unixepoch(),NULL,0)").run(row.name);
const cert=dir+"/cert.pem",key=dir+"/key.pem",config=dir+"/tls.cnf";
writeFileSync(config,"[req]\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\n[ext]\nsubjectAltName=IP:127.0.0.1\n");
execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-config",config,"-subj","/CN=127.0.0.1","-keyout",key,"-out",cert],{stdio:"ignore"});
const outage=process.argv.includes("--outage");
const extended=outage||process.argv.includes("--extended");
const rounds=outage?7:extended?5:2;
const keys=[];
let count=0,events=[];
const server=createServer({cert:readFileSync(cert),key:readFileSync(key)},async(req,res)=>{
 if(req.url==="/feed"){
   count++;
   if(count===1){res.writeHead(503);res.end();return}
   const rows=read.all();
   if(extended && (count===3||count===4)){
     rows.find(r=>r.name==="TRC20").scheduled=1;
   }
   if(outage && count===5)rows.find(r=>r.name==="BEP20").health="open";
   res.end(JSON.stringify(rows));return;
 }
 let raw="";for await(const chunk of req)raw+=chunk;
 const row=JSON.parse(raw);
 if(outage&&row.name==="BEP20"&&row.health==="open"){
   keys.push(row.key);
   if(count<7){res.writeHead(503);res.end();return;}
 }
 events.push([row.name,row.health]);res.end(JSON.stringify({ack:row.key}));
});
server.listen(0,"127.0.0.1");await once(server,"listening");
const base="https://127.0.0.1:"+server.address().port;
const child=spawn(process.execPath,["scripts/staging-poller.mjs"],{env:{NODE_EXTRA_CA_CERTS:cert,JSWB3_ALERT_DB:dir+"/queue.sqlite",JSWB3_MONITOR_URL:base+"/feed",JSWB3_ALERT_URL:base+"/receive"},stdio:["ignore","pipe","inherit"]});
const timer=setTimeout(()=>child.kill("SIGTERM"),rounds*60000);
child.stdout.on("data",b=>{console.log(b.toString().trim());if(count>=rounds)child.kill("SIGTERM")});
try{
 const [exit]=await once(child,"exit");
 assert.equal(exit,0);assert.equal(count,rounds);
 if(outage){
   assert.equal(keys.length,3);
   assert.equal(new Set(keys).size,1);
 }
 assert.deepEqual(events,[["monitor_feed","unavailable"],["monitor_feed","ok"],
   ...(extended?[["TRC20","heartbeat_stale"],["TRC20","ok"]]:[]),
   ...(outage?[["BEP20","open"],["BEP20","ok"]]:[])]);
 console.log({count,events});
}finally{clearTimeout(timer);server.close();db.close();rmSync(dir,{recursive:true,force:true})}

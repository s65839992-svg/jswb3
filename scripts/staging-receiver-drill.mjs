// Local TLS receiver, isolated from all configured operator channels.
// Required stdin: four synthetic observations from the isolated staging database.
import {execFileSync,spawn} from "node:child_process";
import {once} from "node:events";
import assert from "node:assert/strict";
import {createServer} from "node:https";
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";

const dir=mkdtempSync(tmpdir()+"/jswb3-receiver-");
let server;
try{
  const observations=JSON.parse(readFileSync(0,"utf8"));
  assert.equal(observations.length,4);
  const cert=dir+"/cert.pem",key=dir+"/key.pem",config=dir+"/tls.cnf";
  writeFileSync(config,"[req]\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\n[ext]\nsubjectAltName=IP:127.0.0.1\n");
  execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-config",config,
    "-subj","/CN=127.0.0.1","-keyout",key,"-out",cert],{stdio:"ignore"});
  const receipts=new Map();
  let attempts=0;
  server=createServer({key:readFileSync(key),cert:readFileSync(cert)},async(req,res)=>{
    let raw="";
    for await(const part of req)raw+=part;
    const row=JSON.parse(raw);
    assert.equal(row.environment,"staging");
    assert.equal(row.key,req.headers["idempotency-key"]);
    assert.equal(row.name,"BEP20");
    receipts.set(row.key,row.health);
    if(++attempts===1){res.destroy();return;}
    res.end(JSON.stringify({ack:row.key}));
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  async function poll(rows,expected=0){
    const child=spawn(process.execPath,[fileURLToPath(new URL("staging-alerts.mjs",import.meta.url))],{
      env:{NODE_EXTRA_CA_CERTS:cert,JSWB3_ALERT_DB:dir+"/queue.db",
        JSWB3_ALERT_URL:"https://127.0.0.1:"+server.address().port+"/events"},
      stdio:["pipe","ignore","ignore"]});
    child.stdin.end(JSON.stringify(rows));
    const [code]=await once(child,"exit");
    assert.equal(code,expected);
  }
  await poll(observations[0]);
  await poll(observations[1],2);
  await poll(observations[1]);
  await poll(observations[2]);
  await poll(observations[3]);
  await poll(observations[3]);
  assert.equal(attempts,4);
  assert.deepEqual([...receipts.values()],["open","unavailable","ok"]);
  console.log({attempts,acknowledged:receipts.size,states:[...receipts.values()]});
}finally{
  server?.close();
  rmSync(dir,{recursive:true,force:true});
}

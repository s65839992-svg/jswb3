import {quorum,reconcile} from "../scripts/isolated/reconcile.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {fork,spawn} from "node:child_process";
import {createPublicKey,verify} from "node:crypto";
import {once} from "node:events";
import {mkdtempSync,rmSync,mkdirSync,copyFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve} from "node:path";

test("separate custody ledger and ephemeral receipt process survive retries without wallet access",{timeout:15000},async t=>{
  const dir=mkdtempSync(tmpdir()+"/isolated-custody-");
  const vault=dir+"/custody";
  mkdirSync(vault,{mode:0o700});
  const children=new Set();
  t.after(async()=>{
    await Promise.all([...children].filter(c=>c.exitCode===null&&c.signalCode===null).map(c=>{
      const done=once(c,"exit");c.kill();return done;
    }));
    rmSync(dir,{recursive:true,force:true});
  });
  async function launch(name,publicKey,day=1,rejectPin=false){
    const ledger=name==="custodian";
    const file=resolve("scripts/isolated/"+name+".mjs");
    const args=ledger?[vault+"/fixture.sqlite",String(day)]:[JSON.stringify(publicKey)];
    const flags=["--permission","--disable-sigusr1","--allow-fs-read="+file,
      ...(ledger?["--allow-fs-read="+vault,"--allow-fs-write="+vault]:[])];
    const options={env:{},cwd:dir,stdio:["ignore","ignore",rejectPin?"pipe":"inherit","ipc"]};
    const child=process.platform==="darwin"&&process.env.JSWB3_DENY_NETWORK==="1"?
      spawn("/usr/bin/sandbox-exec",["-p","(version 1)(allow default)(deny network*)",process.execPath,...flags,file,...args],options):
      fork(file,args,{...options,execArgv:flags});
    children.add(child);
    if(rejectPin){
      let message="",ready=false;
      child.stderr.on("data",chunk=>message+=chunk);
      child.on("message",()=>{ready=true;child.kill();});
      const [code]=await once(child,"close");
      assert.equal(ready,false);
      assert.equal(code,1);
      assert.match(message,/Public fixture pin required/);
      return;
    }
    const [info]=await once(child,"message");
    assert.ok(info.ready);
    return {info,stop:async()=>{const done=once(child,"exit");child.kill();await done;},
      ask:async item=>{const response=once(child,"message");child.send(item);return (await response)[0];}};
  }
  let custody=await launch("custodian");
  const originalKey=custody.info.publicKey;
  for(const extra of [{d:"forbidden"},{crv:"other"},{x:originalKey.x+"="}]){
    await launch("attestor",{...originalKey,...extra},1,true);
  }
  const signer=await launch("attestor",custody.info.publicKey);
  assert.equal(new Set([process.pid,custody.info.pid,signer.info.pid]).size,3);
  const request={id:"fixture-1",reviewer:"demo-A",operator:"demo-B",amount:3000000};
  for(const invalid of [{operator:"demo-A"},{amount:3000001},{amount:-1},{network:"mainnet"},{operator:"other"}])
    assert.ok((await custody.ask({...request,...invalid})).error);
  const first=await custody.ask(request);
  assert.deepEqual([first.sequence,first.id,first.amount],[1,request.id,request.amount]);
  assert.equal((await signer.ask({...first,amount:1})).error,"invalid_proof");
  assert.equal((await signer.ask({...first,proof:"x".repeat(88)})).error,"invalid_proof");
  const alias=first.proof.slice(0,-3)+String.fromCharCode(first.proof.charCodeAt(85)+1)+"==";
  assert.deepEqual(Buffer.from(alias,"base64"),Buffer.from(first.proof,"base64"));
  assert.equal((await signer.ask({...first,proof:alias})).error,"invalid_proof");
  await custody.stop();
  custody=await launch("custodian");
  const restored=await custody.ask(request);
  assert.deepEqual([restored.sequence,restored.id,restored.amount],[1,request.id,request.amount]);
  assert.equal((await signer.ask(restored)).error,"invalid_proof");
  const replacement=await launch("attestor",custody.info.publicKey);
  assert.ok((await replacement.ask(restored)).receipt);
  assert.ok((await custody.ask({...request,amount:1})).error);
  assert.equal((await custody.ask({...request,id:"fixture-2"})).sequence,2);
  assert.ok((await custody.ask({...request,id:"fixture-3",amount:1})).error);
  await custody.stop();
  custody=await launch("custodian",undefined,2);
  assert.equal((await custody.ask({...request,id:"fixture-3"})).sequence,3);
  assert.equal((await custody.ask({...request,id:"fixture-4",amount:1000001})).error,"denied");
  assert.equal((await custody.ask({...request,id:"fixture-4",amount:1000000})).sequence,4);
  assert.equal((await custody.ask({...request,id:"fixture-5",amount:1})).error,"denied");
  assert.ok((await signer.ask({...first,transaction:"fixture"})).error);
  const signed=await signer.ask(first);
  const key=createPublicKey({key:signer.info.publicKey,format:"jwk"});
  const valid=receipt=>verify(null,Buffer.from(receipt),key,Buffer.from(signed.signature,"base64"));
  const pinned=createPublicKey({key:originalKey,format:"jwk"});
  assert.deepEqual(reconcile([request],[first],[signed],pinned,key),{count:1,total:3000000});
  const second=await launch("attestor",originalKey);
  const third=await launch("attestor",originalKey);
  const pins=[key,...[second,third].map(s=>createPublicKey({key:s.info.publicKey,format:"jwk"}))];
  assert.equal(new Set([custody,signer,second,third].map(s=>s.info.pid)).size,4);
  const receipts=[signed,await second.ask(first),await third.ask(first)];
  // Only public policies and IPC evidence are needed to audit a cold copy.
  const {receiptLedger}=await import("../scripts/isolated/receipt-ledger.mjs");
  const {receiptSnapshot,verifyReceipts}=await import("../scripts/isolated/receipt-recovery.mjs");
  const policy={revision:1,custody:pinned,pins};
  const journal=[{id:request.id,amount:request.amount,sequence:1,revision:1}];
  const original=dir+"/receipt.sqlite",copy=dir+"/cold.sqlite";
  const writer=receiptLedger(original,policy,"initialize");
  try{
    assert.throws(()=>writer.consume(request,restored,receipts),/reconciliation/);
    writer.consume(request,first,receipts.slice(0,2));
  }finally{writer.close();}
  const baseline=receiptSnapshot(original,[policy],journal);
  copyFileSync(original,copy);
  assert.equal(verifyReceipts(copy,baseline,[policy],journal),1);
  const reopened=receiptLedger(copy,policy);
  try{assert.throws(()=>reopened.consume(request,first,receipts.slice(1)),/Replayed/);}
  finally{reopened.close();}
  const check=quorum(pinned,pins);
  assert.equal(check(request,first,receipts.slice(0,2)).approvals,2);
  assert.equal(check(request,first,receipts).approvals,3);
  assert.throws(()=>check(request,first,[signed]));
  assert.throws(()=>check(request,first,[signed,signed]));
  assert.throws(()=>check(request,restored,receipts));
  assert.throws(()=>quorum(pinned,[pinned,key,pins[1]]));
  assert.throws(()=>quorum(pinned,[key,key,pins[1]]));
  for(const invalid of [Array(1),[0,0],[null],["0"],[0,1]])
    assert.throws(()=>quorum(pinned,pins,invalid),/quorum/);
  const rotated=quorum(pinned,pins,[0]);
  assert.throws(()=>rotated(request,first,receipts.slice(0,2)));
  assert.equal(rotated(request,first,receipts.slice(1)).approvals,2);
  assert.throws(()=>quorum(pinned,pins,[0,1]));
  assert.ok(valid(signed.receipt));
  assert.ok(!valid(signed.receipt+"changed"));
  assert.deepEqual(JSON.parse(signed.receipt),["jswb3-isolated-receipt-v1",1,first.id,first.amount]);
});

test("independent custody comparison rejects equal-total substitutions and missing receipts",async()=>{
  const {generateKeyPairSync,sign}=await import("node:crypto");
  const a=generateKeyPairSync("ed25519"),b=generateKeyPairSync("ed25519");
  const journal=[{id:"fixture-1",amount:20},{id:"fixture-2",amount:10}];
  const proofs=[],receipts=[];
  for(const [i,{id,amount}] of journal.entries()){
    const record=domain=>JSON.stringify([domain,i+1,id,amount]);
    const signed=(value,key)=>sign(null,Buffer.from(value),key.privateKey).toString("base64");
    const receipt=record("jswb3-isolated-receipt-v1");
    proofs.push({sequence:i+1,id,amount,proof:signed(record("jswb3-isolated-hold-v1"),a)});
    receipts.push({receipt,signature:signed(receipt,b)});
  }
  const compare=(j=journal,p=proofs,r=receipts,k=b.publicKey)=>reconcile(j,p,r,a.publicKey,k);
  assert.deepEqual(compare(journal,proofs,receipts.slice().reverse()),{count:2,total:30});
  assert.throws(()=>compare(journal.map((row,i)=>({...row,amount:journal[1-i].amount}))));
  assert.throws(()=>compare(journal,proofs,receipts.slice(1)));
  assert.throws(()=>compare(journal,proofs,[receipts[0],receipts[0]]));
  assert.throws(()=>compare(journal,[proofs[0],proofs[0]]));
  assert.throws(()=>compare(journal,proofs,receipts,a.publicKey));
  assert.throws(()=>compare(journal,proofs,receipts.map(r=>({...r,signature:r.signature+" "}))));
  assert.throws(()=>compare(journal,proofs,receipts.map(r=>({...r,signature:r.signature.slice(0,-2)}))));
  assert.throws(()=>compare(journal,proofs,[receipts[0],{...receipts[1],signature:receipts[0].signature}]));
});

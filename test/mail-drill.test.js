import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {drill} from "../scripts/isolated/mail-drill.mjs";

test("isolated mail drill waits for both provider and mailbox before recovery",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"b51-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const db=join(dir,"queue");
  let clock=Date.now();
  t.mock.method(Date,"now",()=>++clock);
  await assert.rejects(drill(db,2),/sequence/);
  for(const step of [1,2]){
    const mail=await drill(db,step);
    assert.match(mail.subject,step===1?/outage/:/recovery/);
    const proof={subject:mail.subject,key:mail.idempotencyKey,inbox:true,addressMatch:true,delivered:true};
    for(const patch of [{inbox:false},{addressMatch:false},{delivered:false},{key:"other"},{subject:"other"}])
      await assert.rejects(drill(db,step,{...proof,...patch}),/incomplete/);
    assert.deepEqual(await drill(db,step),mail);
    assert.deepEqual(await drill(db,step,proof),{confirmed:step,pending:0});
    await assert.rejects(drill(db,step,proof),/sequence/);
  }
});

test("automatic feed alerts keep a stable key across missing mailbox evidence",async()=>{
  const {exercise}=await import("../scripts/isolated/alert-cycle.mjs");
  const keys=[];
  await exercise(async mail=>{
    keys.push(mail.idempotencyKey);
    return {key:mail.idempotencyKey,subject:mail.subject,delivered:true,addressMatch:true,inbox:keys.length!==1};
  });
  assert.equal(keys.length,3);
  assert.equal(keys[0],keys[1]);
  assert.notEqual(keys[1],keys[2]);
  await assert.rejects(exercise(async()=>null));
});

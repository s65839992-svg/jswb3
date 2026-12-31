import test from "node:test";
import assert from "node:assert/strict";
import bindings from "../production/bindings.json" with {type:"json"};
import plan from "../production/plan.json" with {type:"json"};
import {codeMail} from "../apps/mail/template.js";

test("production inventory contains only approved metadata, no secrets or deploy switch enabled",()=>{
  assert.deepEqual(bindings,{
    worker:plan.worker, workerId:"0c0d5dedc91f4049a163224e73672ce8",
    databaseId:"a167cb4e-0193-49ac-83eb-25206707c137",
    keychainService:"JSwb3 Production · jswb3.dev",
    requiredSecretNames:["ADMIN_TOTP_KEY","AUTH_CODE_KEY","RESEND_API_KEY"],
    sender:{keyName:"JSwb3-Production-Send",permission:"sending_access",domain:"notify.jswb3.dev"},
    variables:{AUTH_EMAIL_FROM:"no-reply@notify.jswb3.dev"},
    deploymentEnabled:false
  });
});

test("production verification templates use the scoped sender and no staging or payment links",()=>{
  for(const english of [true,false])for(const purpose of ["login","bind","link"]){
    const mail=codeMail(bindings.variables.AUTH_EMAIL_FROM,"012345",purpose,english,"Apple ID");
    assert.equal(mail.from,"JSwb3 <no-reply@"+bindings.sender.domain+">");
    assert.doesNotMatch(mail.subject,/012345/);
    for(const body of [mail.text,mail.html]){
      assert.match(body,/012345/);
      assert.doesNotMatch(body,/workers\.dev|staging|预发|href=|\/orders|\/withdraw/i);
    }
  }
});

import {bindingChecklist} from "../scripts/production-binding-check.mjs";
test("metadata cannot authorize a deployment, even with every entry present",()=>{
  const flags={ADMIN_TOTP_KEY:true,AUTH_CODE_KEY:true,RESEND_API_KEY:true};
  const complete=bindingChecklist(flags);
  assert.equal(complete.localMetadataComplete,true);
  assert.equal(complete.deploy,false);
  assert.equal(complete.cloudVerified,false);
  for(const key of Object.keys(flags)){
    const partial=bindingChecklist({...flags,[key]:false});
    assert.deepEqual(partial.notInLoginKeychain,[key]);
    assert.equal(partial.localMetadataComplete,false);
    assert.equal(partial.deploy,false);
    assert.equal(partial.cloudVerified,false);
    assert.deepEqual(partial.manualHandoff,key==="RESEND_API_KEY"
      ? [{name:key,lastReportedStore:"Apple Passwords",verifiedValue:false}] : []);
    assert.throws(()=>bindingChecklist({...flags,[key]:"unexpected"}));
  }
  assert.throws(()=>bindingChecklist({}));
});

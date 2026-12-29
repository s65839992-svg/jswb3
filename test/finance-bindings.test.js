import {test} from "node:test";
import assert from "node:assert/strict";
import {paymentBindings} from "../apps/finance/bindings.js";
import {checkedBindings} from "../scripts/staging-bindings.mjs";

test("payment handlers receive no login, admin, mail or signer secret",()=>{
  const fixture={DB:{}};
  for(const name of ["APPLE_PRIVATE_KEY","ADMIN_TOTP_KEY","AUTH_CODE_KEY","RESEND_API_KEY","WALLET_PRIVATE_KEY","SIGNER"])
    Object.defineProperty(fixture,name,{enumerable:true,get(){throw Error("unexpected access");}});
  const keys=["DB"];
  for(const chain of ["TRC20","BEP20"])for(const field of ["ADDRESS","TOKEN","START_BLOCK","RPC"]){
    const key=chain+"_"+field;
    keys.push(key);
    fixture[key]="fixture";
  }
  const scoped=paymentBindings(fixture);
  assert.deepEqual(Object.keys(scoped).sort(),keys.sort());
  assert.equal(scoped.DB,fixture.DB);
  assert.ok(Object.isFrozen(scoped));
});

test("deployment rejects unreviewed bindings before inheritance",()=>{
  const bindings=[{name:"DB",type:"d1"}];
  for(const name of ["ADMIN_BOOTSTRAP_TOKEN","ADMIN_TOTP_KEY","AUTH_CODE_KEY","RESEND_API_KEY",
    "APPLE_PRIVATE_KEY","GOOGLE_CLIENT_SECRET","TRC20_RPC","BEP20_RPC"])
    bindings.push({name,type:"secret_text"});
  for(const provider of ["GITHUB","TELEGRAM","X"])
    for(const field of ["CLIENT_ID","CLIENT_SECRET","REDIRECT_URI"])
      bindings.push({name:provider+"_"+field,type:"secret_text"});
  for(const name of ["APPLE_CLIENT_ID","APPLE_KEY_ID","APPLE_TEAM_ID","APPLE_REDIRECT_URI",
    "GOOGLE_OAUTH_ENABLED","GOOGLE_CLIENT_ID","GOOGLE_REDIRECT_URI","AUTH_EMAIL_FROM",
    "TRC20_ADDRESS","TRC20_TOKEN","TRC20_START_BLOCK","BEP20_ADDRESS","BEP20_TOKEN","BEP20_START_BLOCK"])
    bindings.push({name,type:"plain_text"});
  for(const provider of ["google","apple"]){
    const callback=bindings.find(b=>b.name===provider.toUpperCase()+"_REDIRECT_URI");
    assert.throws(()=>checkedBindings(bindings),/OAuth callback/);
    callback.text="https://jswb3-staging.bitmorgan.workers.dev/auth/"+provider+"/callback";
    for(const text of [callback.text+"?next=other",callback.text.replace(".dev/",".dev.invalid/")]){
      assert.throws(()=>checkedBindings(bindings.map(b=>b===callback?{...b,text}:b)),/OAuth callback/);
    }
  }
  assert.equal(checkedBindings(bindings).length,32);
  for(const change of [{name:"WALLET_PRIVATE_KEY",type:"secret_text"},{name:"SIGNER",type:"service"},
    {...bindings[1],type:"plain_text"},bindings[2]]){
    const changed=bindings.slice();
    changed[1]=change;
    assert.throws(()=>checkedBindings(changed),/Unexpected staging binding/);
  }
  assert.throws(()=>checkedBindings(bindings.slice(1)));
});

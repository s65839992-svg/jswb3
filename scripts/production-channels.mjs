// Offline only. No environment, network, delivery or scheduler dependencies.
import assert from "node:assert/strict";
import plan from "../production/plan.json" with {type:"json"};
import bindings from "../production/bindings.json" with {type:"json"};
import callbacks from "../production/callbacks.json" with {type:"json"};
import {codeMail} from "../apps/mail/template.js";

export function rehearseChannels(candidate=callbacks){
  assert.ok(plan.origin==="https://jswb3.dev" && plan.initialStage==="S0" &&
    plan.publicAccess===false && !plan.routes.length && !plan.schedules.length &&
    bindings.deploymentEnabled===false);
  const providers=["google","apple","github","telegram"];
  assert.equal(Object.keys(candidate).length,providers.length);
  for(const provider of providers){
    assert.ok(candidate[provider.toUpperCase()+"_REDIRECT_URI"]===plan.origin+"/auth/"+provider+"/callback");
  }
  const sender=bindings.variables.AUTH_EMAIL_FROM;
  assert.ok(sender==="no-reply@notify.jswb3.dev" && bindings.sender.domain==="notify.jswb3.dev" &&
    bindings.sender.permission==="sending_access");
  let messages=0;
  for(const english of [true,false]){
    for(const purpose of ["login","bind","link"]){
      const mail=codeMail(sender,"000000",purpose,english,"GitHub");
      assert.ok(mail.from==="JSwb3 <"+sender+">" && !mail.to && !mail.subject.includes("000000"));
      for(const body of [mail.text,mail.html]){
        assert.ok(body.includes("000000") && body.includes(english?"10 minutes":"10 分钟"));
        assert.ok(!/staging|预发|workers\.dev|https?:\/\//i.test(body));
      }
      messages++;
    }
  }
  return {callbacks:providers.length,messages};
}

// External observer consumes sanitized samples. Missing evidence never resolves an incident.
export function observeS0(previous,sample,now){
  assert.ok(Number.isSafeInteger(now) && now>0);
  const fresh=Number.isSafeInteger(sample?.at) && sample.at<=now && now-sample.at<=180000;
  const flags=["workersDev","previewUrls"];
  const counts=["routes","domains","schedules"];
  const exposed=fresh && (sample.probe==="http" || flags.some(k=>sample[k]===true) || counts.some(k=>sample[k]>0));
  const closed=fresh && sample.probe==="static-only" && sample.worker==="jswb3-production" &&
    sample.version==="b2f7cd20-e851-4114-a6cf-f8dd443ae87d" &&
    flags.every(k=>sample[k]===false) && counts.every(k=>sample[k]===0);
  const state=exposed?"exposure":closed?"closed":"unknown";
  const incident=closed?null:previous?.incident??("jswb3-production-s0-"+now);
  const event=previous?.state===state || (!previous && closed)?null:
    {id:incident??previous.incident,state};
  return {state,incident,event};
}
if(import.meta.main) console.log(rehearseChannels());

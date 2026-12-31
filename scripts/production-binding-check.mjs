// No network, credential retrieval, version upload or deployment.
import bindings from "../production/bindings.json" with {type:"json"};
import plan from "../production/plan.json" with {type:"json"};
import {checkPlan} from "./production-rehearsal.mjs";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";

export function bindingChecklist(status){
  checkPlan(plan);
  assert.equal(bindings.deploymentEnabled,false);
  assert.equal(bindings.worker,plan.worker);
  assert.equal(bindings.variables.AUTH_EMAIL_FROM.split("@").at(-1),bindings.sender.domain);
  const names=bindings.requiredSecretNames;
  assert.deepEqual(names,["ADMIN_TOTP_KEY","AUTH_CODE_KEY","RESEND_API_KEY"]);
  assert.deepEqual(Object.keys(status).sort(),[...names].sort(),"Unexpected metadata");
  if(!names.every(n=>typeof status[n]==="boolean"))throw Error("Only presence flags accepted");
  const notInLoginKeychain=names.filter(n=>!status[n]);
  // A historical screenshot identifies the storage location only. It never
  // supplies a live presence flag or authorizes secret injection.
  const manualHandoff=notInLoginKeychain.includes("RESEND_API_KEY")
    ? [{name:"RESEND_API_KEY",lastReportedStore:"Apple Passwords",verifiedValue:false}]
    : [];
  return {worker:bindings.worker,notInLoginKeychain,manualHandoff,
    localMetadataComplete:!notInLoginKeychain.length,
    cloudVerified:false,deploy:false};
}

if(import.meta.main){
  const file=fileURLToPath(new URL("./check-production-keychain.swift",import.meta.url));
  const r=spawnSync("/usr/bin/swift",[file],{encoding:"utf8"});
  if(![0,1].includes(r.status))throw Error("Keychain metadata unavailable");
  const status={};
  for(const line of r.stdout.split("\n")){
    const match=/^(ADMIN_TOTP_KEY|AUTH_CODE_KEY|RESEND_API_KEY) (present|missing)$/.exec(line);
    if(match)status[match[1]]=match[2]==="present";
  }
  const result=bindingChecklist(status);
  console.log(result);
  if(!result.localMetadataComplete||r.status!==0)process.exitCode=1;
}

import test from "node:test";
import assert from "node:assert/strict";
import plan from "../production/plan.json" with {type:"json"};
import {checkPlan,rehearse} from "../scripts/production-rehearsal.mjs";

test("unbound production rehearsal rejects live targets, public triggers and staging reuse",()=>{
  for(const change of [
    {origin:"https://jsweb3.dev"},{worker:"jswb3-staging"},{database:"jswb3-staging"},
    {accountId:"bound"},{databaseId:"bound"},{workersDev:true},{previewUrls:true},
    {routes:["jswb3.dev/*"]},{schedules:["*/5 * * * *"]},{publicAccess:true},
    {initialStage:"sandbox"},{targetStage:"S2"},{funds:true},{secrets:{}}
  ])assert.throws(()=>checkPlan({...plan,...change}),/offline production plan/);
});

test("production baseline is reproducible in independent empty databases",()=>{
  const result=rehearse();
  assert.equal(result.stage,"S0");
  assert.equal(result.releaseApproved,false);
  assert.deepEqual(rehearse(),result);
});

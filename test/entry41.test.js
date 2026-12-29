import test from "node:test";
import assert from "node:assert/strict";
import {sample} from "../scripts/isolated/entry41.mjs";
import {plan} from "../scripts/isolated/soak-plan41.mjs";
test("split edge error markers survive chunk boundaries without saving body text",async()=>{
  const send=async()=>new Response(new ReadableStream({start(c){
    for(const s of ["<html>PRIVATE nothing"," here yet</html>"])c.enqueue(new TextEncoder().encode(s));
    c.close();
  }}),{status:404,headers:{"cf-ray":"123456789abcdef0-SIN",server:"cloudflare"}});
  const result=await sample(send,1,0);
  assert.equal(result.errors.filter(e=>e.placeholder).length,6);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
});
test("a long workload cannot be silently reduced or cross a warning threshold",()=>{
  const config={seconds:600,periodMs:1000,reserved:3760,used:3201};
  assert.deepEqual(plan(config),{waves:600,orders:1800,rows:144000,availableWaves:0,fits:false,exceedsDailyCap:true});
  assert.equal(plan({...config,seconds:1,reserved:3759}).fits,true);
  assert.equal(plan({...config,seconds:1,reserved:0,used:49760}).fits,false);
  assert.throws(()=>plan({...config,used:null}));
});

import {assessWindow} from "../scripts/isolated/soak-plan41.mjs";
test("late clean checks are required after each entry activation",()=>{
  const workload={seconds:3,periodMs:1000,reserved:0,used:200};
  const state={enabledAt:1000,now:64000,rounds:[61000,62000,63000].map(at=>({at,n:9,bad:0}))};
  assert.equal(assessWindow(workload,state),"eligible-for-budget-recheck");
  assert.equal(assessWindow(workload,{...state,enabledAt:5000}),"warmup");
  assert.equal(assessWindow(workload,{...state,now:80000}),"preflight");
  assert.equal(assessWindow({...workload,reserved:3760},state),"budget");
  state.rounds[1].bad=1;
  assert.equal(assessWindow(workload,state),"preflight");
});

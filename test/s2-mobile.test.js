import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {tour} from "../prototype/s2-journey.mjs";
import {progress} from "../candidate/s2/journey.js";

for(const en of [false,true])test("offline mobile flow "+(en?"en":"zh")+" has reachable branches and no network actions",()=>{
  const html=tour(en);
  assert.doesNotMatch(html,/fetch\(|<form|https?:/);
  const ids=[...html.matchAll(/data-scene="(\d+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,12);
  const seen=new Set(["0"]);
  const edges=ids.map(id=>[...html.split('data-scene="'+id+'"')[1].split("</div>")[0].matchAll(/data-next="(\d+)"/g)].map(m=>m[1]));
  for(const id of seen)for(const next of edges[id]){assert.ok(ids.includes(next));seen.add(next);}
  assert.equal(seen.size,ids.length);
  let click,focus;
  const panels=ids.map(id=>({hidden:id!=="0",querySelector:()=>({focus:()=>focus=id})}));
  runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)[1],{document:{querySelector:s=>
    s==="#tour"?{addEventListener:(type,fn)=>click=fn}:panels[s.match(/\d+/)[0]]}});
  let at="0";
  for(const next of ["1","2","3","4","6","7","10","11","0","1","2","3","4","5","9","0"]){
    assert.ok(edges[at].includes(next));
    click({target:{dataset:{next},closest:()=>panels[at]}});
    assert.equal(focus,next);
    assert.equal(panels.filter(p=>!p.hidden).length,1);
    at=next;
  }
  const expired=progress({id:1,cycle:0,buying:true,state:"paid",submitted:1,review_until:100,proof:"<img src=x>"},en,100,false);
  assert.doesNotMatch(expired,/value="confirm"|<img/);
});

import {money,sharedStyle} from "../candidate/s2/presentation.js";
import {estimate,userPage} from "../candidate/s2/user.js";
import {micros} from "../apps/finance/service.js";
test("micro-unit formatting and estimates preserve precision and reject malformed inputs",()=>{
  assert.equal(money("9007199254740993"),"9007199254.740993");
  assert.equal(money(-1),"-0.000001");
  assert.equal(money("0"),"0.000000");
  for(const value of [Number.MAX_SAFE_INTEGER+1,1.2,NaN,"1e5","00","",null])assert.throws(()=>money(value));
  for(const value of ["2.500000","2.5000001","3e0","-3","01.5","3.",3,null]){
    assert.throws(()=>micros(value,2500000));
    assert.match(estimate(value,2500000,500000000,true),/Check/);
  }
  assert.equal(estimate("500",2500000,500000000,true),"Estimated net 497.500000 USDT");
  assert.match(estimate("500.000001",2500000,1000000000,true),/Check/);
  assert.equal(micros("2.500001",2500000),2500001);
});
test("shared mobile layout has visible keyboard focus, reduced motion and bilingual shortcuts",()=>{
  for(const en of [true,false]){
    const page=userPage({account:{available:0,reserved:0,used:0,fee:2500000},orders:[],withdrawals:[]},en);
    assert.ok(page.includes(sharedStyle));
    assert.match(page,/:focus-visible/);assert.match(page,/prefers-reduced-motion/);
    assert.match(page,/@media\(max-width:560px\)/);
    assert.ok(page.includes(en?"Funds security":"资金安全中心"));
  }
});

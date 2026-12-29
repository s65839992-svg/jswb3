import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {pilotCode} from "../scripts/isolated/pilot-wave.mjs";
import {queryAt} from "../scripts/d1-budget.mjs";

test("one-shot pilot fails before mutation on wrong scope or budget and cannot repeat",async t=>{
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  const account=queryAt(0).variables.a;
  let name="jswb3-staging",used=1,calls=0;
  const mock={async request({method,path,body}){
    if(path==="/graphql")return {data:{viewer:{accounts:[{d1AnalyticsAdaptiveGroups:[{sum:{rowsWritten:used}}]}]}}};
    assert.ok(path.startsWith("/accounts/"+account+"/d1/database/c3a271cc-a35e-4af0-adc8-d595a1e31025"));
    if(method==="GET")return {result:{name}};
    calls++;
    const results=db.prepare(body.sql).all();
    return {result:[{results,meta:{rows_written:1}}]};
  }};
  // Execute the exact self-contained Code Mode program with no remote transport.
  const execute=Function("cloudflare","accountId","return "+pilotCode())(mock,account);
  await assert.rejects(execute(),/Wrong database/);
  name="jswb3-staging-b17-1798366551351";
  for(used of [undefined,NaN,-1,49880,100000])await assert.rejects(execute(),/Budget unavailable/);
  assert.equal(calls,0);
  used=10;
  const result=await execute();
  assert.equal(result.outcomes.filter(x=>x==="limit").length,4);
  assert.equal(result.totals[0].orders,1000000000);
  assert.equal(result.totals[0].withdrawals,1000000000);
  await assert.rejects(execute(),/already exists/);
  assert.equal(db.prepare("SELECT count(*) n FROM b17v37_wave").get().n,1);
});

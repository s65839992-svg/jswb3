import test from "node:test";
import assert from "node:assert/strict";
import worker from "../production/closed.mjs";

test("preparation version rejects every route without reading bindings or scheduling work",async()=>{
  assert.deepEqual(Object.keys(worker),["fetch"]);
  const forbidden=new Proxy({}, {get(){assert.fail("unexpected binding or context access");}});
  for(const path of ["/","/admin/","/api/health","/api/orders","/auth/google/callback","/api/withdrawals"])
    for(const method of ["GET","POST","OPTIONS","HEAD"]){
      const res=await worker.fetch(new Request("https://jswb3.dev"+path,{method}),forbidden,forbidden);
      assert.equal(res.status,503);
      assert.equal(res.headers.get("Cache-Control"),"no-store");
      assert.equal(await res.text(),"");
    }
});

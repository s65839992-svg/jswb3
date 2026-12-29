import test from "node:test";
import assert from "node:assert/strict";
import {paymentDrill} from "../scripts/isolated/payment-mail.mjs";

test("accepting an isolated invitation twice automatically queues one payment notice",async()=>{
  const result=await paymentDrill(async(mail,key)=>{
    assert.equal(key,"jswb3-staging-order-4");
    assert.ok(mail.html.includes("请勿转账")&&mail.text.includes("Do not pay"));
    return Response.json({id:"fixture-payment"});
  },990053);
  assert.equal(result.order,990053);
  assert.equal(result.payments,1);
  assert.ok(result.ackSeconds>=0);
  for(const n of [result.dispatchMs,result.bridgeMs,result.observedAfterMs])assert.ok(Number.isSafeInteger(n)&&n>=0);
});

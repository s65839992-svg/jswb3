import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import chain from "./fixtures/s2/chain.json" with {type:"json"};
import book from "./fixtures/s2/book.json" with {type:"json"};
import {dailyClose} from "../apps/finance/daily-close.js";

function run(edit){
  const input=structuredClone([chain,book]);
  edit(...input);
  return dailyClose(...input);
}
test("balanced accounts never authorize spending, even with two attestations",()=>{
  const result=dailyClose(chain,book);
  assert.equal(result.status,"awaiting_review");
  assert.deepEqual(result.issues,[]);
  assert.equal(result.unbalanced,"0");
  assert.equal(run((c,b)=>{
    const n="9007199254740993";
    c.accounts[2].opening=c.accounts[2].closing=b.accounts[2].closing=b.buckets.reserve=n;
  }).status,"awaiting_review");
});
for(const [index,[code,edit]] of [
  ["custody_review",c=>c.entries[1].signers=["A","A"]],
  ["custody_review",c=>c.entries[2].signers=["A","D"]],
  ["custody_review",(_,b)=>b.custodians[0].active=false],
  ["custody_review",c=>c.entries[2].signers=["A"]],
  ["not_final",c=>c.entries[0].final=false],
  ["missing_posting",(_,b)=>b.entries.pop()],
  ["missing_event",c=>c.entries.pop()],
  ["posting_mismatch",(_,b)=>{b.entries[0].amount="99999999";b.entries[1].amount="59999999";}],
  ["unmatched_business",(_,b)=>b.entries[0].kind="deposit"],
  ["unassigned",(_,b)=>{b.buckets.unassigned="1";b.buckets.fees="4999999";}],
  ["classification_difference",(_,b)=>b.buckets.available="20000001"],
  ["account_difference",c=>{c.accounts[0].closing="40000001";c.accounts[1].closing="9999999";}]
].entries()) test("block "+code+" #"+index,()=>{
  const result=run(edit);
  assert.equal(result.status,"blocked");
  assert.ok(result.issues.includes(code));
});
test("reject incomplete, duplicate, mixed, or imprecise snapshots",()=>{
  for(const edit of [
    c=>c.entries.push(c.entries[0]),(_,b)=>b.day="2027-01-01",
    c=>c.height="101",(_,b)=>b.complete=false,c=>c.network="TRC20",
    c=>c.entries[0].amount=1,c=>c.entries[0].amount="0.000001",
    (_,b)=>b.custodians[1].device="DA",(_,b)=>b.custodians.pop(),
    (c,b)=>c.accounts[0].id=b.accounts[0].id="P"
  ])assert.throws(()=>run(edit));
});
test("offline command returns summary only and fails closed on invalid input",()=>{
  const invoke=(a,b)=>spawnSync(process.execPath,["scripts/s2-close.mjs",... [a,b].map(n=>"test/fixtures/s2/"+n+".json")],{encoding:"utf8"});
  const result=invoke("chain","book");
  assert.equal(result.status,0);
  assert.doesNotMatch(result.stdout,/a_0|O1|signers/);
  assert.equal(invoke("book","chain").status,2);
});
test("match chain, token, raw precision, UTC window and final height",()=>{
  for(const edit of [
    (_,b)=>b.chainId="56",(_,b)=>b.tokenId="another",(_,b)=>b.decimals=6,
    c=>c.entries[1].block="101",c=>c.entries[0].time--,
    c=>c.entries[0].time+=86400
  ])assert.throws(()=>run(edit));
  assert.deepEqual(run(c=>c.entries[0].raw="100000000000000000001").issues,["precision_difference"]);
  assert.equal(run(c=>{c.entries[2].block=c.height;c.entries[2].time=c.entries[0].time+86399;}).status,"awaiting_review");
});

import {independentClose} from "../candidate/s2/independent.js";
test("round 14 third source catches offsetting balance, fee, hold and reference errors",()=>{
  const ledger=structuredClone(book);
  Object.assign(ledger.buckets,{available:"32500000",frozen:"10000000",unsettled:"0",fees:"7500000"});
  const {day,height,chainId,tokenId,network,asset,decimals}=chain;
  const source={day,height,chainId,tokenId,network,asset,decimals,complete:true,
    opening:{available:"0",frozen:"0",unsettled:"0",fees:"0"},
    orders:[{ref:"O1",event:"a_0",paid:"100000000",credit:"95000000",fee:"5000000",state:"settled",carried:false}],
    withdrawals:[{ref:"W1",event:"c_0",gross:"52500000",fee:"2500000",state:"paid",carried:false},
      {ref:"W2",gross:"10000000",fee:"2500000",state:"held",carried:false}]};
  assert.equal(independentClose(chain,ledger,source).status,"awaiting_review");
  for(const edit of [s=>s.orders[0].ref="O2",s=>s.withdrawals[1].state="released",
    s=>s.orders[0].credit="95000001",s=>s.withdrawals[0].fee="2500001",s=>s.orders=[]]){
    const changed=structuredClone(source);edit(changed);
    assert.equal(independentClose(chain,ledger,changed).status,"blocked");
  }
  assert.throws(()=>independentClose(chain,ledger,{...source,height:"99"}),/cutoff/);
  Object.assign(ledger.buckets,{available:"32500001",fees:"7499999"});
  assert.equal(dailyClose(chain,ledger).status,"awaiting_review");
  assert.deepEqual(independentClose(chain,ledger,source).issues,["available_difference","fees_difference"]);
});

test("round 15 exceptional refund must match a unique opening deposit and external transfer",()=>{
  const b=structuredClone(book);
  Object.assign(b.buckets,{available:"45000000",frozen:"0",fees:"5000000",unsettled:"0"});
  Object.assign(b.entries.at(-1),{kind:"refund",reference:"R1"});
  const {day,height,chainId,tokenId,network,asset,decimals}=chain;
  const source={day,height,chainId,tokenId,network,asset,decimals,complete:true,
    opening:{available:"0",frozen:"0",unsettled:"0",fees:"0",exceptionDeposits:[{event:"old_1",amount:"50000000"}]},
    orders:[{ref:"O1",event:"a_0",paid:"100000000",credit:"95000000",fee:"5000000",state:"settled",carried:false}],
    withdrawals:[],refunds:[{ref:"R1",event:"c_0",original:"old_1",originalAmount:"50000000",amount:"50000000",verified:true}]};
  // The prior deposit is part of opening custody, not today's sales.
  const c=structuredClone(chain);
  c.accounts[0].opening="50000000";
  c.accounts[0].closing=b.accounts[0].closing="90000000";
  b.buckets.available="95000000";
  assert.equal(independentClose(c,b,source).status,"awaiting_review");
  source.refunds[0].original="wrong";
  assert.equal(independentClose(c,b,source).status,"blocked");
  source.refunds.push({...source.refunds[0],ref:"R2"});
  assert.throws(()=>independentClose(c,b,source),/refund_reference/);
});

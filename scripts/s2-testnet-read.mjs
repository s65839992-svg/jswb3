// Public BSC testnet only. No accounts, signing, credentials or transaction submission.
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {permittedRead} from "../apps/orders/rpc-policy.js";
const endpoints=["https://data-seed-prebsc-2-s2.bnbchain.org:8545","https://bsc-testnet.drpc.org"];
// Approved only for BSC testnet, batch 5 XUSDT.
const token="0xc41dccd9e632e1cca2b992c9301e5447ad5122e2";

async function both(method,...params){
  const replies=await Promise.allSettled(endpoints.map(async url=>{
    const body={id:1,jsonrpc:"2.0",method,params};
    assert.ok(permittedRead(url,body));
    let response;
    for(let attempt=0;attempt<3;attempt++){
      response=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},
        redirect:"error",signal:AbortSignal.timeout(12000),body:JSON.stringify(body)});
      if(![408,429,500,502,503,504].includes(response.status))break;
      await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)));
    }
    if(!response.ok)throw Error(url+" "+method+" HTTP "+response.status);
    const data=await response.json();
    assert.ok(data.id===1&&data.jsonrpc==="2.0"&&!data.error&&data.result!=null,url+" "+method+" "+data.error?.code);
    return data.result;
  }));
  if(replies.some(r=>r.status==="rejected")){
    console.log(method,replies.map(r=>r.status==="rejected"?r.reason.message:"ok"));
    throw Error("incomplete dual-provider response");
  }
  return replies.map(r=>r.value);
}
const quantity=x=>{assert.match(x,/^0x[0-9a-f]+$/i);assert.ok(Number.isSafeInteger(Number(x)));return Number(x)};
assert.deepEqual((await both("eth_chainId")).map(quantity),[97,97]);
const block=tag=>both("eth_getBlockByNumber",tag,false);
const finalized=(await block("finalized")).map(b=>quantity(b.number));
const height=Math.min(...finalized),hex=n=>"0x"+n.toString(16);
assert.ok(height>1);
let parent;
for(const n of [height-1,height]){
  const headers=await block(hex(n));
  for(const b of headers){
    assert.equal(quantity(b.number),n);
    assert.match(b.hash,/^0x[0-9a-f]{64}$/);
    assert.equal(b.hash,headers[0].hash);
    if(parent)assert.equal(b.parentHash,parent);
    assert.ok(Math.abs(Date.now()/1000-quantity(b.timestamp))<300,"stale header");
  }
  parent=headers[0].hash;
}
console.log({chain:97,finalized,height,hash:parent});
{
  assert.deepEqual((await both("eth_call",{to:token,data:"0x313ce567"},"latest")).map(quantity),[18,18]);
  console.log({precision:18});
}
// A provider can disable eth_getLogs. Verify the complete block, never infer an empty result.
const transfer="0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
async function readBlock(n){
  assert.ok(n<=height);
  const tag=hex(n),headers=await block(tag),receipts=await both("eth_getBlockReceipts",tag);
  const pages=headers.map((h,i)=>{
    assert.equal(quantity(h.number),n);
    assert.match(h.hash,/^0x[0-9a-f]{64}$/);
    if(n===height)assert.equal(h.hash,parent);
    assert.ok(Array.isArray(receipts[i])&&Array.isArray(h.transactions));
    assert.equal(receipts[i].length,h.transactions.length);
    const logs=[];
    for(const [idx,r] of receipts[i].entries()){
      assert.equal(r.blockHash,h.hash);
      assert.equal(r.blockNumber,tag);
      assert.equal(r.transactionHash,h.transactions[idx]);
      assert.equal(quantity(r.transactionIndex),idx);
      for(const l of r.logs){
        assert.equal(l.transactionHash,r.transactionHash);
        assert.equal(l.blockHash,h.hash);
        assert.equal(l.blockNumber,tag);
        assert.ok(!l.removed);
        if(l.address!==token||l.topics[0]!==transfer)continue;
        assert.equal(r.status,"0x1");
        const {transactionHash,logIndex,address,topics,data,blockHash,blockNumber}=l;
        logs.push({transactionHash,logIndex,address,topics,data,blockHash,blockNumber});
      }
    }
    return {number:tag,hash:h.hash,timestamp:h.timestamp,transactions:h.transactions,logs};
  });
  assert.deepEqual(pages[0],pages[1]);
  const {transactions,logs,...header}=pages[0];
  console.log({n,receipts:transactions.length,transfers:logs.length});
  return {header,logs};
}
const tx="0x9eebd6c5749649b94f990aa579fdc700e6398b45df1458f63da1cf8a46825212";
const page=await readBlock(148781086);
const event=page.logs.find(l=>l.transactionHash===tx&&quantity(l.logIndex)===0);
assert.ok(event&&event.topics.length===3);
assert.equal(BigInt(event.data),890000000000000000n);
for(const r of await both("eth_getTransactionReceipt",tx)){
  assert.equal(r?.transactionHash,tx);
  assert.equal(r.status,"0x1");
  assert.equal(r.blockHash,page.header.hash);
  assert.equal(r.blockNumber,page.header.number);
  const e=r.logs.find(l=>l.logIndex===event.logIndex);
  assert.ok(e&&!e.removed);
  for(const k of Object.keys(event))assert.deepEqual(e[k],event[k]);
}
console.log({verifiedReceipts:2,amountMicros:890000});
const snapshot={header:page.header,event};
assert.deepEqual(snapshot,JSON.parse(readFileSync("test/fixtures/s2-xusdt-148781086.json","utf8")));
await readBlock(height);

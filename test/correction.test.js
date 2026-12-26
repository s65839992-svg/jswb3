import assert from "node:assert/strict";
import test from "node:test";
import { verifyIncoming } from "../apps/orders/chain.js";

test("Nile correction requires the exact final transfer and matching precision",async t=>{
  const word=n=>"0x"+BigInt(n).toString(16).padStart(64,"0");
  const address=n=>"0x"+word(n).slice(-40);
  const env={TRC20_RPC:"https://nile.example/jsonrpc",TRC20_ADDRESS:address(2),
    TRC20_TOKEN:address(3),TRC20_START_BLOCK:"10"};
  const event={network:"TRC20",address:address(2),token:address(3),tx:word(4),block_time:200,
    block_height:100,event_index:7,amount:"51822500",final_micros:51822500,decimals:6};
  const log={transactionHash:event.tx,blockHash:word(5),blockNumber:"0x64",logIndex:"0x7",
    topics:["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",word(1),word(2)],
    address:event.token,data:word(event.amount)};
  let solid=99;
  const replies={
    eth_chainId:"0xcd8690dc",
    eth_getTransactionReceipt:{status:"0x1",transactionHash:event.tx,blockNumber:"0x64",blockHash:word(5),
      logs:[{...log,logIndex:"0x6",data:word(1)},log]},
    eth_getBlockByNumber:{hash:word(5),number:"0x64",timestamp:"0xc8"},
    eth_call:word(6)
  };
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    assert.equal(new URL(url).hostname,"nile.example");
    if(new URL(url).pathname==="/walletsolidity/getnowblock")
      return Response.json({block_header:{raw_data:{number:solid}}});
    return Response.json({result:replies[JSON.parse(options.body).method]});
  });
  assert.equal(await verifyIncoming(env,event),false);
  solid=100;
  assert.equal(await verifyIncoming(env,event),true);
  for(const mismatch of [{event_index:6},{decimals:18},{amount:"51822499"},{final_micros:51822501},
    {block_time:201},{block_height:101},{address:address(9)},{token:address(8)}])
    assert.equal(await verifyIncoming(env,{...event,...mismatch}),false);
  replies.eth_getTransactionReceipt.status="0x0";
  assert.equal(await verifyIncoming(env,event),false);
});

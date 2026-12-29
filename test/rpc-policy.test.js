import test from "node:test";
import assert from "node:assert/strict";
import { permittedRead } from "../apps/orders/rpc-policy.js";
import {scan} from "../apps/orders/chain.js";

test("chain transport rejects signing, transfers, batches and arbitrary token calls",async t=>{
  const url="https://fixture.invalid/rpc";
  const token="0x"+"a".repeat(40);
  const request=(method,params=[])=>({method,params,jsonrpc:"2.0",id:1});
  const decimals=request("eth_call",[{to:token,data:"0x313ce567"},"latest"]);
  assert.ok(permittedRead(url,decimals));
  assert.ok(permittedRead(new URL("/walletsolidity/getnowblock",url),{}));
  for(const method of ["eth_sign","eth_signTypedData_v4","personal_sign","eth_sendTransaction",
    "eth_sendRawTransaction","wallet_sendCalls","unknown"]){
    assert.equal(permittedRead(url,request(method)),false);
  }
  for(const body of [[decimals],{},request("eth_call",[{to:token,data:"0xa9059cbb"},"latest"]),
    request("eth_call",[{...decimals.params[0],value:"0x1"},"latest"]),
    {...decimals,extra:"unsupported"}])assert.equal(permittedRead(url,body),false);
  assert.equal(permittedRead(new URL("/wallet/broadcasttransaction",url),{}),false);
  const network=t.mock.method(globalThis,"fetch",()=>{throw Error("unexpected transport")});
  await assert.rejects(scan({}, {network:"BEP20",rpc:"http://fixture.invalid"}),/RPC method denied/);
  assert.equal(network.mock.callCount(),0);
});

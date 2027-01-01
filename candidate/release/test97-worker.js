// Single disposable testnet database. No public action, login, mail, signing or payout.
import {scan} from "../../apps/orders/chain.js";
import {permittedRead} from "../../apps/orders/rpc-policy.js";
const token="0xc41dccd9e632e1cca2b992c9301e5447ad5122e2";
const address="0xc9ef170c1a5ed1012ca1ffec7bf61ef9c92bcae0";
const rpc="https://bsc-testnet.publicnode.com";
async function secondary(method,...params){
  const url="https://bsc-testnet.drpc.org",body={id:1,jsonrpc:"2.0",method,params};
  if(!permittedRead(url,body))throw Error("method");
  const r=await fetch(url,{method:"POST",redirect:"error",headers:{"content-type":"application/json"},
    signal:AbortSignal.timeout(8000),body:JSON.stringify(body)});
  if(!r.ok)throw Error("secondary");
  const data=await r.json();
  if(data.id!==1||data.error||!data.result)throw Error("secondary");
  return data.result;
}
async function verifyPage({logs,finalHeight,block}){
  if(!logs.length)return;
  if(await secondary("eth_chainId")!=="0x61")throw Error("chain");
  const final=await secondary("eth_getBlockByNumber","finalized",false);
  for(const l of logs){
    if(Number(l.blockNumber)>finalHeight)continue;
    const header=await secondary("eth_getBlockByNumber",l.blockNumber,false);
    const r=await secondary("eth_getTransactionReceipt",l.transactionHash);
    const e=r.logs.find(x=>x.logIndex===l.logIndex);
    if(!(Number(final.number)>=Number(l.blockNumber))||header.hash!==l.blockHash||
       header.timestamp!==(await block(l.blockNumber)).timestamp||r.status!=="0x1"||
       r.blockHash!==header.hash||r.transactionHash!==l.transactionHash||!e||e.removed||
       e.address!==token||e.data!==l.data||e.transactionHash!==l.transactionHash||
       JSON.stringify(e.topics)!==JSON.stringify(l.topics))throw Error("disagreement");
  }
}
export async function tick(db){
  const row=await db.prepare(`SELECT start_height FROM test97_window WHERE id=1 AND unixepoch()<until_ts
    AND EXISTS(SELECT 1 FROM app_metadata WHERE key='environment' AND value='s2-isolated')
    AND EXISTS(SELECT 1 FROM launch_current WHERE stage='S2' AND trc=0)
    AND NOT EXISTS(SELECT 1 FROM launch_stops WHERE operation IN ('credit','BEP20'))
    AND NOT EXISTS(SELECT 1 FROM orders WHERE state IN ('paid','closed','cancelled'))`).first();
  if(!row)return;
  try{
    await scan(db,{network:"BEP20",token,address,start:row.start_height,rpc},
      {verifyPage,beforeApply:async events=>{
        if(events.some(e=>e.final&&e.micros!==237641))throw Error("unexpected_amount");
      }});
    await db.prepare("UPDATE test97_window SET last_ok=unixepoch(),failure=NULL WHERE id=1").run();
  }catch(error){
    const reason=/^(eth_\w+ (HTTP \d+|RPC -?\d+|transport|timeout)|secondary|disagreement|unexpected_amount)$/.test(error.message)?error.message:"scan_failed";
    await db.prepare("UPDATE test97_window SET failure=? WHERE id=1").bind(reason).run();
    throw Error(reason);
  }
}
export default {
  fetch(){return new Response(null,{status:404});},
  async scheduled(_,env){await tick(env.DB);}
};

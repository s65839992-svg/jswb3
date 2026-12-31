import {permittedRead} from "../apps/orders/rpc-policy.js";
const hex=n=>"0x"+n.toString(16);
const word=n=>"0x"+BigInt(n).toString(16).padStart(64,"0");
const token="0x"+"a".repeat(40),address="0x"+"b".repeat(40),customer="0x"+"c".repeat(40);
const payout="0x"+"e".repeat(40);
const topic="0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

export function mockChain({chain=97,precision=18,tip=101,forkAt=Infinity,missingBlocks=new Set(),secondsPerBlock=0,timestamp=Math.floor(Date.now()/1000)+10}={}){
  const receipts=new Map(),transactions=new Map(),incoming=[];
  const block={number:"0x65",hash:word(101),timestamp:hex(timestamp)};
  const hashAt=n=>word(n>=forkAt?n+100000:n);
  const header=n=>missingBlocks.has(n)?null:({...block,timestamp:hex(timestamp+Math.max(0,n-101)*secondsPerBlock),number:hex(n),hash:hashAt(n),parentHash:hashAt(Math.max(0,n-1))});
  const rpc={eth_chainId:hex(chain),eth_call:hex(precision),eth_blockNumber:block.number,
    eth_getBlockByNumber:block,eth_getLogs:incoming};
  const faults=new Map();
  function failOnce(method,fault){
    if(!["disconnect","timeout","busy","missing","malformed"].includes(fault))throw Error("unknown fault");
    faults.set(method,fault);
  }
  const read=async(target,options)=>{
    if(target!=="https://rpc.invalid"||options.method!=="POST"||!permittedRead(target,JSON.parse(options.body)))throw Error("isolation");
    const {method,params}=JSON.parse(options.body);
    const fault=faults.get(method);
    faults.delete(method);
    if(fault==="disconnect")throw new TypeError("disconnected");
    if(fault==="timeout")throw new DOMException("timeout","TimeoutError");
    if(fault==="busy")return new Response(null,{status:429});
    if(fault==="malformed")return new Response("{");
    if(fault==="missing")return Response.json({jsonrpc:"2.0",id:1,result:null});
    if(method==="eth_getBlockByNumber")return Response.json({result:header(params[0]==="finalized"?tip:Number(params[0]))});
    if(tip!==101&&method==="eth_blockNumber")return Response.json({result:hex(tip)});
    if(tip!==101&&method==="eth_getLogs")return Response.json({result:incoming.filter(l=>
      Number(l.blockNumber)>=Number(params[0].fromBlock)&&Number(l.blockNumber)<=Number(params[0].toBlock))});
    const result=method==="eth_getTransactionReceipt"?receipts.get(params[0]):method==="eth_getTransactionByHash"?transactions.get(params[0]):rpc[method];
    if(result===undefined)throw Error("missing fixture");
    return Response.json({jsonrpc:"2.0",id:1,result});
  };
  const emit=(index,micros,out=false,scenario="normal",height=101)=>{
    const hash=word(index),from=out?payout:customer,to=out?(scenario==="external"?"0x"+"d".repeat(40):customer):address;
    const source=tip===101?block:header(height);
    const log={address:token,transactionHash:hash,blockHash:source.hash,blockNumber:source.number,
      logIndex:"0x1",data:word(BigInt(micros)*10n**12n),topics:[topic,word(from),word(to)]};
    if(out&&scenario==="failed"){
      receipts.set(hash,{...log,status:"0x0",logs:[]});
      transactions.set(hash,{hash,blockHash:block.hash,blockNumber:block.number,from,to:token,value:"0x0",
        input:"0xa9059cbb"+word(BigInt(to)).slice(2)+log.data.slice(2)});
      return hash;
    }
    if(!out)incoming.push(log);
    receipts.set(hash,{...log,from,to:token,status:"0x1",logs:[log]});
    return hash;
  };
  return {read,emit,failOnce};
}
export const profile=Object.freeze({mode:"isolated",network:"BEP20",rpc:"https://rpc.invalid",chain:97,precision:18,token,address,start:90});
export async function preflight(config,manifest,adapter){
  if(JSON.stringify(Object.keys(config).sort())!==JSON.stringify(Object.keys(profile).sort())||
     Object.entries(profile).some(([key,value])=>config[key]!==value)||manifest.isolatedOnly!==true||
     manifest.releaseApproved!==false||manifest.upgradeDrill!==true||manifest.overlayRollback!==true||
     !Array.isArray(manifest.publicRoutes)||manifest.publicRoutes.length||!Array.isArray(manifest.schedules)||manifest.schedules.length)
    throw Error("isolation");
  const read=async(method,params=[])=>{
    const reply=await adapter.read(config.rpc,{method:"POST",body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});
    const body=await reply.json();
    if(!reply.ok||body.id!==1||body.jsonrpc!=="2.0"||body.error||!/^0x[0-9a-f]+$/.test(body.result))throw Error("invalid fixture");
    return Number(body.result);
  };
  if(await read("eth_chainId")!==config.chain||await read("eth_call",[{to:config.token,data:"0x313ce567"},"latest"])!==config.precision||
    await read("eth_blockNumber")<config.start)throw Error("chain mismatch");
  return {offline:true,chain:97,precision:18,releaseApproved:false};
}

// The secondary is another in-memory fixture. Never use real endpoints.
export function pairedNodes(primary,secondary){
  let active=primary,strict=false,cutoff=null;
  const read=async(url,options)=>{
    if(strict){
      const responses=await Promise.all([primary.read(url,options),secondary.read(url,options)]);
      const [a,b]=await Promise.all(responses.map(r=>r.json()));
      if(responses.some(r=>!r.ok)||a.result==null||JSON.stringify(a.result)!==JSON.stringify(b.result))
        throw Error("inflight_conflict");
      if(cutoff!==null&&JSON.parse(options.body).method==="eth_getTransactionReceipt"&&
        (!Number.isSafeInteger(Number(a.result.blockNumber))||Number(a.result.blockNumber)>=cutoff))throw Error("affected_receipt");
      return Response.json(a);
    }
    try{return await active.read(url,options);}
    catch(error){
      if(active===secondary||!(error instanceof TypeError||error.name==="TimeoutError"))throw error;
      active=secondary;
      return active.read(url,options);
    }
  };
  const peer=async(method,params)=>{
    const response=await (active===primary?secondary:primary).read(profile.rpc,
      {method:"POST",body:JSON.stringify({method,params,jsonrpc:"2.0",id:1})});
    if(!response.ok)throw Error("peer_unavailable");
    return (await response.json()).result;
  };
  async function dual(task,limit=null){
    if(strict)throw Error("dual_busy");
    strict=true;cutoff=limit;
    try{return await task();}finally{strict=false;cutoff=null;}
  }
  return {read,peer,dual,switched:()=>active===secondary};
}

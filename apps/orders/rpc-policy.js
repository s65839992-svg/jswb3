// Only methods needed by the two testnet verifiers. No wallet RPC or arbitrary calldata.
const reads=new Set(["eth_chainId","eth_blockNumber","eth_getBlockByNumber",
  "eth_getBlockReceipts","eth_getTransactionReceipt","eth_getTransactionByHash","eth_getLogs"]);

export function permittedRead(url,body){
  if(!body || typeof body!=="object" || Array.isArray(body))return false;
  if(url instanceof URL && url.protocol==="https:" && url.pathname==="/walletsolidity/getnowblock")
    return Object.keys(body).length===0;
  if(typeof url!=="string" || !url.startsWith("https://") || body.jsonrpc!=="2.0" ||
     !Array.isArray(body.params) || Object.keys(body).some(k=>!["method","params","jsonrpc","id"].includes(k)))return false;
  if(reads.has(body.method))return true;
  if(body.method!=="eth_call")return false;
  const [call,tag]=body.params;
  return body.params.length===2 && tag==="latest" && !!call && Object.keys(call).length===2 &&
    /^0x[0-9a-f]{40}$/i.test(call.to) && call.data==="0x313ce567";
}

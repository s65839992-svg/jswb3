import { permittedRead } from "./rpc-policy.js";
import { stagingBuild } from "./staging.js";
const networks = { BEP20: 97, TRC20: 3448148188 };
const transfer = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const addressPattern = /^0x[0-9a-f]{40}$/;
const hashPattern = /^0x[0-9a-f]{64}$/;
const hex = value => "0x" + value.toString(16);

export function configurations(env) {
  const configs = [];
  for (const network of Object.keys(networks)) {
    const rpc = env[network + "_RPC"]?.trim();
    const token = env[network + "_TOKEN"]?.toLowerCase();
    const address = env[network + "_ADDRESS"]?.toLowerCase();
    const start = Number(env[network + "_START_BLOCK"]);
    if (!rpc?.startsWith("https://") || !addressPattern.test(token) || !addressPattern.test(address) ||
        [token,address].includes(hex(0).padEnd(42,"0")) || !Number.isSafeInteger(start) || start < 1) continue;
    configs.push({ manual:stagingBuild && network==="BEP20", network, token, address, rpc, start });
  }
  return configs;
}

export async function displayAddress(network, address) {
  if (network !== "TRC20") return address;
  const data = Uint8Array.from(("41" + address.slice(2)).match(/../g), pair => parseInt(pair,16));
  const sha = bytes => crypto.subtle.digest("SHA-256", bytes);
  const checksum = new Uint8Array(await sha(await sha(data))).slice(0,4);
  let number = 0n;
  for (const byte of [...data,...checksum]) number = number * 256n + BigInt(byte);
  let result = "";
  while (number) {
    result = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"[Number(number % 58n)] + result;
    number /= 58n;
  }
  return result;
}

// Only controlled labels and numeric codes may enter Worker logs. Provider URLs can contain credentials.
class ScanFailure extends Error {}

// Do not log provider URLs, arbitrary exception messages, addresses or transaction data.
export function payoutFailure(error) {
  return error instanceof ScanFailure ? error.message : "unexpected response";
}

async function post(url, data) {
  if (!permittedRead(url,data)) throw new ScanFailure("RPC method denied");
  const method = data.method ?? "getnowblock";
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(data),
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    let reason = "transport";
    if (error.name === "TimeoutError") reason = "timeout";
    else if (/invalid url|parse url/i.test(error.message)) reason = "invalid endpoint";
    else if (/dns|resolve hostname/i.test(error.message)) reason = "DNS failure";
    else if (/ssl|tls|certificate/i.test(error.message)) reason = "TLS failure";
    else if (/redirect/i.test(error.message)) reason = "redirect rejected";
    else if (error.name === "TypeError") reason = "transport type error";
    throw new ScanFailure(method + " " + reason);
  }
  if (!response.ok) throw new ScanFailure(method + " HTTP " + response.status);
  const reply = await response.json().catch(() => null);
  if (!reply) throw new ScanFailure(method + " invalid JSON");
  if (reply.error || (data.method && reply.result == null)) {
    const code = Number.isInteger(reply.error?.code) ? reply.error.code : "missing result";
    throw new ScanFailure(method + " RPC " + code);
  }
  return reply;
}

function quantity(value) {
  if (!/^0x[0-9a-f]+$/i.test(value) || !Number.isSafeInteger(Number(value))) throw new ScanFailure("Invalid RPC quantity");
  return Number(value);
}

async function record(db, config, event) {
  const {network, token, address} = config;
  // Match and credit atomically, including a possible cancellation since the RPC call.
  await db.prepare(`
    INSERT INTO chain_events(network,tx,event_index,block_height,block_time,token,address,amount,order_id,decimals,final_micros,status)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8,o.id,?11,CASE WHEN ?9 AND ?10>0 THEN ?10 END,
      CASE WHEN o.id IS NULL THEN 'unassigned'
        WHEN o.state='paid' THEN 'duplicate'
        WHEN o.state IN ('closed','cancelled') OR ?5>o.deadline THEN 'late'
        WHEN ?5<o.starts_at THEN 'early'
        ${config.manual && network==="BEP20" ? `WHEN o.state='pay' AND EXISTS(
          SELECT 1 FROM staging_corrections s WHERE s.order_id=o.id AND s.version=o.price_version
            AND s.micros=?10 AND s.armed<=?5) THEN CASE WHEN EXISTS(
              SELECT 1 FROM chain_events x WHERE x.order_id=o.id AND x.status='manual')
              THEN 'duplicate' ELSE 'manual' END` : ""}
        WHEN ?9 THEN 'credited' ELSE 'pending' END
    FROM (SELECT 1) LEFT JOIN orders o ON o.network=?1 AND o.token=?6 AND o.address=?7
      AND o.payable_amount=?10
      AND NOT EXISTS(SELECT 1 FROM deposit_actions d WHERE d.network=?1 AND d.refund_tx=?2)
      AND NOT EXISTS (SELECT 1 FROM payout_links l WHERE l.network=?1 AND l.tx=?2)
    WHERE true
    ON CONFLICT(network,tx,event_index) DO UPDATE SET
      decimals=?11,final_micros=excluded.final_micros,
      status=CASE WHEN chain_events.status<>'pending' THEN chain_events.status WHEN EXISTS(SELECT 1 FROM orders WHERE id=chain_events.order_id AND state='pending')
        THEN 'credited' ELSE 'duplicate' END
    WHERE (chain_events.status='pending' OR (chain_events.status IN ('late','early','unassigned','manual') AND chain_events.final_micros IS NULL)) AND ?9 AND chain_events.amount=?8
      AND chain_events.block_height=?4 AND chain_events.block_time=?5
      AND chain_events.address=?7 AND chain_events.token=?6
  `).bind(network,event.tx,event.index,event.height,event.time,token,address,event.raw,
    event.final ? 1 : 0,event.micros,event.decimals).run();
}

export async function scan(db, config, {observe,beforeApply,watchHeight,verifyPage}={}) {
  const {network, token, address, start, rpc} = config;
  async function call(method, ...params) {
    const reply = await post(rpc,{jsonrpc:"2.0", id:1, method, params});
    return reply.result;
  }
  const block = tag => call("eth_getBlockByNumber",tag,false);
  if (quantity(await call("eth_chainId")) !== networks[network]) throw new ScanFailure("Unexpected chain");
  const decimals = quantity(await call("eth_call",{to:token,data:"0x313ce567"},"latest"));
  if (decimals < 6 || decimals > 36) throw new ScanFailure("Unsupported token precision");
  const scale = 10n ** BigInt(decimals-6);
  const cursor = await db.prepare("SELECT height FROM scan_progress WHERE network=? AND token=? AND address=?")
    .bind(network,token,address).first();
  const latest = quantity(await call("eth_blockNumber"));
  let solid;
  if (network === "TRC20") {
    const response = await post(new URL("/walletsolidity/getnowblock",rpc),{});
    solid = response.block_header?.raw_data?.number;
  } else {
    solid = quantity((await block("finalized")).number);
  }
  if (!Number.isSafeInteger(solid) || solid < start || solid > latest) throw new ScanFailure("Invalid finality");
  const prior=Math.max(cursor?.height??start,observe?(watchHeight??start):start);
  const from = Math.max(start,prior-32);
  const to = Math.min(latest,from+1999);
  const finalHeight = Math.min(to,solid);
  if ((observe||beforeApply)&&finalHeight<prior)throw new ScanFailure("Finality behind checkpoint");
  if (finalHeight < from) throw new ScanFailure("Provider behind cursor");
  const target = "0x" + address.slice(2).padStart(64,"0");
  const logs = await call("eth_getLogs", {address:token,topics:[transfer,null,target],fromBlock:hex(from),toBlock:hex(to)});
  if (!Array.isArray(logs)) throw new ScanFailure("Invalid log page");
  const verified=[];
  let held=false;
  async function applyEvent(event){
    try { await record(db,config,event); }
    catch(error){
      if(!event.final || !/\blaunch_paused\b/.test(String(error?.message))) throw error;
      // Keep payment evidence pending. Replay this range before expiring any order.
      await record(db,config,{...event,final:false});
      held=true;
    }
  }

  for (const log of logs) {
    const height = quantity(log.blockNumber);
    const tx = log.transactionHash?.toLowerCase();
    if (height < from || height > to || !hashPattern.test(tx) || log.removed ||
        log.address?.toLowerCase() !== token || log.topics?.length !== 3 ||
        log.topics[0]?.toLowerCase() !== transfer || log.topics[2]?.toLowerCase() !== target ||
        !hashPattern.test(log.data?.toLowerCase())) throw new ScanFailure("Inconsistent log");
    const header = await block(hex(height));
    const receipt = await call("eth_getTransactionReceipt",tx);
    const index = quantity(log.logIndex);
    if (!hashPattern.test(header.hash) || header.hash !== log.blockHash || receipt.blockHash !== header.hash ||
        quantity(header.number)!==height || receipt.transactionHash?.toLowerCase()!==tx ||
        (network==="BEP20" && receipt.blockNumber!==log.blockNumber) ||
        quantity(receipt.status)!==1 || !receipt.logs?.some(entry =>
          (network!=="BEP20" || (!entry.removed && entry.blockHash===header.hash &&
            entry.blockNumber===log.blockNumber && entry.transactionHash?.toLowerCase()===tx)) &&
          quantity(entry.logIndex)===index && entry.address===log.address && entry.data===log.data &&
          JSON.stringify(entry.topics)===JSON.stringify(log.topics))) throw new ScanFailure("Unverified transfer");
    const raw = BigInt(log.data);
    const exact = raw % scale === 0n && raw/scale <= BigInt(Number.MAX_SAFE_INTEGER);
    const event={height,tx,index,decimals,raw:raw.toString(),micros:exact?Number(raw/scale):null,
      time:quantity(header.timestamp),final:height<=solid};
    if(observe||beforeApply)verified.push(event);
    else await applyEvent(event);
  }
  const page={from,finalHeight,more:finalHeight<solid};
  if(verifyPage)await verifyPage({prior,finalHeight,block,logs,filter:{address:token,topics:[transfer,null,target],fromBlock:hex(from),toBlock:hex(to)}});
  if(observe){
    for(const event of verified)await observe(event);
    return page;
  }
  if(beforeApply)await beforeApply(verified,page);
  for(const event of verified)await applyEvent(event);
  if(held) throw new ScanFailure("Automatic credit paused");
  const covered = await block(hex(finalHeight));
  if (quantity(covered.number)!==finalHeight) throw new ScanFailure("Invalid coverage");
  const time = quantity(covered.timestamp);
  await db.batch([
    db.prepare(`INSERT INTO scan_progress VALUES (?,?,?,?,?)
      ON CONFLICT(network,token,address) DO UPDATE SET height=excluded.height,covered_at=excluded.covered_at
      WHERE excluded.height>=height AND excluded.covered_at>=covered_at`).bind(network,token,address,finalHeight,time),
    db.prepare(`UPDATE orders SET state='closed' WHERE network=? AND token=? AND address=?
      AND state='pay' AND deadline < ? AND deadline < unixepoch()
      AND NOT EXISTS(SELECT 1 FROM chain_events e WHERE e.order_id=orders.id AND e.status='manual')
      AND NOT EXISTS (SELECT 1 FROM listing_matches WHERE id=orders.match_id
        AND (payment_evidence_at IS NOT NULL OR paid_at IS NOT NULL))`).bind(network,token,address,time),
  ]);
  if(beforeApply)return page;
}

export async function expireUnreserved(db) {
  return db.prepare(`UPDATE orders SET state='closed'
    WHERE state='ready' AND network IS NULL AND paid_at IS NULL AND deadline<=unixepoch()
      AND NOT EXISTS (SELECT 1 FROM listing_matches WHERE id=orders.match_id
        AND (payment_evidence_at IS NOT NULL OR paid_at IS NOT NULL))`).run();
}

export async function scanAll(env) {
  for (const config of configurations(env)) {
    try {
      await scan(env.DB, config);
    } catch (error) {
      const reason = error instanceof ScanFailure ? error.message : "storage or unexpected response";
      console.error("Staging scan paused", config.network, reason);
    }
  }
}

// Read-only verification. Never infer a failed payment from missing RPC data.
export async function payoutReceipt(config, row, wallets, retryOnce=false, probeArchive=false) {
  const {network,token,rpc}=config;
  // One shared retry budget per approval, only for read-only RPC requests.
  const read=async(url,data)=>{
    try { return await post(url,data); }
    catch(error){
      if(!retryOnce || !(error instanceof ScanFailure) ||
        !/ (transport|transport type error|timeout|DNS failure|HTTP (408|429|5[0-9]{2})|RPC (-32005|missing result))$/.test(error.message)) throw error;
      retryOnce=false;
      await new Promise(resolve=>setTimeout(resolve,750));
      return post(url,data);
    }
  };
  const call=async(method,...params)=>(await read(rpc,{method,params,id:1,jsonrpc:"2.0"})).result;
  if (network!==row.network || token!==row.token ||
      quantity(await call("eth_chainId"))!==networks[network]) return "configuration";
  let receipt,fromBlock=false;
  const known=network==="BEP20" && Number.isSafeInteger(row.confirmed_block) && row.confirmed_block>0;
  const archive=async()=>{
    // Public testnet only. Never forward secrets, addresses, hashes or admin inputs.
    const lookup=async(method,params)=>(await post("https://bsc-testnet.drpc.org",
      {method,params,id:1,jsonrpc:"2.0"})).result;
    if(quantity(await lookup("eth_chainId",[]))!==97) throw new ScanFailure("Wrong archive network");
    const receipts=await lookup("eth_getBlockReceipts",[hex(row.confirmed_block)]);
    console.log("payout check BEP20 archive read");
    return receipts;
  };
  let all;
  if(probeArchive && known){
    all=await archive();
  } else {
    try {
      receipt=await call("eth_getTransactionReceipt",row.tx);
    } catch(error) {
      if(!known || error.message!=="eth_getTransactionReceipt RPC missing result") throw error;
      try {
        all=await call("eth_getBlockReceipts",hex(row.confirmed_block));
      } catch(blockError) {
        if(blockError.message!=="eth_getBlockReceipts RPC missing result") throw blockError;
        all=await archive();
      }
    }
  }
  if(all!==undefined){
    if(!Array.isArray(all)) throw new ScanFailure("Invalid block receipts");
    const hits=all.filter(r=>r?.transactionHash?.toLowerCase()===row.tx);
    if(hits.length!==1 || quantity(hits[0].blockNumber)!==row.confirmed_block) return "mismatch";
    receipt=hits[0];
    fromBlock=true;
  }
  const height=quantity(receipt.blockNumber);
  const block=await call("eth_getBlockByNumber",hex(height),false);
  if(fromBlock){
    const index=quantity(receipt.transactionIndex);
    if(!Array.isArray(block.transactions)||block.transactions[index]?.toLowerCase()!==row.tx ||
       block.transactions.filter(tx=>tx.toLowerCase()===row.tx).length!==1) return "mismatch";
    console.log("payout check BEP20 block receipt located");
  }
  if (!hashPattern.test(block.hash)||block.hash!==receipt.blockHash||quantity(block.number)!==height||
      receipt.transactionHash?.toLowerCase()!==row.tx||quantity(block.timestamp)<row.started) return "mismatch";
  const solid=network==="TRC20"?
    (await read(new URL("/walletsolidity/getnowblock",rpc),{})).block_header?.raw_data?.number:
    quantity((await call("eth_getBlockByNumber","finalized",false)).number);
  if (!Number.isSafeInteger(solid)||solid<height) return "waiting";
  const status=quantity(receipt.status);
  if (status!==0 && status!==1) return "mismatch";
  const decimals=quantity(await call("eth_call",{to:token,data:"0x313ce567"},"latest"));
  if (decimals<6||decimals>36) return "configuration";
  const amount=BigInt(row.amount-row.fee-row.delivered)*10n**BigInt(decimals-6);
  const topic=a=>"0x"+a.slice(2).padStart(64,"0");
  const allowed=wallets.filter(w=>w.added<=quantity(block.timestamp)&&w.address!==row.recipient);
  if (status===0) {
    // A failed receipt has no Transfer event. Only a matching direct token call
    // can support manual release. Unknown calldata must remain on hold.
    const tx=await call("eth_getTransactionByHash",row.tx);
    const input="0xa9059cbb"+topic(row.recipient).slice(2)+amount.toString(16).padStart(64,"0");
    if (tx.hash?.toLowerCase()!==row.tx || tx.blockHash!==block.hash ||
        quantity(tx.blockNumber)!==height || !allowed.some(w=>w.address===tx.from?.toLowerCase()) ||
        tx.to?.toLowerCase()!==token || quantity(tx.value)!==0 ||
        tx.input?.toLowerCase()!==input) return "mismatch";
    return "failed";
  }
  // A single unambiguous token transfer is required, including for manual review.
  const transfers=receipt.logs.filter(l=>!l.removed && l.address?.toLowerCase()===token &&
    l.topics?.[0]?.toLowerCase()===transfer);
  const log=transfers[0];
  if (transfers.length!==1 || log.topics.length!==3 || !/^0x0{24}[0-9a-f]{40}$/i.test(log.topics[1]) ||
      !/^0x0{24}[0-9a-f]{40}$/i.test(log.topics[2]) ||
      !hashPattern.test(log.data?.toLowerCase())) return "mismatch";
  const sender="0x"+log.topics[1].slice(-40).toLowerCase();
  if([row.recipient,token,hex(0).padEnd(42,"0")].includes(sender)) return "mismatch";
  const wallet=allowed.find(w=>w.address===sender);
  const recipient="0x"+log.topics[2].slice(-40).toLowerCase();
  const raw=BigInt(log.data),scale=10n**BigInt(decimals-6);
  if(raw<=0n||raw%scale!==0n||raw/scale>BigInt(Number.MAX_SAFE_INTEGER)||
    [sender,token,hex(0).padEnd(42,"0")].includes(recipient)) return "mismatch";
  const micros=Number(raw/scale);
  const issue=recipient!==row.recipient
    ?(recipient===config.address||recipient===row.sender||wallets.some(w=>w.address===recipient)?"returned":"external")
    :raw<amount?"short":raw>amount?"excess":null;
  return {height,sender,recipient,micros,issue,index:log.logIndex==null?null:quantity(log.logIndex),walletId:wallet?.id??null};
}

// Manual correction is exceptional: verify the exact event again at both steps.
// Multiple transfers in the same transaction are distinguished by log index.
export async function verifyIncoming(env,event,identify=false) {
  const config=configurations(env).find(c=>c.network===event.network &&
    c.token===event.token && c.address===event.address);
  if(!config || !hashPattern.test(event.tx) || event.block_height<config.start) return false;
  const resilient=identify && event.network==="BEP20";
  const transient=error=>error instanceof ScanFailure &&
    / (HTTP (429|5[0-9]{2})|timeout|transport( type error)?|RPC (-32005|missing result))$/.test(error.message);
  // Retry reads only. A conflicting receipt or network is never retried.
  const call=async(method,...params)=>{
    const read=async()=>(await post(config.rpc,{method,params,id:1,jsonrpc:"2.0"})).result;
    try {return await read();}
    catch(error){
      if(!resilient || !transient(error) || method==="eth_getTransactionReceipt") throw error;
      return read();
    }
  };
  if(quantity(await call("eth_chainId"))!==networks[event.network]) return false;
  let receipt;
  try { receipt=await call("eth_getTransactionReceipt",event.tx); }
  catch(error){
    if(!resilient || !transient(error)) throw error;
    // Only the public block height goes to the BSC testnet archive.
    const archive=async(method,params)=>(await post("https://bsc-testnet.drpc.org",{method,params,id:1,jsonrpc:"2.0"})).result;
    let items;
    try {
      if(quantity(await archive("eth_chainId",[]))!==97) return false;
      items=await archive("eth_getBlockReceipts",[hex(event.block_height)]);
    } catch(failure){
      if(!transient(failure)) throw failure;
      items=await call("eth_getBlockReceipts",hex(event.block_height));
    }
    if(!Array.isArray(items)) throw new ScanFailure("Invalid block receipts");
    const matched=items.filter(r=>r.transactionHash?.toLowerCase()===event.tx);
    if(matched.length!==1) return false;
    receipt=matched[0];
  }
  if(receipt.transactionHash?.toLowerCase()!==event.tx || quantity(receipt.status)!==1 ||
    quantity(receipt.blockNumber)!==event.block_height || !hashPattern.test(receipt.blockHash)) return false;
  const entries=receipt.logs.filter(log=>quantity(log.logIndex)===event.event_index);
  const entry=entries[0];
  if(entries.length!==1 || entry.removed || entry.address?.toLowerCase()!==event.token ||
    entry.transactionHash?.toLowerCase()!==event.tx || entry.blockHash!==receipt.blockHash ||
    quantity(entry.blockNumber)!==event.block_height || entry.topics?.length!==3 ||
    entry.topics[0]?.toLowerCase()!==transfer || !/^0x0{24}[0-9a-f]{40}$/i.test(entry.topics[1]) ||
    entry.topics[2]?.toLowerCase()!=="0x"+event.address.slice(2).padStart(64,"0") ||
    !hashPattern.test(entry.data?.toLowerCase()) || BigInt(entry.data).toString()!==event.amount) return false;
  const block=await call("eth_getBlockByNumber",hex(event.block_height),false);
  if(block.hash!==receipt.blockHash || quantity(block.number)!==event.block_height ||
    quantity(block.timestamp)!==event.block_time) return false;
  const solid=event.network==="TRC20"?
    (await post(new URL("/walletsolidity/getnowblock",config.rpc),{})).block_header?.raw_data?.number:
    quantity((await call("eth_getBlockByNumber","finalized",false)).number);
  if(!Number.isSafeInteger(solid) || solid<event.block_height) return false;
  const decimals=quantity(await call("eth_call",{to:event.token,data:"0x313ce567"},"latest"));
  const valid=decimals===event.decimals && decimals>=6 && decimals<=36 &&
    BigInt(event.amount)===BigInt(event.final_micros)*10n**BigInt(decimals-6);
  if(!identify || !valid) return valid;
  const sender="0x"+entry.topics[1].slice(-40).toLowerCase();
  if([config.address,config.token,hex(0).padEnd(42,"0")].includes(sender)) return false;
  return {sender,direct:receipt.from?.toLowerCase()===sender && receipt.to?.toLowerCase()===event.token};

}

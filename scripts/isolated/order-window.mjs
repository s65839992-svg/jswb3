// No RPC, outbound notification context, scheduler, arbitrary IDs or transaction input.
import {ready} from "./route-trace.mjs";
import {readFileSync} from "node:fs";
export function orderModule(key,end){
  if(!/^[a-f0-9]{64}$/.test(key)||!Number.isSafeInteger(end)||end<=Date.now()||end>Date.now()+300000)throw Error("Bounds");
  const source=readFileSync("apps/orders/chain.js","utf8");
  const record=source.match(/async function record\(db, config, event\) \{[\s\S]*?\n\}/)?.[0];
  if(!record||!record.includes("INSERT INTO chain_events"))throw Error("Missing payment matcher");
  return 'import app from "./app.js";'+record+';export default {fetch:(req,env)=>('+order.toString()+')(req,env.DB,app,record,'+JSON.stringify({key,end})+')};';
}
async function order(req,db,app,record,c){
  const m=/^\/sample\/([1-9])$/.exec(new URL(req.url).pathname);
  const headers=tag=>({"Cache-Control":"no-store","X-B17-Route":"order-"+tag});
  if(m&&req.method==="GET"&&req.headers.get("X-B17-Check")==="budget"&&Date.now()<c.end&&req.headers.get("X-Sample")===c.key){
    const slot=Number(m[1]);
    try{
      const row=await db.prepare(`SELECT slot FROM b17_order38_budget_${Math.ceil(slot/3)}
        WHERE slot=? AND spent=0 AND reserved=240 AND started BETWEEN unixepoch()-105 AND unixepoch()
        AND started/86400=unixepoch()/86400`).bind(slot).first();
      if(row)return new Response(null,{status:204,headers:headers("reserved-"+slot)});
    }catch{/* Unavailable ticket storage must stop the wave before any mutation. */}
    return new Response(null,{status:409,headers:headers("ticket")});
  }
  if(m&&req.method==="GET"&&Date.now()<c.end&&req.headers.get("X-Sample")===c.key)
    return new Response(null,{status:204,headers:headers("ready-"+m[1])});
  const reject=!m?"path":Date.now()>=c.end?"expired":req.method!=="POST"?"method":req.headers.get("X-Sample")!==c.key?"gate":null;
  if(reject)return new Response(null,{status:404,headers:headers(reject)});
  const slot=Number(m[1]),buyer=170120+slot*2,seller=buyer+1;
  let read=0,written=0;
  function count(r){
    read+=r.meta.rows_read;written+=r.meta.rows_written;
    if(!Number.isSafeInteger(read+written)||read>15000||written>68)throw Error("Quota stop");
    return r;
  }
  const DB={prepare(sql){
    let s=db.prepare(sql);
    return {bind(...args){s=s.bind(...args);return this;},async all(){return count(await s.all());},
      async first(){return (await this.all()).results[0]??null;},async run(){return count(await s.run());}};
  }};
  const ticket=await DB.prepare(`UPDATE b17_order38_budget_${Math.ceil(slot/3)} SET spent=1 WHERE slot=? AND spent=0 AND reserved=240
    AND started BETWEEN unixepoch()-120 AND unixepoch() AND started/86400=unixepoch()/86400 RETURNING slot`).bind(slot).first();
  if(!ticket)return new Response(null,{status:409,headers:headers("ticket")});
  const token="0x"+"c".repeat(40),address="0x"+"3".repeat(39)+slot;
  const env={DB,BEP20_RPC:"https://fixture.invalid",BEP20_TOKEN:token,BEP20_ADDRESS:address,BEP20_START_BLOCK:"1"};
  const email=id=>"b17-"+id+"@example.invalid",sessions=new Map();
  const setup=[db.prepare("INSERT INTO scan_progress(network,token,address,height,covered_at) VALUES('BEP20',?,?,1,unixepoch())").bind(token,address)];
  for(const id of [buyer,seller]){
    const session=crypto.randomUUID().replaceAll("-","")+"A".repeat(11);
    sessions.set(id,session);
    const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(session));
    const digest=btoa(String.fromCharCode(...new Uint8Array(hash))).replaceAll("+","-").replaceAll("/","_").slice(0,43);
    setup.push(db.prepare("INSERT INTO users(id,email,registration_method,created_at) VALUES(?,?,'email',unixepoch())").bind(id,email(id)),
      db.prepare("INSERT INTO sessions VALUES(?,'user',?,unixepoch()+60)").bind(digest,id));
  }
  (await db.batch(setup)).forEach(count);
  const origin="https://fixture.invalid";
  const call=async(actor,path,body,status=200)=>{
    const r=await app.fetch(new Request(origin+"/api/orders/"+path,{method:"POST",headers:{Origin:origin,
      Cookie:"jswb3_user="+sessions.get(actor),"Content-Type":"application/json"},body:JSON.stringify(body)}),env);
    if(r.status!==status||(status===200&&!(await r.json()).ok))throw Error(path+" "+r.status);
  };
  await call(buyer,"invite",{role:"buyer",buyer:email(buyer),seller:email(seller),payer:"seller",kind:"service",platform:"other",
    submission:String(buyer).padStart(22,"0"),amount:"100",buyerContact:"fixture",sellerContact:"fixture",conditions:"test",delivery:"2h",warranty:"no"});
  const invite=await DB.prepare("SELECT id FROM invitations WHERE creator=? AND recipient=?").bind(buyer,seller).first();
  await call(seller,"accept",{id:String(invite.id)});
  const row=await DB.prepare("SELECT id FROM orders WHERE invitation_id=? AND buyer=? AND seller=?").bind(invite.id,buyer,seller).first();
  const id=String(row.id);
  const observe=async(actor,state)=>{
    const r=await app.fetch(new Request(origin+"/api/orders/version?id="+id,
      {headers:{Cookie:"jswb3_user="+sessions.get(actor)}}),env);
    if(r.status!==200||(await r.json()).state!==state)throw Error("Unexpected payment state");
  };
  await observe(seller,"ready");
  await call(buyer,"reserve",{id,network:"BEP20"});
  await observe(buyer,"pay");
  const payment=await DB.prepare("SELECT starts_at,payable_amount FROM orders WHERE id=? AND state='pay' AND address=?").bind(row.id,address).first();
  const config={network:"BEP20",address,token,manual:true};
  const event={tx:"0x"+"4".repeat(63)+slot,index:0,height:2,time:payment.starts_at,raw:String(payment.payable_amount),micros:payment.payable_amount,decimals:6,final:true};
  await record(DB,config,event);
  await record(DB,config,event);
  await observe(seller,"paid");
  await call(seller,"deliver",{id,proof:"fixture"});
  await call(buyer,"confirm",{id});
  await call(buyer,"confirm",{id},409);
  const result=await DB.prepare(`SELECT count(*) n FROM settlements s JOIN orders o ON o.id=s.order_id
    JOIN chain_events e ON e.order_id=o.id WHERE o.id=? AND e.status='credited' AND e.final_micros=o.payable_amount
    AND s.reason='confirmed' AND s.beneficiary=o.seller AND s.credit+s.revenue=o.payable_amount AND s.credit>0`).bind(row.id).first();
  if(result.n!==1)throw Error("Reconciliation");
  return Response.json({slot,read,written,ok:true},{headers:headers("complete")});
}

const base="https://jswb3-staging-b17-mixed38-20261229.bitmorgan.workers.dev/sample/";
export async function preflight(key,send=fetch,delay=2000){
  return ready(async()=>{
    const probes=await Promise.allSettled(Array.from({length:9},async(_,i)=>{
      const r=await send(base+(i+1),{method:"GET",headers:{"X-Sample":key},redirect:"error",signal:AbortSignal.timeout(3000)});
      await r.body?.cancel();
      if(r.status!==204||r.headers.get("X-B17-Route")!=="order-ready-"+(i+1))throw Error("Not ready");
    }));
    if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
    return {n:probes.length,errors:probes.filter(r=>r.status==="rejected")};
  });
}
export async function runWave(key,send=fetch,wave=1,unspent=null){
  if(![1,2,3].includes(wave))throw Error("Invalid wave");
  const slots=[1,2,3].map(i=>i+3*(wave-1));
  // Only after independent read-back of an unspent ticket. Server still claims it atomically.
  if(unspent!==null&&!slots.includes(unspent))throw Error("Invalid ticket");
  const selected=unspent===null?slots:[unspent];
  const checks=await Promise.allSettled(selected.map(async i=>{
    const r=await send(base+i,{method:"GET",headers:{"X-Sample":key,"X-B17-Check":"budget"},redirect:"error",signal:AbortSignal.timeout(3000)});
    await r.body?.cancel();
    if(r.status!==204||r.headers.get("X-B17-Route")!=="order-reserved-"+i)throw Error("No reservation");
  }));
  if(checks.some(item=>item.status!=="fulfilled"))throw Error("Missing ticket, no orders dispatched");
  const start=performance.now();
  const run=async i=>{
    const r=await send(base+i,
      {method:"POST",headers:{"X-Sample":key},redirect:"error",signal:AbortSignal.timeout(20000)});
    const tag=r.headers.get("X-B17-Route");
    if(!r.ok||tag!=="order-complete"){
      await r.body?.cancel();
      return {slot:i,verifyTicket:true,error:"HTTP "+r.status,
        route:/^order-(path|expired|method|gate|ticket|complete)$/.test(tag)?tag:"unmarked"};
    }
    const row=await r.json();
    if(row.slot!==i||!row.ok||!Number.isSafeInteger(row.written)||row.written<1||row.written>68)throw Error("Stop");
    return row;
  };
  const results=await Promise.allSettled(selected.map(run));
  return {ms:Math.round(performance.now()-start),rows:results.map((r,i)=>r.status==="fulfilled"?r.value:
    {slot:selected[i],verifyTicket:true,error:/^HTTP [0-9]{3}$/.test(r.reason?.message)?r.reason.message:"unverified"})};
}
if(import.meta.main){
  const key=readFileSync(0,"utf8").trim();
  const checks=await preflight(key);
  console.log(checks);
  if(!checks.ready)throw Error("Entry unavailable, no writes dispatched");
  const result=await runWave(key,fetch,Number(process.argv[2]),process.argv[3]?Number(process.argv[3]):null);
  console.log(result);
  if(result.rows.some(r=>!r.ok))process.exitCode=1;
}

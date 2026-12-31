// Read-only checks for disposable candidate databases and local request adapters.
import assert from "node:assert/strict";
const utc=ts=>new Date(ts*1000).toISOString().slice(0,10);
const add=(a,b)=>{
  assert.ok(Number.isSafeInteger(b)&&Number.isSafeInteger(a+b),"unsafe_amount");
  return a+b;
};

export async function recompute(db){
  assert.ok(await db.prepare("SELECT 1 FROM s2_rollback_audit").first(),"isolated_only");
  const [orders,events,actions,payouts,entries,control]=await db.batch([
    `SELECT o.id,o.buyer,o.seller,o.principal,o.fee,o.rate_percent,o.invitation_id,o.payer,o.discount_payer,
      o.coupon_discount,o.payable_amount,o.paid_at,json_extract(o.terms,'$.agreedFee') agreed,
      s.reason,s.posted,s.credit,s.revenue,s.beneficiary FROM orders o LEFT JOIN settlements s ON o.id=s.order_id
      WHERE o.state='paid' OR s.order_id IS NOT NULL`,
    "SELECT network,tx,event_index,block_time,final_micros,order_id,status FROM chain_events",
    "SELECT id,network,tx,event_index,state,posted,micros,beneficiary FROM deposit_actions WHERE state IN ('credited','refunded')",
    "SELECT id,amount,fee,applicant FROM withdrawals WHERE status='paid'",
    "SELECT * FROM s2_entries",
    "SELECT * FROM s2_rollback_audit"
  ].map(sql=>db.prepare(sql))).then(batch=>batch.map(r=>r.results));
  assert.equal(control.length,1,"isolated_only");
  const days=new Map(),issues=[],payments=new Map();
  function record(ts,field,value){
    const date=utc(ts);
    if(!days.has(date))days.set(date,{date,incoming:0,applied:0,exception:0,credited:0,returned:0,
      settlement:0,contractFee:0,orderRevenue:0,withdrawFee:0,netPayout:0});
    const d=days.get(date);
    d[field]=add(d[field],value);
  }
  const identity=e=>JSON.stringify([e.network,e.tx,e.event_index]);
  const handled=new Map(actions.map(a=>[identity(a),a]));
  const book=new Map(entries.map(e=>[e.kind+"/"+e.ref,e]));
  function entry(kind,id,account,delta){
    const k=kind+"/"+id,e=book.get(k);
    if(!e||e.account!==account||e.delta!==delta)issues.push(k);
    book.delete(k);
    return e;
  }
  for(const e of events){
    const k=identity(e),a=handled.get(k);
    if(!Number.isSafeInteger(e.final_micros)||e.final_micros<=0){issues.push("unverified/"+k);continue;}
    record(e.block_time,"incoming",e.final_micros);
    if(e.status==="credited"&&e.order_id!=null){
      if(payments.has(e.order_id))issues.push("duplicate/"+e.order_id);
      payments.set(e.order_id,e);
      record(e.block_time,"applied",e.final_micros);
    }else{
      record(e.block_time,"exception",e.final_micros);
      if(!a){issues.push("unresolved/"+k);continue;}
      if(a.micros!==e.final_micros)issues.push("amount/"+k);
      if(a.state==="credited")entry("credit",a.id,a.beneficiary,a.micros);
      record(a.posted,a.state==="credited"?"credited":"returned",a.micros);
      handled.delete(k);
    }
  }
  for(const k of handled.keys())issues.push("orphan_action/"+k);
  for(const o of orders){
    const payment=payments.get(o.id);
    payments.delete(o.id);
    const rate=Math.round(o.rate_percent*100);
    const fee=o.invitation_id?o.agreed:o.principal/10000*rate;
    if(!Number.isSafeInteger(fee)||fee<0){
      issues.push("fee_snapshot/"+o.id);
      continue;
    }
    const gross=o.principal+(o.payer==="buyer"?fee:0)-o.coupon_discount;
    if(fee!==o.fee||gross!==o.payable_amount||payment?.final_micros!==gross)
      issues.push("payment/"+o.id);
    if(!o.reason)continue;
    const refund=o.reason==="refund";
    const net=refund?gross:Math.max(0,o.principal-(o.payer==="seller"?fee:0)-(o.discount_payer==="seller"?o.coupon_discount:0));
    const beneficiary=refund?o.buyer:o.seller;
    const e=entry(refund?"refund":"sale",o.id,beneficiary,net);
    if(e?.ts!==o.posted||o.credit!==net||o.beneficiary!==beneficiary||o.revenue!==gross-net)issues.push("settlement/"+o.id);
    record(o.posted,"settlement",gross);
    record(o.posted,"contractFee",refund?0:fee);
    record(o.posted,"orderRevenue",gross-net);
  }
  for(const id of payments.keys())issues.push("orphan_payment/"+id);
  for(const w of payouts){
    const e=entry("paid",w.id,w.applicant,0);
    if(!e||e.held!==-w.amount||e.spent!==w.amount||e.fees!==w.fee){issues.push("withdrawal/"+w.id);continue;}
    record(e.ts,"withdrawFee",w.fee);
    record(e.ts,"netPayout",w.amount-w.fee);
  }
  for(const [k,e] of book)if(["sale","refund","paid","credit"].includes(e.kind))issues.push("orphan_entry/"+k);
  let outstanding=0,unsettled=0;
  const daily=[...days.values()].sort((a,b)=>a.date.localeCompare(b.date));
  for(const d of daily){
    d.openExceptions=outstanding;d.openOrders=unsettled;
    outstanding=add(outstanding,d.exception-d.returned-d.credited);
    unsettled=add(unsettled,d.applied-d.settlement);
    d.closeExceptions=outstanding;d.closeOrders=unsettled;
    d.platformRevenue=add(d.orderRevenue,d.withdrawFee);
    if(outstanding<0||unsettled<0)issues.push("negative_carry/"+d.date);
  }
  if(control[0].drift)issues.push("ledger_drift");
  const pending=Object.entries(control[0]).filter(([key,value])=>!["stage","revision"].includes(key)&&value!==0).map(([key])=>key);
  return {daily,issues,matched:issues.length===0,pending,control:control[0]};
}

export async function parallelProbe(candidate,baseline){
  const before=await Promise.all([candidate,baseline].map(x=>x.db.prepare("SELECT stage,revision FROM s2_rollback_audit").first()));
  assert.deepEqual(before.map(x=>x?.stage),["S2","S1"],"isolated_stages");
  const checks=[[candidate,"member","/my/balance",200],[candidate,"member","/s2/security",200],
    [candidate,"outsider","/my/balance",403],[candidate,"sender","/admin/s2?export=rollback",403],
    [baseline,"member","/my/balance",403],[baseline,"member","/s2/security",403],
    [baseline,"member","/my",200]];
  const codes=await Promise.all(checks.map(async([target,role,path])=>(await target.get(role,path)).status));
  const after=await Promise.all([candidate,baseline].map(x=>x.db.prepare("SELECT stage,revision FROM s2_rollback_audit").first()));
  assert.deepEqual(after,before,"stage_changed");
  return {ok:codes.every((code,i)=>code===checks[i][3]),codes};
}

// Synthetic requests must be dispatched in process. Do not pass a network transport.
export async function releasePreflight(mf,db,cookies,stage){
  assert.ok(["S1","S2"].includes(stage));
  const policy=()=>db.prepare("SELECT stage,revision FROM s2_rollback_audit").first();
  const before=await policy();
  assert.equal(before?.stage,stage,"isolated_stage");
  const checks=[
    ["candidate","https://s2.invalid/admin/s2?export=rollback",1,200],
    ["no_session","https://s2.invalid/admin/s2",0,401],
    ["sender_denied","https://s2.invalid/admin/s2?export=rollback",3,403],
    ["alternate_domain","https://staging.invalid/admin/s2",0,404],
    ["suffix_domain","https://s2.invalid.demo.invalid/my",0,404],
    ["http","http://s2.invalid/my",0,404],
    ["account","https://s2.invalid/my",5,200],
    ["funds","https://s2.invalid/my/balance",5,stage==="S2"?200:403],
    ["security","https://s2.invalid/s2/security",5,stage==="S2"?200:403]
  ];
  const results=await Promise.all(checks.map(async([name,path,i,expected])=>{
    const response=await mf.dispatchFetch(path,{redirect:"manual",headers:i?{Cookie:cookies[i]}:{}});
    return {name,expected,status:response.status,pass:response.status===expected};
  }));
  assert.deepEqual(await policy(),before,"stage_changed");
  return {...before,results,ok:results.every(x=>x.pass),releaseApproved:false};
}

// Independent arithmetic for complete synthetic exports. All values are micro-units.
const held=new Set(["pending","approved","processing","broadcast","checking"]);
export function verifyFunds(snapshot){
  const fail=()=>{throw Error("Inconsistent fixture balances")};
  const accounts=new Map();
  function amount(value){
    if(!Number.isSafeInteger(value)||value<0)fail();
    return BigInt(value);
  }
  for(const row of snapshot.funds){
    if(!Number.isSafeInteger(row.id)||row.id<=0||accounts.has(row.id))fail();
    accounts.set(row.id,{available:0n,reserved:0n,withdrawn:0n,fees:0n});
  }
  function account(id){return accounts.get(id)??fail();}
  for(const row of snapshot.settlements)account(row.beneficiary).available+=amount(row.credit);
  // A balanced export can still double-count one source under different users.
  const credits=new Set(),references=new Set();
  for(const row of snapshot.staging_credits){
    if(credits.has(row.user_id)||typeof row.reference!=="string"||!row.reference.trim()||row.reference!==row.reference.trim()||
       references.has(row.reference)||row.amount<1||row.amount>10000000)fail();
    credits.add(row.user_id);
    references.add(row.reference);
    account(row.user_id).available+=amount(row.amount);
  }
  for(const row of snapshot.deposit_actions){
    if(row.state!=="credited")continue;
    if(row.kind!=="credit")fail();
    account(row.beneficiary).available+=amount(row.micros);
  }
  const submissions=new Set();
  for(const row of snapshot.withdrawals){
    if(typeof row.submission!=="string"||!row.submission.trim()||row.submission!==row.submission.trim())fail();
    const key=JSON.stringify([row.applicant,row.submission]);
    if(submissions.has(key))fail();
    submissions.add(key);
    const target=account(row.applicant),gross=amount(row.amount),fee=amount(row.fee);
    if(gross<=fee)fail();
    if(row.status==="released")continue;
    target.available-=gross;
    if(row.status==="paid"){
      target.withdrawn+=gross;
      target.fees+=fee;
    }else if(held.has(row.status))target.reserved+=gross;
    else fail();
  }
  for(const row of snapshot.funds){
    for(const [field,value] of Object.entries(account(row.id)))
      if(amount(row[field])!==value)fail();
  }
  return accounts.size;
}

// Current synthetic payout samples only. A claim belongs to the most recent
// approval, never a previous attempt. No transaction values leave this check.
export function verifyPayoutAudit({withdrawals,withdrawal_events,deposit_actions,chain_events=[]}){
  const fail=()=>{throw Error("Inconsistent payout audit")};
  const positive=n=>Number.isSafeInteger(n)&&n>0;
  const byId=new Map(),paid=new Set(),reviewer=new Map(),claimed=new Map(),transfers=new Set();
  function transfer(network,tx){
    if(!["BEP20","TRC20"].includes(network)||typeof tx!=="string"||!tx.trim()||tx!==tx.trim())fail();
    const key=network+"/"+tx.toLowerCase();
    if(transfers.has(key))fail();
    transfers.add(key);
  }
  for(const row of withdrawals){
    if(!positive(row.id)||byId.has(row.id))fail();
    byId.set(row.id,row);
    if(row.status==="paid"||row.tx!=null)transfer(row.network,row.tx);
  }
  for(const action of deposit_actions){
    const roles=[action.applicant,action.approver,action.handler].filter(id=>id!==null);
    if(!positive(action.applicant)||!roles.every(positive)||new Set(roles).size!==roles.length)fail();
    if(["processing","broadcast","checking","refunded"].includes(action.state)){
      if(action.kind!=="refund"||roles.length!==3)fail();
    }
    if(action.state==="pending"&&(action.approver!==null||action.handler!==null))fail();
    if(["approved","rejected","credited"].includes(action.state)&&
       (!positive(action.approver)||action.handler!==null))fail();
    if(action.refund_tx!=null&&!["broadcast","checking","refunded"].includes(action.state))fail();
    if(action.state==="broadcast"&&action.refund_tx==null)fail();
    if(action.state==="refunded"||action.refund_tx!=null)transfer(action.network,action.refund_tx);

  }
  // Distinct log indices may belong to one deposit. A payout must not reuse
  // any transaction already attributed to an order or active disposition.
  for(const event of chain_events){
    if(event.order_id!=null&&transfers.has(event.network+"/"+event.tx.toLowerCase()))fail();
  }
  for(const action of deposit_actions){
    if(action.state!=="rejected"&&action.tx!=null&&transfers.has(action.network+"/"+action.tx.toLowerCase()))fail();
  }
  const last=new Map();
  let previous=0;
  for(const event of [...withdrawal_events].sort((a,b)=>a.id-b.id)){
    const row=byId.get(event.withdrawal);
    if(!row||!positive(event.id)||event.id<=previous)fail();
    if(!held.has(event.status)&&!["paid","released"].includes(event.status))fail();
    if(["paid","released"].includes(last.get(row.id)?.status))fail();
    last.set(row.id,event);
    previous=event.id;
    if(event.status==="approved"){
      if(!positive(event.actor))fail();
      claimed.delete(row.id);
      reviewer.set(row.id,event.actor);
    }
    if(event.status==="processing"){
      if(!positive(event.actor)||!reviewer.has(row.id)||reviewer.get(row.id)===event.actor)fail();
      reviewer.delete(row.id);
      claimed.set(row.id,event.actor);
    }
    if(["broadcast","checking"].includes(event.status)&&!claimed.has(row.id))fail();
    if(event.status==="broadcast"&&(event.actor!==claimed.get(row.id)||
       typeof event.tx!=="string"||!event.tx.trim()))fail();
    if(event.status==="paid"){
      if(!claimed.has(row.id)||row.status!=="paid"||paid.has(row.id)||event.tx!==row.tx)fail();
      paid.add(row.id);
    }
  }
  for(const row of withdrawals){
    const latest=last.get(row.id);
    if(!latest||latest.status!==row.status||latest.tx!==row.tx)fail();
    if(row.status==="paid"&&!paid.has(row.id))fail();
  }
  return paid.size;
}

// Verify attribution in current synthetic exports, without inferring decimals.
export function verifyDepositSources({chain_events,deposit_actions,orders=[]}){
  const fail=()=>{throw Error("Inconsistent deposit source")};
  const key=row=>{
    if(!["BEP20","TRC20"].includes(row.network)||typeof row.tx!=="string"||
       !row.tx||row.tx!==row.tx.trim()||!Number.isSafeInteger(row.event_index)||row.event_index<0)fail();
    return JSON.stringify([row.network,row.tx.toLowerCase(),row.event_index]);
  };
  const events=new Map(),active=new Set(),buyers=new Map(orders.map(o=>[o.id,o.buyer]));
  for(const row of chain_events){
    if(events.has(key(row)))fail();
    events.set(key(row),row);
  }
  for(const row of deposit_actions){
    const id=key(row),event=events.get(id);
    if(!event)fail();
    if(row.state==="rejected")continue;
    if(typeof row.token!=="string"||!row.token||row.token!==event.token||
       typeof row.destination!=="string"||!row.destination||row.destination!==event.address||
       !Number.isSafeInteger(row.height)||row.height<0||row.height!==event.block_height||
       (row.kind==="credit"&&event.order_id!==null&&buyers.get(event.order_id)!==row.beneficiary))fail();
    if(active.has(id)||!["unassigned","duplicate","early","late"].includes(event.status)||
       !Number.isSafeInteger(row.micros)||row.micros<1||row.micros!==event.final_micros||
       !Number.isInteger(event.decimals)||event.decimals<6||event.decimals>36||
       event.amount!==String(row.micros)+"0".repeat(event.decimals-6))fail();
    if(!["credit","refund"].includes(row.kind)||
       (row.kind==="credit"?(!Number.isSafeInteger(row.beneficiary)||row.beneficiary<1||
         !["pending","credited"].includes(row.state)):
         (row.beneficiary!==null||!["pending","approved","processing","broadcast","checking","refunded"].includes(row.state))))fail();
    active.add(id);
  }
  return active.size;
}

// Current synthetic settlements. Platform-funded discounts may make revenue negative.
export function verifySettlements({orders,settlements}){
  const fail=()=>{throw Error("Inconsistent settlement snapshot")};
  const index=new Map(orders.map(row=>[row.id,row])),seen=new Set();
  if(index.size!==orders.length)fail();
  for(const row of settlements){
    const order=index.get(row.order_id);
    if(!order||seen.has(order.id)||order.state!=="paid"||
       !["confirmed","timeout","refund"].includes(row.reason)||
       ![order.buyer,order.seller,order.payable_amount].every(n=>Number.isSafeInteger(n)&&n>0)||
       order.buyer===order.seller||!Number.isSafeInteger(row.credit)||row.credit<0||
       !Number.isSafeInteger(row.revenue)||BigInt(row.credit)+BigInt(row.revenue)!==BigInt(order.payable_amount)||
       row.beneficiary!==(row.reason==="refund"?order.buyer:order.seller)||
       (row.reason==="refund"&&row.revenue!==0))fail();
    seen.add(order.id);
  }
  return seen.size;
}

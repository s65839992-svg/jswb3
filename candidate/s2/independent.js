import {dailyClose} from "../../apps/finance/daily-close.js";

// Separate redacted business export. All values are integer micro-USDT strings.
export function independentClose(chain,book,source){
  const result=dailyClose(chain,book);
  if(source?.complete!==true||["day","height","chainId","tokenId","network","asset","decimals"].some(k=>source[k]!==chain[k]))
    throw Error("business_cutoff");
  const units=x=>{
    if(typeof x!=="string"||!/^(0|[1-9][0-9]{0,77})$/.test(x))throw Error("business_units");
    return BigInt(x);
  };
  const issues=new Set(result.issues),seen=new Set(),references=new Set();
  const posts=new Map(book.entries.filter(p=>p.kind!=="transfer").map(p=>[p.event,p]));
  function posting(row,kind,amount){
    const p=posts.get(row.event);
    if(!p||p.reference!==row.ref||p.kind!==kind||units(p.amount)!==amount||seen.has(row.event))
      issues.add("business_posting");
    seen.add(row.event);
  }
  let available=units(source.opening.available),held=units(source.opening.frozen);
  let unsettled=units(source.opening.unsettled),fees=units(source.opening.fees);
  for(const row of source.orders){
    if(!/^O[1-9]\d*$/.test(row.ref)||references.has(row.ref))throw Error("order_reference");
    references.add(row.ref);
    const paid=units(row.paid),credit=units(row.credit),fee=units(row.fee);
    if(!paid||typeof row.carried!=="boolean")throw Error("order_amount");
    if(!row.carried){posting(row,"order",paid);unsettled+=paid;}
    if(row.state==="open"){
      if(credit||fee)issues.add("open_credit");
    }else{
      if(!["settled","refund"].includes(row.state)||credit+fee!==paid||row.state==="refund"&&fee!==0n)
        issues.add("order_split");
      available+=credit;fees+=fee;unsettled-=paid;
    }
  }
  for(const row of source.withdrawals){
    if(!/^W[1-9]\d*$/.test(row.ref)||references.has(row.ref))throw Error("withdrawal_reference");
    references.add(row.ref);
    const gross=units(row.gross),fee=units(row.fee);
    if(gross<=fee||typeof row.carried!=="boolean")throw Error("withdrawal_amount");
    if(!row.carried){available-=gross;held+=gross;}
    if(row.state==="paid"){
      posting(row,"withdrawal",gross-fee);
      fees+=fee;held-=gross;
    }else if(row.state==="released"){available+=gross;held-=gross;}
    else if(row.state!=="held")throw Error("withdrawal_state");
  }
  const refunded=new Set(),originals=new Map();
  for(const original of source.opening.exceptionDeposits??[]){
    if(typeof original.event!=="string"||!original.event||originals.has(original.event))throw Error("original_reference");
    originals.set(original.event,units(original.amount));
  }
  for(const row of source.refunds??[]){
    if(!/^R[1-9]\d*$/.test(row.ref)||references.has(row.ref)||typeof row.original!=="string"||
       !row.original||refunded.has(row.original)||row.original===row.event)throw Error("refund_reference");
    references.add(row.ref);refunded.add(row.original);
    const value=units(row.amount);
    if(!value||value!==originals.get(row.original)||value!==units(row.originalAmount)||row.verified!==true)issues.add("refund_difference");
    posting(row,"refund",value);
  }
  if(originals.size!==refunded.size)issues.add("unresolved_refund");
  for(const key of posts.keys())if(!seen.has(key))issues.add("missing_business");
  for(const [key,value] of Object.entries({available,frozen:held,unsettled,fees}))
    if(value!==units(book.buckets[key]))issues.add(key+"_difference");
  return {...result,businessRows:references.size,issues:[...issues],status:issues.size?"blocked":"awaiting_review"};
}

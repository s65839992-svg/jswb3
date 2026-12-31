// Offline, redacted BEP20/USDT snapshots. No address, RPC or signing material.
// A clean comparison is not a release decision or proof of a signature.
const roles=["collection","payout","reserve"];
const units=value=>{
  if(typeof value!=="string" || !/^(0|[1-9]\d{0,77})$/.test(value)) throw Error("invalid_micros");
  return BigInt(value);
};
function check(ok,code){ if(!ok) throw Error(code); }
function unique(rows,key){
  check(Array.isArray(rows),"invalid_rows");
  const result=new Map();
  for(const row of rows){
    const id=row[key];
    check(typeof id==="string" && /^[A-Za-z0-9_-]{1,80}$/.test(id),"invalid_reference");
    check(!result.has(id),"duplicate_reference");
    result.set(id,row);
  }
  return result;
}

export function dailyClose(chain,book){
  const issues=new Set();
  const day=chain.day;
  check(typeof day==="string" && /^\d{4}-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10)===day,"invalid_day");
  check(typeof chain.tokenId==="string" && /^[A-Za-z0-9_-]{1,80}$/.test(chain.tokenId)
    && units(chain.chainId)>0n && Number.isInteger(chain.decimals)
    && chain.decimals>=6 && chain.decimals<=36,"invalid_asset");
  const scale=10n**BigInt(chain.decimals-6);
  const start=Date.parse(day)/1000;
  for(const source of [chain,book]){
    check(source.day===day && source.network==="BEP20" && source.asset==="USDT" &&
      source.chainId===chain.chainId && source.tokenId===chain.tokenId && source.decimals===chain.decimals &&
      source.height===chain.height && units(source.height)>0n,"different_cutoff");
    check(source.complete===true,"incomplete_snapshot");
  }
  const accounts=unique(chain.accounts,"role");
  const balances=unique(book.accounts,"role");
  check(accounts.size===3 && balances.size===3,"account_count");
  const delta=new Map();
  const ids=new Set();
  for(const role of roles){
    const account=accounts.get(role);
    check(account && /^[A-Za-z0-9_-]{1,48}$/.test(account.id??"") && typeof account.id==="string"
      && balances.get(role)?.id===account.id && !ids.has(account.id),"account_separation");
    ids.add(account.id);
    delta.set(role,0n);
  }
  // Compare independent custody records with the approved roster. These are
  // attestations only, never a way to issue a transfer.
  const keepers=unique(book.custodians,"id");
  check(keepers.size===3 && unique(book.custodians,"device").size===3,"custody_roster");
  const events=unique(chain.entries,"event");
  const postings=unique(book.entries,"event");
  for(const [key,row] of events){
    check(Number.isSafeInteger(row.time) && row.time>=start && row.time<start+86400 &&
      units(row.block)>0n && units(row.block)<=units(chain.height),"outside_cutoff");
    const amount=units(row.amount);
    if(units(row.raw)!==amount*scale) issues.add("precision_difference");
    check(amount>0n && row.from!==row.to && [row.from,row.to].every(r=>r==="external" || delta.has(r)),"invalid_flow");
    if(row.from!=="external"){
      const signers=row.signers;
      if(!Array.isArray(signers) || new Set(signers).size!==signers.length ||
        signers.length<2 || !signers.every(id=>keepers.get(id)?.active===true))
        issues.add("custody_review");
    }
    if(row.final!==true) issues.add("not_final");
    if(row.from!=="external") delta.set(row.from,delta.get(row.from)-amount);
    if(row.to!=="external") delta.set(row.to,delta.get(row.to)+amount);
    const match=postings.get(key);
    if(!match) issues.add("missing_posting");
    else if(match.from!==row.from || match.to!==row.to || units(match.amount)!==amount) issues.add("posting_mismatch");
    if(row.from==="external" && row.to!=="collection") issues.add("unexpected_receipt");
    if(row.to==="external" && row.from!=="payout") issues.add("unexpected_payment");
  }
  for(const [key,row] of postings){
    if(!events.has(key)) issues.add("missing_event");
    const internal=row.from!=="external" && row.to!=="external";
    const kinds=internal?["transfer"]:row.from==="external"?["order"]:["withdrawal","refund"];
    if(!kinds.includes(row.kind) || typeof row.reference!=="string" ||
       !/^[A-Za-z0-9_-]{1,80}$/.test(row.reference)) issues.add("unmatched_business");
  }
  let total=0n;
  const differences=roles.map(role=>{
    const actual=accounts.get(role), ledger=balances.get(role);
    const closing=units(actual.closing);
    total+=closing;
    const flow=closing-units(actual.opening)-delta.get(role);
    const balance=closing-units(ledger.closing);
    if(flow!==0n || balance!==0n) issues.add("account_difference");
    return {role,flow:String(flow),balance:String(balance)};
  });
  // Buckets must be mutually exclusive. Network gas is a separate asset.
  const buckets=["available","frozen","unsettled","fees","reserve","unassigned"];
  const classified=buckets.reduce((sum,k)=>sum+units(book.buckets[k]),0n);
  if(units(book.buckets.unassigned)!==0n) issues.add("unassigned");
  if(total!==classified) issues.add("classification_difference");
  return {day,height:chain.height,events:events.size,postings:postings.size,differences,
    unbalanced:String(total-classified),issues:[...issues],status:issues.size?"blocked":"awaiting_review"};
}

// Offline feasibility only. No remote execution, quota acquisition or scheduling.
export function plan({seconds,periodMs,reserved,used}){
  if(![seconds,periodMs,reserved,used].every(n=>Number.isSafeInteger(n)&&n>=0)||
    seconds<1||seconds>86400||periodMs<1000||periodMs>seconds*1000)throw Error("Invalid workload");
  const waves=Math.ceil(seconds*1000/periodMs);
  const rows=waves*240;
  const available=Math.max(0,Math.min(3999-reserved,49999-used-reserved));
  return {waves,orders:waves*3,rows,availableWaves:Math.floor(available/240),
    fits:rows<=available,exceedsDailyCap:rows+reserved>5000||used+reserved+rows>=70000};
}

// A dry-run decision only. Require three clean, ordered rounds after warmup.
// Check account usage again before issuing each one-use ticket in a real drill.
export function assessWindow(config,{enabledAt,now,rounds}){
  const workload=plan(config);
  if(!workload.fits)return "budget";
  if(!Number.isSafeInteger(enabledAt)||enabledAt<=0||!Number.isSafeInteger(now)||
      now-enabledAt<60000)return "warmup";
  if(!Array.isArray(rounds)||rounds.length<3)return "preflight";
  let last=enabledAt+59999;
  for(const r of rounds.slice(-3)){
    if(!Number.isSafeInteger(r?.at)||r.at<=last||r.at>now||now-r.at>15000||
       r.n!==9||r.bad!==0)return "preflight";
    last=r.at;
  }
  return "eligible-for-budget-recheck";
}

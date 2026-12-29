// One bounded verification on the retained batch-17 staging clone only.
// Independent of the general load runner, which must stay paused.
import {readFileSync} from "node:fs";
import {policy,queryAt} from "../d1-budget.mjs";
const clone="c3a271cc-a35e-4af0-adc8-d595a1e31025";
export function pilotCode(){
  const source=readFileSync(new URL("../../migrations/0027_launch_policy.sql",import.meta.url),"utf8");
  const trigger=name=>{
    const raw=source.split("CREATE TRIGGER launch_"+name+" ")[1].split("\nEND;")[0];
    return ("CREATE TRIGGER launch_"+name+" "+raw+"\nEND;").replace(/\b(launch_\w+|withdrawals)\b/g,
      key=>key==="launch_limit"||key==="launch_paused"?key:"b17v37_"+key);
  };
  const setup=[
    "CREATE TABLE b17v37_launch_usage(day INTEGER, buyer INTEGER, seller INTEGER, amount INTEGER)",
    "CREATE TABLE b17v37_withdrawals(applicant INTEGER, network TEXT, created INTEGER, amount INTEGER)",
    "CREATE VIEW b17v37_launch_current AS SELECT 'S2' stage,0 trc",
    "CREATE VIEW b17v37_launch_stops AS SELECT '' operation WHERE 0",
    "CREATE VIEW b17v37_launch_members AS SELECT 1 id",
    "CREATE VIEW b17v37_launch_exposure AS SELECT coalesce(sum(amount),0) total FROM b17v37_launch_usage",
    trigger("reserve"),trigger("withdraw")
  ];
  const order=i=>"INSERT INTO b17v37_launch_usage VALUES(unixepoch()/86400,"+(i%2?"1,"+(i+2):(i+2)+",1")+",500000000)";
  const cash="INSERT INTO b17v37_withdrawals VALUES(1,'BEP20',unixepoch(),500000000)";
  const config={clone,account:queryAt(0).variables.a,setup:[...setup,order(0),cash],
    wave:[order(1),order(2),order(3),cash,cash,cash],reserve:120,stop:policy.warn};
  if(!policy.remotePaused||config.reserve>policy.wave)throw Error("Unexpected drill policy");
  return "async()=>("+run.toString()+")("+JSON.stringify(config)+",cloudflare,accountId)";
}

async function run(c,api,account){
  if(account!==c.account||c.clone!=="c3a271cc-a35e-4af0-adc8-d595a1e31025")throw Error("Wrong target");
  const path="/accounts/"+account+"/d1/database/"+c.clone;
  const info=await api.request({method:"GET",path});
  if(info.result.name!=="jswb3-staging-b17-1798366551351")throw Error("Wrong database");
  const start=Date.now(),day=new Date(start).toISOString().slice(0,10);
  const analytics=await api.request({method:"POST",path:"/graphql",body:{query:
    'query($a:String!){viewer{accounts(filter:{accountTag:$a}){d1AnalyticsAdaptiveGroups(limit:1,filter:{datetime_geq:"'+day+'T00:00:00Z",datetime_lt:"'+new Date(start).toISOString()+'"}){sum{rowsWritten}}}}}',variables:{a:account}}});
  const used=analytics.data.viewer.accounts[0].d1AnalyticsAdaptiveGroups[0].sum.rowsWritten;
  if(analytics.errors?.length||!Number.isSafeInteger(used)||used<0||used+c.reserve>=c.stop)throw Error("Budget unavailable");
  let written=0;
  async function query(sql){
    if(Date.now()-start>55000||new Date().toISOString().slice(0,10)!==day||written+12>c.reserve)throw Error("Stopped");
    const res=await api.request({method:"POST",path:path+"/query",body:{sql}});
    const row=res.result[0],n=row.meta.rows_written;
    if(!Number.isSafeInteger(n)||n<0||n>10)throw Error("Unexpected usage");
    written+=n;
    return row.results;
  }
  // CREATE without IF NOT EXISTS is the persistent single winner lock across hosts.
  // A timeout burns the reservation. Never delete or reuse it to retry.
  await query("CREATE TABLE b17v37_wave AS SELECT unixepoch() started,120 reserved");
  for(const sql of c.setup) await query(sql);
  const outcomes=await Promise.all(c.wave.map(async sql=>{
    try{await query(sql);return "ok";}catch(e){if(String(e).includes("launch_limit"))return "limit";throw e;}
  }));
  const totals=await query("SELECT (SELECT sum(amount) FROM b17v37_launch_usage) orders,(SELECT sum(amount) FROM b17v37_withdrawals) withdrawals");
  return {used,written,outcomes,totals};
}

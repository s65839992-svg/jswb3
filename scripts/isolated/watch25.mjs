// Standalone staging monitor. No public fetch handler, credentials or outbound messages.
// Keep only transitions and six-hour samples. The isolated table caps total writes.
export const watchSchema="CREATE TABLE b17_watch25(at INTEGER PRIMARY KEY,state TEXT NOT NULL CHECK(state IN ('ok','unavailable','invalid')))";
export const watchSql=`INSERT INTO b17_watch25(at,state)
 SELECT ?1,?2 WHERE (SELECT count(*) FROM b17_watch25)<64
 AND NOT EXISTS(SELECT 1 FROM b17_watch25 WHERE at>=?1)
 AND NOT EXISTS(SELECT 1 FROM (SELECT * FROM b17_watch25 ORDER BY at DESC LIMIT 1)
   WHERE state=?2 AND at>?1-21600)
 ON CONFLICT DO NOTHING RETURNING at`;
export async function observe(service){
  try{
    const res=await service.fetch(new Request("https://jswb3-staging.bitmorgan.workers.dev/api/health",
      {method:"GET",redirect:"manual",signal:AbortSignal.timeout(8000)}));
    if(res.status!==200)return "unavailable";
    const data=await res.json();
    return data?.status==="ok"&&data.environment==="staging"&&data.schemaVersion==="1"&&
      data.accountsSchemaVersion==="2"?"ok":"invalid";
  }catch{return "unavailable";}
}
export default {
  async scheduled(event,env){
    const at=Math.floor(event.scheduledTime/1000);
    const start=Number(env.START);
    if(!Number.isSafeInteger(at)||!Number.isSafeInteger(start)||at<start||at>=start+604800)return;
    const state=await observe(env.TARGET);
    const saved=await env.DRILL.prepare(watchSql).bind(at,state).first();
    if(saved)console.log(JSON.stringify({at,state}));
    if(state!=="ok")throw Error("Staging health check failed");
  }
};

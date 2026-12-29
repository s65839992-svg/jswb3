// Temporary HTTPS sink for two fixed historical watch25 transitions. Never accepts free-form text.
export function sinkModule(key,expires){
  if(!/^[a-f0-9]{64}$/.test(key)||!Number.isSafeInteger(expires)||expires<=Date.now()||expires>Date.now()+300000)
    throw Error("Invalid bounds");
  return 'export default {fetch:(req,env)=>('+receive.toString()+')(req,env.DB,'+JSON.stringify(key)+','+expires+')};';
}
async function receive(req,db,key,expires){
  if(req.method!=="POST"||new URL(req.url).pathname!=="/receipt"||req.headers.get("X-Sample")!==key||
     Date.now()>=expires||!(Number(req.headers.get("content-length"))<=512))return new Response(null,{status:404});
  const event=await req.json();
  const id=event?.key;
  if(!/^staging-[a-f0-9-]{36}-[12]$/.test(id)||req.headers.get("Idempotency-Key")!==id||
    event.environment!=="staging"||event.name!=="watch_target"||
    !["unavailable","ok"].includes(event.health)||event.seen!==(event.health==="ok"?1798428420000:1798428120000)||
    !id.endsWith(event.health==="ok"?"-2":"-1"))return new Response(null,{status:400});
  // Unique status and key cap writes even across retries and concurrent invocations.
  const row=await db.prepare(`INSERT INTO b17_ack39(health,token,seen)
    SELECT ?1,?2,?3 FROM b17_ack39_budget
    WHERE reserved=40 AND started BETWEEN unixepoch()-105 AND unixepoch()
    AND started/86400=unixepoch()/86400 AND (?1='unavailable' OR EXISTS(
      SELECT 1 FROM b17_ack39 WHERE health='unavailable' AND seen<?3 AND substr(token,1,length(token)-1)=substr(?2,1,length(?2)-1)))
    ON CONFLICT DO NOTHING RETURNING token`).bind(event.health,id,event.seen).first();
  const receipt=row??await db.prepare("SELECT token FROM b17_ack39 WHERE health=? AND token=? AND seen=?").bind(event.health,id,event.seen).first();
  return receipt?Response.json({ack:receipt.token}):new Response(null,{status:409});
}

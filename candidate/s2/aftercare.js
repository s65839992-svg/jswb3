import {supportStage} from "./continuity.js";
import {sessionId,requireCondition as ensure,uid} from "../../apps/worker/auth/http.js";
import {confirmDelivery,deliver,dispute} from "../../apps/orders/fulfillment.js";

export async function service(ctx){
  const {db,request,url}=ctx;
  ensure(request.method==="POST"&&request.headers.get("Origin")===url.origin,403,"origin");
  ensure(request.headers.get("Content-Type")?.split(";")[0]==="application/json",415,"json");
  ensure(request.body,400,"invalid");
  let size=0,parts=[];
  for await(const item of request.body){
    size+=item.byteLength;
    ensure(size<=8192,413,"large");
    parts.push(item);
  }
  let data;
  try{data=JSON.parse(await new Blob(parts).text());}catch{ensure(false,400,"invalid");}
  const actor=await sessionId(ctx,"user");
  ensure(actor,401,"login_required");
  ensure(data?.expectedUser===uid(actor),409,"user_changed");
  const {id,cycle,action,reason}=data;
  ensure(typeof id==="string"&&/^[1-9]\d{0,14}$/.test(id)&&Number.isSafeInteger(cycle)&&cycle>=0,400,"invalid");
  // Existing paid orders retain aftercare if a party leaves the roster.
  ensure(await db.prepare(`SELECT 1 FROM orders WHERE id=?2 AND state='paid' AND ?1 IN (buyer,seller)
    AND EXISTS(SELECT 1 FROM users WHERE id=?1 AND frozen=0)
    AND ${["refund","complaint"].includes(action)?supportStage:"EXISTS(SELECT 1 FROM launch_current WHERE stage='S2')"}`).bind(actor,Number(id)).first(),403,"forbidden");
  if(action==="deliver")return deliver(ctx,{id,cycle,proof:reason});
  if(action==="confirm")return confirmDelivery(ctx,{id,cycle});
  ensure(["refund","complaint"].includes(action),400,"action");
  // Only synthetic contact aliases are used in this rehearsal.
  return dispute(ctx,{id,cycle,batch:data.batch,count:data.count,kind:action,reason,buyerType:"Telegram",sellerType:"Telegram",
    buyerContact:"fixture-buyer",sellerContact:"fixture-seller"});
}

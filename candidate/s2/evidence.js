import {supportStage} from "./continuity.js";
import {upload,picture} from "../../apps/orders/fulfillment.js";
import {sessionId,uid,requireCondition as check} from "../../apps/worker/auth/http.js";

async function decode(ctx,bytes){
  check(ctx.images,503,"decoder_unavailable");
  const result=await ctx.images.fetch(ctx.url.origin,{method:"POST",body:bytes});
  check(result.status===204,422,"invalid_image");
}
async function hash(bytes){
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
}
export async function attach(ctx){
  const {db,request,url}=ctx;
  check(request.method==="POST"&&request.headers.get("Origin")===url.origin,403,"origin");
  const buyer=await sessionId(ctx,"user");
  check(buyer&&request.headers.get("X-User")===uid(buyer),403,"actor");
  const {batch,slot,id,cycle}=Object.fromEntries(url.searchParams);
  check([...url.searchParams].length===4&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(batch)
    &&/^\d$/.test(slot)&&/^\d{1,8}$/.test(cycle)&&/^[1-9]\d{0,14}$/.test(id),400,"invalid");
  check(await db.prepare(`SELECT 1 WHERE ${supportStage}`).bind(buyer).first(),403,"stage");
  const size=Number(request.headers.get("Content-Length"));
  check(size>0&&size<=5242880,413,"size");
  const copy=request.clone();
  // The shared uploader first rate limits, then emits a single atomic chunk batch.
  let uploading=false;
  const scoped={prepare:q=>{
    if(q.startsWith("INSERT INTO evidence("))uploading=true;
    return db.prepare(q);
  },batch:async rows=>{
    if(!uploading)return db.batch(rows);
    const bytes=await copy.arrayBuffer();
    await decode(ctx,bytes);
    return db.batch([...rows,db.prepare("INSERT INTO s2_seals(batch,slot,order_id,buyer,cycle,bytes,hash) VALUES(?,?,?,?,?,?,?)")
      .bind(batch,Number(slot),Number(id),buyer,Number(cycle),size,await hash(bytes))]);
  }};
  return upload({...ctx,db:scoped});
}
export async function inspect(ctx,actor){
  const {caseId,slot}=Object.fromEntries(ctx.url.searchParams);
  check(/^[1-9]\d{0,14}$/.test(caseId)&&/^\d$/.test(slot),400,"invalid");
  const response=await picture(ctx,Number(caseId),Number(slot));
  const seal=await ctx.db.prepare("SELECT hash,bytes FROM s2_seals s JOIN disputes d ON d.upload_batch=s.batch AND s.order_id=d.order_id AND s.cycle=d.cycle WHERE d.id=? AND s.slot=?")
    .bind(Number(caseId),Number(slot)).first();
  const bytes=await response.arrayBuffer();
  const log=outcome=>ctx.db.prepare("INSERT INTO s2_access(case_id,slot,actor,outcome) VALUES(?,?,?,?)").bind(Number(caseId),Number(slot),actor,outcome).run();
  try{
    check(seal&&seal.bytes===bytes.byteLength&&seal.hash===await hash(bytes),409,"integrity");
    await decode(ctx,bytes);
  }catch(error){await log("blocked");throw error;}
  await log("verified");
  const headers=new Headers(response.headers);
  headers.set("X-Evidence-SHA256",seal.hash);
  return new Response(bytes,{headers});
}

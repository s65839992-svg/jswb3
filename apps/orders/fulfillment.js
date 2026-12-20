import { Buffer } from "node:buffer";
import { HttpError,clean,json,limit,requireCondition } from "../worker/auth/http.js";
import { currentUser } from "../worker/auth/users.js";
import { requireAdmin } from "../worker/auth/admin.js";
import { listingId } from "../listings/service.js";

async function actor(context) {
  const user=await currentUser(context);
  requireCondition(user,401,"login_required");
  return user.id;
}
function required(value,max=200) {
  const text=clean(value,max);
  requireCondition(text,400,"invalid");
  return text;
}
function cycle(body){
  const value=String(body.cycle??0);
  requireCondition(/^(0|[1-9][0-9]{0,9})$/.test(value),400,"invalid");
  return Number(value);
}
function done(row,id) {
  requireCondition(row,409,"match_state");
  return json({ok:true,destination:"/orders/"+id});
}

export async function deliver(context,body) {
  const seller=await actor(context), id=listingId(body.id);
  return done(await context.db.prepare(`
    INSERT INTO deliveries SELECT id,?,unixepoch(),unixepoch()+86400 FROM fulfillment
    WHERE id=? AND seller=? AND cycle=? AND state='paid' AND submitted IS NULL AND hold IS NULL AND result IS NULL
    RETURNING order_id`).bind(required(body.proof,1200),id,seller,cycle(body)).first(),id);
}

const release = `INSERT INTO settlements
  SELECT id,?,unixepoch(),seller,net,payable_amount-net FROM fulfillment
  WHERE state='paid' AND submitted IS NOT NULL AND result IS NULL AND hold IS NULL`;
export async function confirmDelivery(context,body) {
  const buyer=await actor(context), id=listingId(body.id);
  return done(await context.db.prepare(release+" AND id=? AND buyer=? AND cycle=? AND review_until>unixepoch() RETURNING order_id")
    .bind("confirmed",id,buyer,cycle(body)).first(),id);
}
export async function settleDue(db) {
  await db.prepare(release+" AND review_until<=unixepoch() ORDER BY review_until LIMIT 100").bind("timeout").run();
  await db.prepare("DELETE FROM evidence WHERE case_id IS NULL AND created<unixepoch()-3600").run();
}

// Evaluate the time window and hold within the same SQL statement that opens the case.
const eligible = `SELECT id,cycle,CASE
  WHEN result IN ('confirmed','timeout') AND posted+warranty_seconds>unixepoch() THEN 'warranty'
  WHEN result IS NULL AND submitted IS NOT NULL AND review_until>unixepoch() THEN 'review'
  WHEN result IS NULL AND submitted IS NULL AND due<=unixepoch() THEN 'overdue'
  END AS stage FROM fulfillment WHERE id=?1 AND buyer=?2 AND state='paid' AND hold IS NULL`;
const available = `SELECT * FROM (${eligible}) e WHERE stage IS NOT NULL AND NOT EXISTS
  (SELECT 1 FROM disputes WHERE order_id=e.id AND phase=e.stage AND cycle=e.cycle)`;

export async function dispute(context,body) {
  const buyer=await actor(context), id=listingId(body.id);
  requireCondition(["refund","complaint"].includes(body.kind),400,"invalid");
  const contact=side=>{
    const value=required(body[side+"Contact"]);
    if(body.kind!=="complaint") return value;
    const type=body[side+"Type"];
    requireCondition(["Telegram","WhatsApp","Wechat","QQ"].includes(type),400,"invalid");
    return type+" · "+value;
  };
  const batch=body.batch||"", count=body.count??0;
  requireCondition(Number.isInteger(count)&&count>=0&&count<=10&&
    (count===0?batch==="":/^[a-f0-9-]{36}$/.test(batch)),400,"invalid");
  const db=context.db;
  const opened=await db.prepare(`INSERT INTO disputes(order_id,phase,kind,reason,buyer_contact,seller_contact,upload_batch,opened,cycle)
      SELECT id,stage,?3,?4,?5,?6,nullif(?7,''),unixepoch(),cycle FROM (${available})
      WHERE cycle=?9 AND (stage!='warranty' OR ?3='complaint') AND
      (SELECT count(DISTINCT slot) FROM evidence WHERE order_id=?1 AND batch=?7 AND case_id IS NULL)=?8
      RETURNING id`).bind(id,buyer,body.kind,required(body.reason,1200),contact("buyer"),contact("seller"),batch,count,cycle(body)).first();
  return done(opened,id);
}

export async function decide(context,body) {
  const admin=await requireAdmin(context,"disputes.manage");
  const row=await context.db.prepare(`UPDATE disputes SET decision=?1,note=?2,admin_id=?3,decided=unixepoch()
    WHERE id=?4 AND decision IS NULL AND
      ((phase='warranty' AND ?1='handled') OR
       (phase!='warranty' AND (?1 IN ('refund','reject') OR (phase='review' AND ?1='redeliver')) AND NOT EXISTS
         (SELECT 1 FROM settlements WHERE order_id=disputes.order_id)))
    RETURNING id`).bind(required(body.decision),required(body.note,800),admin.id,listingId(body.id)).first();
  requireCondition(row,409,"conflict");
  return json({ok:true,destination:"/admin/disputes"});
}

// One image per request. Keep each D1 value below the row limit.
export async function upload(context) {
  const {request,url,db}=context;
  requireCondition(request.headers.get("Origin")===url.origin,403,"origin");
  const buyer=await actor(context), id=listingId(url.searchParams.get("id"));
  const batch=url.searchParams.get("batch"), slot=url.searchParams.get("slot");
  const size=Number(request.headers.get("Content-Length"));
  requireCondition(/^[a-f0-9-]{36}$/.test(batch)&&/^\d$/.test(slot)&&size>0&&size<=5242880,400,"invalid");
  requireCondition(await db.prepare(available).bind(id,buyer).first(),409,"match_state");
  await limit(context,"case-upload",buyer,30,3600);
  const bytes=new Uint8Array(await request.arrayBuffer());
  const header=bytes.slice(0,12).join(",");
  const mime=header.startsWith("137,80,78,71,13,10,26,10,")?"image/png":
    header.startsWith("255,216,255,")?"image/jpeg":
    header.startsWith("82,73,70,70,")&&header.endsWith(",87,69,66,80")?"image/webp":null;
  requireCondition(mime&&bytes.length===size,400,"invalid");
  const parts=[];
  for(let i=0;i<size;i+=524288) {
    parts.push(db.prepare(`INSERT INTO evidence(batch,slot,part,order_id,created,mime,data)
      VALUES (?,?,?,?,unixepoch(),?,?)`).bind(batch,Number(slot),parts.length,id,mime,
      Buffer.from(bytes.subarray(i,i+524288)).toString("base64")));
  }
  // Keep the entire upload atomic. Ignoring individual conflicts could splice two files.
  try {
    await db.batch(parts);
  } catch (error) {
    if (/UNIQUE constraint failed: evidence\.batch, evidence\.slot, evidence\.part/.test(error.message)) {
      throw new HttpError(409,"conflict");
    }
    throw error;
  }
  return json({ok:true});
}

export async function picture(context,caseId,slot) {
  await requireAdmin(context,"disputes.manage");
  const {results}=await context.db.prepare("SELECT mime,data FROM evidence WHERE case_id=? AND slot=? ORDER BY part")
    .bind(caseId,slot).all();
  requireCondition(results.length,404,"not_found");
  return new Response(new Blob(results.map(x=>Buffer.from(x.data,"base64"))),{headers:{
    "Content-Type":results[0].mime,"Cache-Control":"private, no-store",
    "X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox"
  }});
}

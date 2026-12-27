import { candidates,stagingHost,sampleTitle } from "../orders/staging.js";
import { checkFinanceActor } from "../worker/auth/admin.js";
import { configurations,verifyIncoming } from "../orders/chain.js";
import { requireAdmin } from "../worker/auth/admin.js";
import { json, requireCondition, now } from "../worker/auth/http.js";
import { escape, words, form, input, hidden, submit } from "../ui/layout.js";
import { stamp, pageNumber, pager } from "../orders/views.js";
import { choices } from "../listings/schema.js";

async function commit({db},admin,statement,action,target) {
  const [,result]=await db.batch([statement,db.prepare(
    "INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username) SELECT ?,?,?,?,? WHERE changes()=1")
    .bind(now(),action,target,admin.id,admin.username),
    ...(action==="support.save"?[db.prepare("UPDATE app_metadata SET value='1' WHERE key='support_configured' AND changes()=1")]:[])]);
  requireCondition(result.meta.changes===1,409,"conflict");
  return json({ok:true});
}

export async function review(context,body) {
  const admin=await requireAdmin(context,"payments.review");
  const {network,tx,index,note}=body;
  requireCondition([network,tx,index,note].every(v=>typeof v==="string"&&v.trim()&&v.length<=500),400,"invalid");
  const statement=context.db.prepare(`INSERT OR IGNORE INTO payment_reviews
    SELECT network,tx,event_index,?,unixepoch(),? FROM chain_events
    WHERE network=? AND tx=? AND event_index=? AND status NOT IN ('credited','pending')
      AND NOT EXISTS(SELECT 1 FROM deposit_actions d WHERE d.network=chain_events.network AND d.refund_tx=chain_events.tx)
      AND NOT EXISTS(SELECT 1 FROM payout_links l WHERE l.network=chain_events.network AND l.tx=chain_events.tx)`)
    .bind(admin.id,note.trim(),network,tx,index);
  return commit(context,admin,statement,"payment.review",[network,tx,index].join("/"));
}

const fields={
  support:Object.fromEntries(["qq","wechat","email","telegram","whatsapp"].map(key=>[key,choices("","channel")[key]])),
  word:{word:["敏感词","Restricted word"]},
  link:{name:["名称","Label"],url:["网址","URL"]}
};
const titles={support:["平台客服","Support"],word:["敏感词","Restricted words"],link:["友情链接","Partner links"]};
export async function save(context,body) {
  const admin=await requireAdmin(context,"settings.manage");
  const {kind,action}=body;
  const id=Number(body.id);
  requireCondition(Object.hasOwn(fields,kind)&&Number.isSafeInteger(id)&&id>=0&&["save","delete"].includes(action),400,"invalid");
  const {db}=context;
  let statement;
  if(action==="delete") statement=db.prepare("DELETE FROM operations WHERE id=? AND kind=?").bind(id,kind);
  else {
    const data={};
    for(const key of Object.keys(fields[kind])){
      const value=body[key];
      requireCondition(typeof value==="string"&&value.length<=200&&(kind==="support"||value.trim()),400,"invalid");
      data[key]=value.trim();
    }
    requireCondition(Object.values(data).some(Boolean),400,"invalid");
    if(kind==="link"){
      requireCondition(URL.canParse(data.url),400,"invalid");
      const url=new URL(data.url);
      requireCondition(url.protocol==="https:"&&!url.username&&!url.password,400,"invalid");
      data.url=url.href;
    }
    const payload=JSON.stringify(data);
    statement=id?db.prepare("UPDATE OR IGNORE operations SET payload=?,updated=unixepoch() WHERE id=? AND kind=?").bind(payload,id,kind):
      db.prepare("INSERT OR IGNORE INTO operations(kind,payload,updated) VALUES(?,?,unixepoch())").bind(kind,payload);
  }
  return commit(context,admin,statement,kind+"."+action,id?String(id):"new");
}

export async function settings({db,url}) {
  if(url.pathname==="/admin/words" || url.searchParams.get("kind")==="word") {
    const title=["敏感词管理","Restricted words"];
    return {title,heading:title,content:await configPanel(db,url,"word")};
  }
  const title=["客服与站点链接","Support and partner links"];
  const panels=await Promise.all(["support","link"].map(kind=>configPanel(db,url,kind)));
  return {title,heading:title,content:'<div class="desk">'+panels.join("")+'</div>'};
}

async function configPanel(db,url,kind) {
  const paging=new URL(url);
  if(kind!=="word" && paging.searchParams.get("kind")!==kind) paging.searchParams.delete("page");
  paging.searchParams.set("kind",kind);
  const {total}=await db.prepare("SELECT count(*) total FROM operations WHERE kind=?").bind(kind).first();
  const n=Math.min(pageNumber(paging),Math.max(1,Math.ceil(total/10)));
  const {results}=await db.prepare("SELECT * FROM operations WHERE kind=? ORDER BY updated DESC,id DESC LIMIT 10 OFFSET ?").bind(kind,(n-1)*10).all();
  const editor=(id,data={})=>{
    const base=hidden("kind",kind)+hidden("id",id);
    return form("/api/admin/settings",base+hidden("action","save")+Object.entries(fields[kind]).map(([k,label])=>
      input(k,label,["url","email"].includes(k)?k:"text",{optional:kind==="support",value:data[k]})).join("")+
      (kind==="support"?submit("保存客服配置","Save support"):submit("保存","Save")),"data-refresh")+
      (id?form("/api/admin/settings",base+hidden("action","delete")+submit("删除","Delete"),"data-refresh"):"");
  };
  const list=results.map((row,i)=>{
    const data=JSON.parse(row.payload);
    const label=kind==="word"?escape(data.word):kind==="link"?escape(data.name):words(...titles.support)+" "+((n-1)*10+i+1);
    return '<details class="entry"><summary>'+label+'</summary><small>'+stamp(row.updated)+'</small>'+editor(row.id,data)+'</details>';
  }).join("");
  const records='<section><h2>'+words(...(kind==="word"?["词条","Entries"]:titles[kind]))+'</h2>'+
    (list||words("暂无配置","No entries"))+pager(paging,n,total,10)+'</section>';
  if(kind==="word") return '<div class="desk">'+records+'<section><h2>'+words("维护词条","Add a word")+'</h2>'+editor(0)+'</section></div>';
  return '<div>'+records+'<section><details open><summary>'+words(...(kind==="support"?["新增客服","Add support"]:["新增链接","Add link"]))+'</summary>'+editor(0)+'</details></section></div>';
}

export async function configured(db,kind,legacy) {
  if(kind==="support"&&legacy&&(await db.prepare("SELECT value FROM app_metadata WHERE key='support_configured'").first())?.value==="0") return legacy;
  const {results}=await db.prepare("SELECT payload FROM operations WHERE kind=? ORDER BY updated DESC,id DESC").bind(kind).all();
  return results.map(row=>JSON.parse(row.payload));
}

export async function armCorrection(context,body) {
  requireCondition(stagingHost(context.url),404,"not_found");
  const admin=await requireAdmin(context,"payments.correct");
  checkFinanceActor(admin,body);
  const config=configurations(context.env).find(c=>c.network==="BEP20" && c.manual);
  const id=Number(body.id);
  requireCondition(config && Number.isSafeInteger(id) && id>0 && body.confirm===sampleTitle,400,"invalid");
  const statement=context.db.prepare(`INSERT OR IGNORE INTO staging_corrections
    SELECT id,?2,unixepoch(),payable_amount,price_version FROM repriceable o
    WHERE id=?1 AND state='pay' AND network='BEP20' AND token=?3 AND address=?4
      AND json_extract(terms,'$.kind')='sell-account' AND json_extract(terms,'$.title')=?5
      AND created_at>=unixepoch()-3600 AND deadline>unixepoch()+300
      AND price_version=0 AND payable_amount=?6 AND match_id IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM staging_corrections s JOIN orders p ON p.id=s.order_id WHERE p.state='pay')`)
    .bind(id,admin.id,config.token,config.address,sampleTitle,Number(body.micros));
  return commit(context,admin,statement,"correction.arm","#"+id);
}

export async function correct(context,body) {
  const admin=await requireAdmin(context,"payments.correct");
  const {network,tx,index,target,action,proof}=body;
  requireCondition([network,tx,index].every(v=>typeof v==="string"&&v.length>0&&v.length<=100)&&
    Number.isSafeInteger(Number(target))&&Number(target)>0&&["request","approve"].includes(action),400,"invalid");
  const args=[network,tx,index,Number(target),admin.id];
  const {db}=context;
  const request=action==="request";
  if(request) requireCondition(typeof proof==="string"&&proof.trim().length>0&&proof.length<=500,400,"invalid");
  const source=` FROM ${candidates(context.url)} a JOIN chain_events e USING(network,tx,event_index)
    WHERE a.network=?1 AND a.tx=?2 AND a.event_index=?3 AND a.target=?4`;
  const event=await db.prepare("SELECT e.*"+source+`
    AND (SELECT count(*) FROM payment_corrections c WHERE c.network=?1 AND c.tx=?2 AND c.event_index=?3
      AND c.target=?4 AND c.approved IS NULL)=?5`).bind(...args.slice(0,4),request?0:1).first();
  requireCondition(event,409,"conflict");
  let valid;
  try { valid=await verifyIncoming(context.env,event,event.status==="manual"); }
  catch { requireCondition(false,503,"correction_rpc"); }
  requireCondition(valid,409,"correction_evidence");
  requireCondition((await requireAdmin(context,"payments.correct")).id===admin.id,403,"forbidden");
  // Bind the live evidence to the atomic write, not just the preflight query.
  const eligible=source+`
    AND e.block_height=?6 AND e.block_time=?7 AND e.amount=?8 AND e.decimals=?9
    AND e.token=?10 AND e.address=?11 AND e.final_micros=?12 AND e.status=?13
    AND EXISTS(SELECT 1 FROM admins u JOIN admin_roles r ON r.id=u.role_id
      WHERE u.id=?5 AND u.enabled=1 AND r.id=1 AND EXISTS(
        SELECT 1 FROM json_each(r.permissions) WHERE value='payments.correct'))`;
  args.push(event.block_height,event.block_time,event.amount,event.decimals,event.token,event.address,event.final_micros,event.status);
  const statement=request?
    db.prepare(`INSERT OR IGNORE INTO payment_corrections
      SELECT a.network,a.tx,a.event_index,a.target,a.status,?14,?5,unixepoch(),NULL,NULL`+eligible).bind(...args,proof.trim()):
    db.prepare(`UPDATE payment_corrections SET approved=unixepoch(),approver=?5
      WHERE network=?1 AND tx=?2 AND event_index=?3 AND target=?4 AND approved IS NULL
      AND EXISTS(SELECT 1`+eligible+" AND a.status=payment_corrections.original_status)").bind(...args);
  return commit(context,admin,statement,"correction."+action,[network,tx,index,target].join("/"));
}

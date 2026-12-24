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

export async function correct(context,body) {
  const admin=await requireAdmin(context,"payments.correct");
  const {network,tx,index,target,action,proof}=body;
  requireCondition([network,tx,index].every(v=>typeof v==="string"&&v.length>0&&v.length<=100)&&
    Number.isSafeInteger(Number(target))&&Number(target)>0&&["request","approve"].includes(action),400,"invalid");
  const args=[network,tx,index,Number(target),admin.id];
  const eligible=" FROM correctable WHERE network=?1 AND tx=?2 AND event_index=?3 AND target=?4 AND NOT EXISTS(SELECT 1 FROM payout_links l WHERE l.network=?1 AND l.tx=?2)";
  const {db}=context;
  let statement;
  if(action==="request"){
    requireCondition(typeof proof==="string"&&proof.trim().length>0&&proof.length<=500,400,"invalid");
    statement=db.prepare(`INSERT OR IGNORE INTO payment_corrections
      SELECT network,tx,event_index,target,status,?6,?5,unixepoch(),NULL,NULL`+eligible).bind(...args,proof.trim());
  } else {
    statement=db.prepare(`UPDATE payment_corrections SET approved=unixepoch(),approver=?5
      WHERE network=?1 AND tx=?2 AND event_index=?3 AND target=?4 AND approved IS NULL
      AND EXISTS(SELECT 1`+eligible+" AND status=payment_corrections.original_status)").bind(...args);
  }
  return commit(context,admin,statement,"correction."+action,[network,tx,index,target].join("/"));
}

// Separate from the live registration build. No enrollment or generic administrative APIs.
import {adminIdentity} from "./admin-access.mjs";
import {adminLogin,currentAdmin,adminLogout} from "../apps/worker/auth/admin.js";
import {readBody,json,sessionDigest,HttpError} from "../apps/worker/auth/http.js";
import client from "./review-client.js?raw";
const deny=()=>new Response(null,{status:403,headers:{"Cache-Control":"no-store"}});
async function serve(request,env){
  const who=await adminIdentity(request,env);
  if(!who||env.ENROLLMENT!=="closed"||!env.ADMIN_TOTP_KEY)return deny();
  const url=new URL(request.url),db=env.DB,c={request,env,url,db};
  const stage=await db.prepare(`SELECT stage,revision,
    EXISTS(SELECT 1 FROM sqlite_schema WHERE type='trigger' AND name='production_s0_lock') AS locked FROM launch_current
    WHERE stage IN ('S0','S1') AND members='[]' AND trc=0
    AND EXISTS(SELECT 1 FROM app_metadata WHERE key='environment' AND value='production')
    AND EXISTS(SELECT 1 FROM admin_roles WHERE id=3 AND name='Production launch reviewer' AND permissions='["launch.review"]')
    AND ((locked=1 AND stage='S0' AND revision=0)
      OR (locked=0 AND EXISTS(SELECT 1 FROM sqlite_schema WHERE type='trigger' AND name='production_review_guard')))`).first();
  if(!stage)return deny();
  const username="production_"+who,owner=who==="owner",actor=await currentAdmin(c);
  const signed=actor?.username===username&&actor.role_id===(owner?1:3);
  const headers={"Cache-Control":"no-store","X-Robots-Tag":"noindex","Content-Security-Policy":"default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
  if(request.method==="GET"){
    if(url.pathname==="/client.js")return new Response(client,{headers:{...headers,"Content-Type":"text/javascript"}});
    if(url.pathname==="/")return new Response(`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>JSwb3 阶段审批</title><h1>JSwb3 阶段审批</h1><main data-role="${signed?who:"login"}"></main><p role="status"></p><script src="/client.js"></script></html>`,{headers:{...headers,"Content-Type":"text/html;charset=utf-8"}});
    if(url.pathname!=="/state"||!signed)return deny();
    const pending=await db.prepare("SELECT id,stage,reason,requested FROM launch_waiting WHERE base=? AND action='configure' AND stage IN ('S0','S1') AND members='[]' AND trc=0").bind(stage.revision).first();
    return json({...stage,pending});
  }
  if(request.method!=="POST")return deny();
  const body=await readBody(request,url);
  if(url.pathname==="/login")return adminLogin(c,{username,password:body.password,code:body.code});
  if(url.pathname==="/logout")return adminLogout(c);
  if(stage.locked||!signed||stage.revision!==body.revision||typeof body.reason!=="string"||!body.reason.trim()||body.reason.length>200)return deny();
  const target=stage.stage==="S0"?"S1":"S0";
  if(body.target!==target||target==="S1"&&(env.S1_PUBLIC!=="true"||Date.now()<Date.parse("2026-12-30T00:00:00+08:00")||Date.now()>=Date.parse("2026-12-31T00:00:00+08:00")))return deny();
  const digest=await sessionDigest(request,"admin");
  const alive=`JOIN admins a ON a.id=?1 AND a.enabled=1 AND a.role_id=?2 JOIN sessions s ON s.actor=a.id AND s.digest=?3 AND s.kind='admin' AND s.expires_at>unixepoch()`;
  const args=[actor.id,actor.role_id,digest,stage.revision,target,body.reason.trim()];
  let result;
  if(owner&&url.pathname==="/apply"){
    result=await db.prepare(`INSERT INTO launch_requests(base,applicant,action,reason,stage,members,trc,stopped)
      SELECT p.revision,a.id,'configure',?6,?5,'[]',0,p.stopped FROM launch_current p ${alive}
      WHERE p.revision=?4 AND NOT EXISTS(SELECT 1 FROM launch_waiting)`).bind(...args).run();
  }else if(!owner&&url.pathname==="/decide"&&Number.isSafeInteger(body.id)&&["approve","reject"].includes(body.verdict)){
    result=await db.prepare(`INSERT INTO launch_decisions(request_id,reviewer,verdict,note)
      SELECT r.id,a.id,?8,?6 FROM launch_waiting r ${alive} JOIN launch_current p ON p.revision=r.base
      WHERE r.base=?4 AND r.stage=?5 AND r.action='configure' AND r.members='[]' AND r.trc=0
      AND r.stopped=p.stopped AND r.id=?7 AND r.applicant<>a.id`).bind(...args,body.id,body.verdict).run();
  }else return deny();
  return result.meta.changes?json({ok:true}):json({error:"changed"},409);
}
export default {async fetch(request,env){try{return await serve(request,env)}catch(e){return e instanceof HttpError?json({error:e.message},e.status):json({error:"closed"},503)}}};

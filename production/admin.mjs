import {adminIdentity} from "./admin-access.mjs";
import {adminLogin,currentAdmin,adminLogout} from "../apps/worker/auth/admin.js";
import {cookie,cookieValue,readBody,json,limit,requireCondition,HttpError,now} from "../apps/worker/auth/http.js";
import {randomToken,digest,hashPassword,validPassword,newTotpSecret,totpStep,encryptTotp,decryptTotp} from "../apps/worker/auth/crypto.js";
import client from "./admin-client.js?raw";
const pending="__Host-jswb3enroll";
const denied=()=>new Response(null,{status:403,headers:{"Cache-Control":"no-store"}});
async function serve(request,env){
  const url=new URL(request.url);
  if(url.origin!=="https://admin.jswb3.dev")return new Response(null,{status:503,headers:{"Cache-Control":"no-store"}});
  const who=await adminIdentity(request,env);
  if(!who||!env.ADMIN_TOTP_KEY)return denied();
  const db=env.DB,c={request,env,db,url};
  const role=who==="owner"?1:3,name="production_"+who;
  const state=await db.prepare(`SELECT stage FROM launch_current WHERE stage='S0' AND revision=0
    AND EXISTS(SELECT 1 FROM sqlite_schema WHERE name='production_s0_lock' AND type='trigger')
    AND EXISTS(SELECT 1 FROM app_metadata WHERE key='environment' AND value='production')
    AND EXISTS(SELECT 1 FROM admin_roles WHERE id=3 AND name='Production launch reviewer' AND permissions='["launch.review"]')`).first();
  if(!state)return denied();
  const existing=await db.prepare("SELECT id,enabled,role_id FROM admins WHERE username=?").bind(name).first();
  if(existing&&(!existing.enabled||existing.role_id!==role))return denied();
  const actor=await currentAdmin(c);
  const signed=actor&&actor.id===existing?.id&&actor.username===name&&actor.role_id===role;
  if(request.method==="GET"&&url.pathname==="/"){
    const mode=signed?"signed":existing?"login":"setup";
    const html=`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>JSwb3 生产后台</title><style>body{max-width:32rem;margin:8vh auto;padding:1rem;font:17px/1.7 system-ui;color:#193455}input,button{font:inherit;display:block;margin:1rem 0;padding:.5rem}button{background:#174bad;color:white;border:0;border-radius:.45rem}code{overflow-wrap:anywhere}</style><h1>JSwb3 生产后台</h1><p>生产 S0 · 公众入口关闭</p><h2>${role===1?"超级管理员":"阶段复核人"}</h2><main data-mode="${mode}"></main><p role="status"></p><script src="/client.js"></script></html>`;
    return new Response(html,{headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex"}});
  }
  if(request.method==="GET"&&url.pathname==="/client.js")return new Response(client,{headers:{"Content-Type":"text/javascript","Cache-Control":"no-store"}});
  if(request.method!=="POST")return denied();
  const body=await readBody(request,url);
  if(url.pathname==="/logout")return adminLogout(c);
  if(url.pathname==="/login"&&existing)return adminLogin(c,{username:name,password:body.password,code:body.code});
  if(existing||env.ENROLLMENT!=="open")return denied();
  if(url.pathname==="/setup"){
    requireCondition(validPassword(body.password),400,"password_length");
    await limit(c,"setup",name,4,900);
    const key=randomToken(),secret=newTotpSecret();
    await db.batch([db.prepare("DELETE FROM admin_enrollments WHERE username=?").bind(name),
      db.prepare("INSERT INTO admin_enrollments VALUES (?,NULL,?,?,?,?,unixepoch()+600)").bind(await digest(key),name,await hashPassword(body.password),await encryptTotp(env.ADMIN_TOTP_KEY,secret,name),role)]);
    return json({secret},200,{"Set-Cookie":cookie(url,pending,key,600,"/")});
  }
  if(url.pathname!=="/confirm")return denied();
  await limit(c,"confirm",name,6,600);
  const key=await digest(cookieValue(request,pending)||"");
  const row=await db.prepare("SELECT totp_ciphertext FROM admin_enrollments WHERE digest=? AND username=? AND role_id=? AND expires_at>unixepoch()").bind(key,name,role).first();
  if(!row)return denied();
  const step=await totpStep(await decryptTotp(env.ADMIN_TOTP_KEY,row.totp_ciphertext,name),String(body.code),now());
  requireCondition(step!==null,401,"credentials");
  const [res]=await db.batch([
    db.prepare(`INSERT INTO admins(username,password_hash,totp_ciphertext,last_totp_step,role_id,created_at)
      SELECT username,password_hash,totp_ciphertext,?,role_id,unixepoch() FROM admin_enrollments
      WHERE digest=? AND username=? AND role_id=? AND expires_at>unixepoch() AND NOT EXISTS(SELECT 1 FROM admins WHERE role_id=?)`).bind(step,key,name,role,role),
    db.prepare("INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username) SELECT unixepoch(),'admin.create',username,id,username FROM admins WHERE username=? AND changes()=1").bind(name),
    db.prepare("DELETE FROM admin_enrollments WHERE digest=?").bind(key)]);
  requireCondition(res.meta.changes===1,409,"conflict");
  return json({ok:true},200,{"Set-Cookie":cookie(url,pending,"",0,"/")});
}
export default {async fetch(request,env){
  try{return await serve(request,env)}catch(e){return e instanceof HttpError?json({error:e.message},e.status):new Response(null,{status:503,headers:{"Cache-Control":"no-store"}})}
}};

import {sessionId,sessionDigest,uid,readBody,json,redirect,requireCondition as ensure} from "../../apps/worker/auth/http.js";
import {escape} from "../../apps/ui/markup.js";

export async function terms(ctx){
  const {request,db,url}=ctx;
  const id=await sessionId(ctx,"user");
  ensure(id,401,"login");
  const locale=url.searchParams.get("lang")==="en"?"en":"zh";
  const t=(zh,en)=>locale==="en"?en:zh;
  const current=await db.prepare(`SELECT t.*,c.state,c.revision FROM s2_terms t JOIN s2_consent_state c ON c.version=t.version
    JOIN launch_current l ON l.stage='S2' WHERE c.id=?1`).bind(id).first();
  ensure(current,403,"ineligible");
  const step={new:"accept",active:"withdraw",blocked:"apply",pending:"withdraw"}[current.state];
  const label=step==="withdraw"?t("撤回同意并暂停资金资格","Withdraw consent and pause eligibility"):
    step==="apply"?t("重新同意并申请资格复核","Accept again and request review"):t("我已阅读并同意本版本","I accept this version");
  if(request.method==="GET"){
    const title=t("模拟资金协议","Simulated funds agreement");
    const token=await sessionDigest(request,"user");
    const nonce=await crypto.subtle.digest("SHA-256",new TextEncoder().encode([token,current.version,locale,current.revision,step].join(":")));
    const key=Array.from(new Uint8Array(nonce)).join("-");
    return new Response(`<!doctype html><html lang="${locale}"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      <title>${title}</title><style>main{max-width:40rem;margin:4vh auto;padding:20px;font:17px/1.7 system-ui;overflow-wrap:anywhere}button{padding:12px}</style>
      <main><a href="/my?lang=${locale}">← ${t("个人中心","Account")}</a><h1>${title} v${current.version}</h1>
      <p>${escape(current[locale])}</p>${current.state==="pending"?t("待复核","Pending review"):current.state==="active"?t("已确认","Accepted"):""}
      <form method="post"><input type="hidden" name="step" value="${step}"><input type="hidden" name="revision" value="${current.revision}">
      <input type="hidden" name="expectedUser" value="${uid(id)}"><input type="hidden" name="version" value="${current.version}">
      <input type="hidden" name="nonce" value="${key}"><label><input type="checkbox" name="accept" value="yes" required>${label}</label>
      <button>${t("确认","Confirm")}</button></form></main></html>`,{headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"}});
  }
  ensure(request.method==="POST"&&request.headers.get("Origin")===url.origin,403,"origin");
  const html=request.headers.get("Content-Type")?.split(";")[0]==="application/x-www-form-urlencoded";
  const token=await sessionDigest(request,"user");
  let data;
  if(html){
    ensure(Number(request.headers.get("Content-Length"))>0&&Number(request.headers.get("Content-Length"))<=2048,400,"size");
    data=Object.fromEntries(new URLSearchParams(await request.text()));
    const nonce=await crypto.subtle.digest("SHA-256",new TextEncoder().encode([token,current.version,locale,current.revision,step].join(":")));
    ensure(data.nonce===Array.from(new Uint8Array(nonce)).join("-"),409,"session");
  }else data=await readBody(request,url);
  ensure(data.expectedUser===uid(id)&&String(data.version)===String(current.version)&&data.accept==="yes",409,"terms_changed");
  ensure((data.step??"accept")===step&&String(data.revision??0)===String(current.revision),409,"stale");
  if(step!=="accept"){
    const event=await db.prepare(`INSERT INTO s2_consent_log(account,version,locale,step,note)
      SELECT id,version,?3,?5,'' FROM s2_consent_state WHERE id=?1 AND version=?2 AND revision=?6 AND state=?7
      AND EXISTS(SELECT 1 FROM launch_current WHERE stage='S2')
      AND EXISTS(SELECT 1 FROM sessions WHERE kind='user' AND actor=?1 AND digest=?4 AND expires_at>unixepoch())
      RETURNING id`).bind(id,current.version,locale,token,step,current.revision,current.state).first();
    ensure(event,409,"changed");
    return html?redirect("/s2/terms?lang="+locale):json(event);
  }
  const row=await db.prepare(`INSERT INTO s2_acceptances(account,version,locale)
    SELECT ?1,?2,?3 WHERE ?2=(SELECT max(version) FROM s2_terms) AND ?1 IN (SELECT id FROM s2_consent_state WHERE state='new' AND revision=?5)
    AND EXISTS(SELECT 1 FROM launch_current WHERE stage='S2')
    AND EXISTS(SELECT 1 FROM sessions WHERE kind='user' AND actor=?1 AND digest=?4 AND expires_at>unixepoch())
    ON CONFLICT DO NOTHING RETURNING version`).bind(id,current.version,locale,token,current.revision).first();
  ensure(row,409,"changed");
  return html?redirect("/my?lang="+locale):json(row);
}

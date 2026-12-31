import {sharedStyle} from "./presentation.js";
import {sessionDigest,sessionId,uid,limit,json,requireCondition as check} from "../../apps/worker/auth/http.js";
import {digest} from "../../apps/worker/auth/crypto.js";

function interact(){
  const form=document.querySelector("form"),message=form.querySelector("output"),en=document.documentElement.lang==="en";
  let id;
  form.onsubmit=async event=>{
    event.preventDefault();
    const button=form.querySelector("button");
    button.disabled=true;
    try{
      const response=await fetch(location.pathname,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({expectedUser:form.dataset.user,alias:form.destination.value,id,code:form.code.value})});
      if(!response.ok)throw Error();
      if(id){location.reload();return;}
      id=(await response.json()).id;
      form.destination.disabled=true;
      form.code.hidden=false;form.code.required=true;
      button.textContent=en?"Verify":"验证并确认";
      message.textContent=en?"Check the isolated receiver.":"请查看隔离接收器。";
    }catch{message.textContent=en?"Not confirmed. Check code or reload.":"未确认，请核对模拟验证码或刷新重试。";}
    button.disabled=false;
  };
}
export async function security(ctx,receiver){
  const {db,request,url}=ctx;
  const account=await sessionId(ctx,"user"),session=await sessionDigest(request,"user");
  check(account,401,"login_required");
  const eligible=`EXISTS(SELECT 1 FROM sessions s JOIN users u ON u.id=s.actor JOIN s2_eligible m ON m.id=u.id
    WHERE s.kind='user' AND s.actor=?1 AND s.digest=?2 AND s.expires_at>unixepoch() AND u.frozen=0
    AND EXISTS(SELECT 1 FROM launch_current WHERE stage='S2'))`;
  check(await db.prepare("SELECT 1 WHERE "+eligible).bind(account,session).first(),403,"ineligible");
  if(request.method==="GET"){
    const current=await db.prepare("SELECT alias,until_ts FROM s2_current_destination WHERE account=?").bind(account).first();
    const en=url.searchParams.get("lang")==="en",t=(zh,eng)=>en?eng:zh;
    const notices=await db.prepare("SELECT kind,created FROM s2_notices WHERE account=? ORDER BY id DESC LIMIT 10").bind(account).all();
    const labels={new_device:t("新设备特征，请核对操作","New device signal, check activity"),changed:t("绑定已更新","Binding changed"),removed:t("已解除绑定","Binding removed"),locked:t("验证失败次数超限","Verification locked")};
    const status=!current||current.alias==="remove"?t("未绑定","Unbound"):current.alias+" · "+
      (current.until_ts>Date.now()/1000?t("冷静期至 ","Cooling until ")+new Date(current.until_ts*1000).toISOString():t("模拟生效","Simulated active"));
    return new Response(`<!doctype html><html lang="${en?"en":"zh"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t("资金安全中心","Funds security")} · S2</title>
    <style>body{font:17px system-ui;max-width:600px;margin:5% auto;padding:16px;color:#19374a}form{display:grid;gap:16px;background:#eef7f6;padding:20px}select,input,button{font:inherit;padding:12px;min-width:0}button{background:#165c58;color:white;border:none}${sharedStyle}</style>
    <a href="/s2/account?lang=${en?"en":"zh"}">← S2</a><h1>${t("资金安全中心","Funds security")}</h1>
    <p>BEP20 · ${status}</p><p>${t("仅模拟地址，验证后冷静 24 小时。请勿输入真实验证码。","Simulated addresses only. 24-hour hold. Never enter a real code.")}</p>
    <h2>${t("安全通知","Security notices")}</h2>${notices.results.map(n=>`<p>${labels[n.kind]} · ${new Date(n.created*1000).toISOString()}</p>`).join("")}
    <form data-user="${uid(account)}"><select name="destination" aria-label="${t("模拟地址","Test address")}"><option>demo-A</option><option>demo-B</option><option value="remove">${t("解除绑定","Remove")}</option></select>
    <input hidden name="code" inputmode="numeric" pattern="[0-9]{6}" placeholder="${t("六位模拟码","Six-digit test code")}">
    <button>${t("请求模拟验证","Request test code")}</button><output></output></form><script>(${interact.toString()})()</script></html>`,
    {headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'"}});
  }
  check(request.method==="POST"&&request.headers.get("Origin")===url.origin,403,"origin");
  check(request.headers.get("Content-Type")==="application/json"&&request.body,415,"json");
  const parts=[];let size=0;
  for await(const chunk of request.body){size+=chunk.length;check(size<=2048,413,"size");parts.push(chunk);}
  const body=await new Response(new Blob(parts)).json().catch(()=>null);
  check(body?.expectedUser===uid(account)&&["demo-A","demo-B","remove"].includes(body.alias),400,"invalid");
  const {alias,id,code}=body;
  const fingerprint=await digest(JSON.stringify([account,request.headers.get("User-Agent"),request.headers.get("Accept-Language")]));
  if(id===undefined){
    check(receiver,503,"no_receiver");
    await limit(ctx,"demo-address",account,5,600);
    const nonce=crypto.randomUUID(),pin=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,"0");
    const proof=await digest(nonce+pin);
    const delivered=await receiver.fetch(url.origin,{method:"POST",body:JSON.stringify({account,alias,nonce,pin})});
    check(delivered.status===204,503,"undelivered");
    const [,saved]=await db.batch([
      db.prepare("DELETE FROM s2_challenges WHERE account=? AND consumed=0").bind(account),
      db.prepare("INSERT INTO s2_challenges(account,session,id,alias,proof) SELECT ?1,?2,?3,?4,?5 WHERE "+eligible).bind(account,session,nonce,alias,proof),
      db.prepare("INSERT INTO s2_devices(challenge,account,fingerprint) SELECT id,account,? FROM s2_challenges WHERE id=?").bind(fingerprint,nonce)
    ]);
    check(saved.meta.changes,409,"stale");
    return json({id:nonce});
  }
  check(typeof id==="string"&&id.length===36&&typeof code==="string"&&/^\d{6}$/.test(code),400,"invalid");
  const result=await db.prepare(`UPDATE s2_challenges SET attempts=attempts+1,consumed=(proof=?5)
    WHERE account=?1 AND session=?2 AND id=?3 AND alias=?4 AND consumed=0 AND attempts<5 AND EXISTS(SELECT 1 FROM s2_devices WHERE challenge=?3 AND fingerprint=?6)
    AND created BETWEEN unixepoch()-299 AND unixepoch() AND ${eligible} RETURNING consumed`)
    .bind(account,session,id,alias,await digest(id+code),fingerprint).first();
  check(result?.consumed,409,"rejected");
  return json({ok:true});
}

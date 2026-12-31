import {fallback,statementFallback} from "./continuity.js";
import {modules,operatorPanel} from "../../apps/admin/home.js";
import {accountSummary} from "../../apps/ui/web.js";
import {sessionId,requireCondition as check} from "../../apps/worker/auth/http.js";

export async function portal(ctx,admin=false){
  const en=ctx.url.searchParams.get("lang")==="en";
  const t=(zh,english)=>en?english:zh;
  const link=(path,label)=>`<a href="${path}?lang=${en?"en":"zh"}">${label}</a>`;
  let title,content;
  if(admin){
    const identity=operatorPanel(admin);
    const translated=en?identity.replace(/(<span data-zh="[^"]*" data-en="([^"]*)">)[^<]*<\/span>/g,"$1$2</span>"):identity;
    title=modules[""][en?2:1];
    content=translated+link("/admin/finance",modules.withdrawals[en?2:1]);
    if(admin.owner||admin.permissions.includes("launch.review"))
      content+=link("/admin/s2",t("对账与复核","Reconciliation and review"));
  }else{
    const id=await sessionId(ctx,"user");
    check(id,401,"login_required");
    const user=await ctx.db.prepare(`SELECT id,username,(SELECT expires FROM s2_access_state WHERE id=?1) expires,(SELECT state FROM s2_access_state WHERE id=?1) accessState,EXISTS(SELECT 1 FROM s2_eligible WHERE id=?1) accepted,${fallback} recovery,${statementFallback} statementAccess,
      EXISTS(SELECT 1 FROM launch_current WHERE stage='S2') active,
      EXISTS(SELECT 1 FROM launch_members WHERE id=?1) eligible,
      (SELECT count(*) FROM listings WHERE owner_id=?1 AND status='open') opened,
      (SELECT count(*) FROM listings WHERE owner_id=?1) total
      FROM users WHERE id=?1 AND frozen=0`).bind(id).first();
    check(user,403,"restricted");
    title=t("个人中心","My account");
    content=accountSummary(user,en);
    if(user.active&&user.eligible)content+=link("/s2/terms",user.accessState!=="active"?t("资金资格暂停或待复核 · 查看协议","Access paused or pending review · Terms"):user.accepted?t("模拟资金协议","Simulation terms"):t("请先确认新版模拟资金协议","Accept updated simulation terms"));
    if(user.active&&user.eligible&&user.accepted){
      if(user.expires<=Date.now()/1000+259200)content+="<p>"+t("资金资格即将到期","Eligibility expires soon")+" · "+new Date(user.expires*1000).toISOString()+"</p>";
      content+=link("/my/balance",t("资金中心","Balance"))+link("/s2/security",t("资金安全","Funds security"));
    }
    if(user.recovery)content+="<p>"+t("仅保留历史查询和售后申请，请勿付款。","History and support only. Do not pay.")+"</p>";
    if(user.active&&user.eligible||user.statementAccess)content+=link("/s2/statement",t("资金账单","Statement"));
    if(user.active||user.recovery)content+=link("/s2/history",t("存量订单与售后","Existing orders and support"));
  }
  return new Response(`<!doctype html><html lang="${en?"en":"zh-CN"}"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
    <style>body{max-width:42rem;margin:auto;padding:24px;font:16px/1.6 system-ui;color:#173444;overflow-wrap:anywhere}
    a{display:block;padding:14px;background:#eef7f6;color:#075e59;margin:12px 0;border-radius:10px}
    span+span,.between>span{display:block}</style><main><small>${t("隔离模拟 · 禁止转账","Simulation · Do not transfer funds")}</small>
    <h1>${title}</h1>${content}<a href="?lang=${en?"zh":"en"}">${en?"中文":"English"}</a></main></html>`,{
    headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'"}});
}

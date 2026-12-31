import {sharedStyle} from "./presentation.js";
import {requireCondition as check} from "../../apps/worker/auth/http.js";
export async function ledger(db,url){
  const account=url.searchParams.get("account")||"";
  const page=Number(url.searchParams.get("page")??1);
  check((!account||/^[1-9]\d{0,14}$/.test(account))&&Number.isSafeInteger(page)&&page>=1&&page<=100000,400,"filter");
  const where=account?" WHERE account=?1":"";
  const args=account?[Number(account)]:[];
  const [totals,groups,rows]=await db.batch([
    db.prepare(`SELECT count(*) n,coalesce(sum(mismatch),0) gaps,cast(coalesce(sum(available),0) AS TEXT) available,
      cast(coalesce(sum(reserved),0) AS TEXT) reserved,cast(coalesce(sum(withdrawn),0) AS TEXT) withdrawn,
      cast(coalesce(sum(fees),0) AS TEXT) fees FROM s2_balances${account?" WHERE id=?1":""}`).bind(...args),
    db.prepare("SELECT kind,count(*) n,cast(sum(delta) AS TEXT) delta,cast(sum(held) AS TEXT) held FROM s2_entries"+where+" GROUP BY kind ORDER BY kind").bind(...args),
    db.prepare(`WITH ordered AS (SELECT *,sum(delta) OVER w balance,sum(held) OVER w frozen FROM s2_entries${where}
      WINDOW w AS (PARTITION BY account ORDER BY ts,kind IN ('paid','released'),kind,ref ROWS UNBOUNDED PRECEDING))
      SELECT account,ts,kind,ref,cast(delta AS TEXT) delta,cast(held AS TEXT) held,cast(balance AS TEXT) balance,
      cast(frozen AS TEXT) frozen FROM ordered ORDER BY ts DESC,kind IN ('paid','released') DESC,kind DESC,ref DESC,account LIMIT 51 OFFSET ?`).bind(...args,(page-1)*50)
  ]);
  const en=url.searchParams.get("lang")==="en",t=(zh,eng)=>en?eng:zh;
  const link=(id,n)=>"?ledger=1&amp;lang="+(en?"en":"zh")+"&amp;account="+id+"&amp;page="+n;
  const a=totals.results[0];
  const html=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t("资金总账","Customer ledger")} · S2</title>
  <style>body{font:16px system-ui;color:#18364a;margin:5%}table{border-collapse:collapse}td,th{padding:10px;border-bottom:1px solid #ccc;text-align:right;white-space:nowrap}div{overflow:auto}${sharedStyle}</style>
  <a href="?lang=${en?"en":"zh"}">← S2</a> · <a href="${link("",1)}">${t("所有账户","All accounts")}</a>
  <h1>${t("资金总账","Customer ledger")} · ${account?"U"+account:"S2"}</h1>
  <p>µUSDT · UTC · ${t("账户","Accounts")} ${a.n} · ${t("差异","Mismatches")} ${a.gaps}</p>
  <p>${t("可用","Available")} ${a.available} · ${t("冻结","Reserved")} ${a.reserved} · ${t("已提现","Withdrawn")} ${a.withdrawn} · ${t("其中手续费","Fees included")} ${a.fees}</p>
  <div tabindex="0"><table><tr><th>${t("类型","Type")}</th><th>#</th><th>Δ ${t("可用","Available")}</th><th>Δ ${t("冻结","Reserved")}</th></tr>
  ${groups.results.map(g=>`<tr><td>${g.kind}</td><td>${g.n}</td><td>${g.delta}</td><td>${g.held}</td></tr>`).join("")}</table></div>
  <h2>${t("账户流水","Entries")}</h2><div tabindex="0"><table><tr><th>UTC</th><th>UID</th><th>${t("来源","Source")}</th><th>Δ</th><th>Δ ${t("冻结","Held")}</th><th>${t("可用","Available")}</th><th>${t("冻结","Reserved")}</th></tr>
  ${rows.results.slice(0,50).map(r=>`<tr><td>${new Date(r.ts*1000).toISOString()}</td><td><a href="${link(r.account,1)}">U${r.account}</a></td><td>${r.kind} #${r.ref}</td><td>${r.delta}</td><td>${r.held}</td><td>${r.balance}</td><td>${r.frozen}</td></tr>`).join("")}</table></div>
  ${page>1?`<a href="${link(account,page-1)}">←</a>`:""} ${page} ${rows.results.length>50?`<a href="${link(account,page+1)}">→</a>`:""}`;
  return new Response(html,{headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"}});
}

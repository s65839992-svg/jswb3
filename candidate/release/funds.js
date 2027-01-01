// Only the reviewed release build imports this module. S1 remains a separate artifact.
import {sessionDigest,json} from "../../apps/worker/auth/http.js";
export async function funds(request,db){
  const url=new URL(request.url);
  const deny=()=>new Response(null,{status:404,headers:{"Cache-Control":"no-store"}});
  const page=url.pathname==="/my/balance";
  if(url.origin!=="https://jswb3.dev"||request.method!=="GET"||(page?!["","?lang=en","?lang=zh"].includes(url.search):url.pathname!=="/api/my/balance"||url.search))return deny();
  const digest=await sessionDigest(request,"user");
  if(!digest)return deny();
  try{
    const row=await db.prepare(`SELECT f.available,f.reserved FROM sessions s
      JOIN s2_eligible e ON e.id=s.actor JOIN funds f ON f.id=e.id
      JOIN users u ON u.id=e.id AND u.frozen=0
      WHERE s.digest=? AND s.kind='user' AND s.expires_at>unixepoch()
      AND EXISTS(SELECT 1 FROM launch_current WHERE stage='S2' AND trc=0)
      AND EXISTS(SELECT 1 FROM app_metadata WHERE key='environment' AND value='production')
      AND NOT EXISTS(SELECT 1 FROM sqlite_schema WHERE name='s2_install')`).bind(digest).first();
    if(!row)return deny();
    if(![row.available,row.reserved].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error("balance");
    if(page){
      const en=url.searchParams.get("lang")==="en",title=en?"Balance":"资金余额";
      const amount=n=>(BigInt(n)/1000000n)+"."+String(n%1000000).padStart(6,"0");
      return new Response(`<!doctype html><html lang="${en?"en":"zh-CN"}"><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
        <main><h1>${title}</h1><dl><dt>${en?"Available":"可用"}</dt><dd>${amount(row.available)} USDT</dd>
        <dt>${en?"Reserved":"冻结"}</dt><dd>${amount(row.reserved)} USDT</dd></dl>
        <a href="/my?lang=${en?"en":"zh"}">${en?"My account":"个人中心"}</a></main></html>`,
        {headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store",
          "Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'"}});
    }
    return json({asset:"USDT",decimals:6,available:row.available,reserved:row.reserved});
  }catch{return json({error:"unavailable"},503)}
}

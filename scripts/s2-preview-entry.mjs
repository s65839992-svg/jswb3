// Package as a module alongside the reviewed isolated candidate. Never forward caller input.
import candidate from "../dist/s2/candidate.mjs";
const url="https://jswb3-s2-preflight-77ed83d.bitmorgan.workers.dev/api/health";
export default {async fetch(request,env){
  if(request.method!=="GET"||request.url!==url)return new Response(null,{status:404});
  const headers={"cache-control":"no-store"};
  try{
    const closed=await env.DB.prepare(`SELECT 1 FROM launch_current
      WHERE stage='S1' AND trc=0 AND members='[]'
      AND EXISTS(SELECT 1 FROM s2_install23 WHERE marker='s2-isolated')
      AND NOT EXISTS(SELECT 1 FROM users) AND NOT EXISTS(SELECT 1 FROM admins)
      AND NOT EXISTS(SELECT 1 FROM orders) AND NOT EXISTS(SELECT 1 FROM withdrawals)`).first();
    if(closed){
      const r=await candidate.fetch(new Request("https://s2.invalid/my/balance"),{MODE:"isolated",DB:env.DB});
      if(r.status===401&&(await r.json()).error==="login_required")
        return Response.json({isolated:true,trading:false,funds:false},{headers});
    }
  }catch{}
  return new Response(null,{status:503,headers});
}};

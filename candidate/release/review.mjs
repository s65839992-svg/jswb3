// Review build only. Keep the existing S1 entry and its deployment pipeline unchanged.
import s1 from "../../production/release.mjs";
import {funds} from "./funds.js";
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.origin==="https://jswb3.dev"&&["/my/balance","/api/my/balance"].includes(url.pathname)){
      if(env.S1_PUBLIC!=="true"||!await active(env.DB))return new Response(null,{status:404,headers:{"Cache-Control":"no-store"}});
      return funds(request,env.DB);
    }
    return s1.fetch(request,env);
  },
  async scheduled(_,env){
    if(!await active(env.DB))return;
    // Fail the run for an uncovered event or negative ledger. Never adjust a balance here.
    const issue=await env.DB.prepare(`SELECT 1 FROM chain_events c LEFT JOIN s2_event_ids e
      ON c.network=e.network AND c.tx=e.tx AND c.event_index=e.idx WHERE e.id IS NULL
      UNION ALL SELECT 1 FROM funds WHERE available<0 OR reserved<0 LIMIT 1`).first();
    if(issue)throw Error("finance_review_required");
  }
};
async function active(db){
  return db.prepare(`SELECT 1 FROM launch_current WHERE stage='S2' AND trc=0
    AND EXISTS(SELECT 1 FROM app_metadata WHERE key='environment' AND value='production')
    AND NOT EXISTS(SELECT 1 FROM sqlite_schema WHERE name='s2_install')`).first();
}

import review from "./review.mjs";
import site from "./s1.mjs";
export default {async fetch(request,env){
  const {origin,pathname}=new URL(request.url);
  if(origin==="https://admin.jswb3.dev")return review.fetch(request,env);
  if(origin==="https://jswb3.dev"&&["GET","HEAD"].includes(request.method)){
    const privacy=pathname==="/privacy"||pathname.startsWith("/privacy/");
    if(privacy||pathname==="/"||pathname==="/api/health"){
      try{
        // The existing Custom Domain remains the origin. Never forward credentials.
        if(privacy||await env.DB.prepare("SELECT 1 FROM launch_current WHERE stage='S0' AND EXISTS(SELECT 1 FROM app_metadata WHERE key='environment' AND value='production')").first()){
          if(!privacy&&pathname==="/api/health")return new Response(null,{status:404,headers:{"Cache-Control":"no-store"}});
          const response=await fetch(request.url,{method:request.method,redirect:"manual"});
          const headers=new Headers(response.headers);
          headers.delete("Set-Cookie");
          headers.set("Cache-Control","no-store");
          return new Response(response.body,{status:response.status,headers});
        }
      }catch{return new Response(null,{status:503,headers:{"Cache-Control":"no-store"}})}
    }
  }
  return site.fetch(request,env);
}};

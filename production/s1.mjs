// Public S1 entry point. No admin, scheduled, trading or payment handlers.
import {layout,words} from "../apps/ui/layout.js";
import {loginPage,profilePage} from "../apps/ui/web.js";
import {confirmationPage,legalPage} from "../apps/ui/legal.js";
import {confirmRegistration,registrationKey} from "../apps/worker/auth/registration.js";
import {homePage} from "../apps/web/home.js";
import {publishPage,listingIndex,detailPage,supportPage} from "../apps/listings/views.js";
import {createListing,cancelListing,listListings,listingDetail,listingId} from "../apps/listings/service.js";
import {bindEmail,currentUser,requirePublisher,saveProfile,sendCode,setPassword,userLogin} from "../apps/worker/auth/users.js";
import {clearSession,cookie,cookieValue,destination,HttpError,json,readBody,redirect} from "../apps/worker/auth/http.js";
import client from "../apps/ui/account-client.js?raw";

const support=[{email:"support@jswb3.dev"}];
const routes={
  "/api/email/code":sendCode,"/api/user/login":userLogin,"/api/user/confirm-registration":confirmRegistration,
  "/api/user/bind":bindEmail,"/api/user/profile":saveProfile,"/api/user/password":setPassword,
  "/api/user/logout":async c=>json({ok:true,destination:"/"},200,{"Set-Cookie":await clearSession(c,"user")}),
  "/api/listings":createListing,"/api/listings/cancel":cancelListing
};
const closed=()=>new Response(null,{status:503,headers:{"Cache-Control":"no-store","X-Robots-Tag":"noindex"}});
const missing=()=>new Response(null,{status:404,headers:{"Cache-Control":"no-store"}});
const kinds=["sell-app","buy-app","service"];
async function serve(request,env){
  const url=new URL(request.url),path=url.pathname,db=env.DB;
  if(url.origin!=="https://jswb3.dev"||env.S1_PUBLIC!=="true"||!db)return closed();
  const state=await db.prepare(`SELECT stage,stopped,trc FROM launch_current WHERE stage='S1' AND trc=0 AND members='[]'
    AND EXISTS(SELECT 1 FROM app_metadata WHERE key='environment' AND value='production')
    AND EXISTS(SELECT 1 FROM sqlite_schema WHERE name='production_review_guard' AND type='trigger')
    AND NOT EXISTS(SELECT 1 FROM sqlite_schema WHERE name='production_s0_lock')
    AND EXISTS(SELECT 1 FROM launch_history WHERE stage='S1' AND changed>=unixepoch('2026-12-30T00:00:00+08:00')
      AND changed<unixepoch('2026-12-31T00:00:00+08:00'))`).first();
  if(!state)return closed();
  const stops=JSON.parse(state.stopped);
  const launch={...state,production:true,publish:!stops.includes("publish"),accounts:false,orders:false,matches:false,quotes:false,withdraw:false,networks:[]};
  const c={request,url,env,db,launch};
  if(request.method==="POST"){
    if(!Object.hasOwn(routes,path))return missing();
    const body=await readBody(request,url);
    if(path==="/api/listings"&&(!launch.publish||!kinds.includes(body?.kind)))return json({error:"launch_paused"},409);
    if(path==="/api/email/code"&&(!["login","bind"].includes(body?.purpose)||env.AUTH_EMAIL_FROM!=="no-reply@notify.jswb3.dev"))return closed();
    return routes[path](c,body);
  }
  if(request.method!=="GET")return missing();
  if(path==="/api/health")return json({status:"ok",environment:"production",stage:"S1"});
  if(path==="/assets/account.js")return new Response(client,{headers:{"Content-Type":"text/javascript; charset=utf-8","Cache-Control":"no-store"}});
  const lang=url.searchParams.get("lang");
  const selected=["en","zh"].includes(lang);
  if(path==="/api/language")return selected?json({ok:true},200,{"Set-Cookie":cookie(url,"jswb3_lang",lang,31536000)}):json({error:"invalid"},400);
  if(path==="/api/user/publish-eligibility")return json(await requirePublisher(c));
  const user=await currentUser(c,true);
  const next=destination(url.searchParams.get("next"));
  let page;
  if(path==="/terms"||path==="/legal/privacy")page=legalPage(path==="/terms"?"terms":"privacy");
  else if(path==="/support")page=supportPage(support);
  else if(path==="/sitemap")page={title:["网站地图","Site map"],heading:["网站地图","Site map"],sitemap:true,content:""};
  else if(path==="/login")page=loginPage(next,false);
  else if(path==="/register/confirm"){
    const key=await registrationKey(c);
    if(!key||!await db.prepare("SELECT 1 FROM s1_registration WHERE challenge=? AND expires_at>unixepoch() AND confirmed_at IS NULL").bind(key).first())return redirect("/login");
    page=confirmationPage(key,next);
  }else if(path==="/")page=await homePage(db,launch);
  else if(path==="/market"||path==="/demand"){
    const scope=path.slice(1);
    page=listingIndex(scope,await listListings(c,scope),launch);
  }else if(/^\/listings\/[1-9]\d*$/.test(path)){
    const item=await listingDetail(c,listingId(path.slice(10)));
    if(!kinds.includes(item.kind))return missing();
    page=detailPage(item,support,"",user?.id===item.owner_id,0,launch);
  }else if(["/my","/my/listings","/publish"].includes(path)){
    if(!user)return redirect("/login?next="+encodeURIComponent(path+url.search));
    if(path==="/publish"){
      if(!launch.publish)return redirect("/my/listings");
      if(!user.email)return redirect("/my?next=/publish");
      const kind=url.searchParams.get("kind");
      page=publishPage(kinds.includes(kind)?kind:null,await db.prepare("SELECT * FROM system_parameters WHERE id=1").first(),launch);
    }else if(path==="/my/listings")page=listingIndex("mine",await listListings(c,"mine",user),launch);
    else{
      const count=await db.prepare("SELECT count(*) total,count(*) FILTER(WHERE status='open') active FROM listings WHERE owner_id=?").bind(user.id).first();
      page=profilePage(user,{listings:count.active+"/"+count.total},next,null,true);
    }
  }else return missing();
  const locale=selected?lang:cookieValue(request,"jswb3_lang")==="en"?"en":"zh";
  const headers=new Headers({"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer",
    "X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; img-src data:; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"});
  if(selected)headers.set("Set-Cookie",cookie(url,"jswb3_lang",lang,31536000));
  page.content='<p role="status">'+words("仅开放信息服务，交易及资金功能关闭。","Listings only. Trading and funds are disabled.")+'</p>'+page.content;
  return new Response(layout({...page,locale,path,signedIn:!!user,launch,links:[]}),{headers});
}
export default {async fetch(request,env){
  try{return await serve(request,env);}
  catch(e){
    if(e instanceof HttpError)return json({error:e.message},e.status);
    if(/\blaunch_paused\b/.test(e?.message))return json({error:"launch_paused"},409);
    return closed();
  }
}};

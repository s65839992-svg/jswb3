import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync} from "node:crypto";
import callbacks from "../production/callbacks.json" with {type:"json"};
import closed from "../production/closed.mjs";
import {rehearseChannels,observeS0} from "../scripts/production-channels.mjs";
import {beginGoogle,finishGoogle} from "../apps/worker/auth/users.js";
import {socialLogin,socialOptions} from "../apps/worker/auth/social.js";

test("offline production mail and exact callback allowlist",()=>{
  assert.deepEqual(rehearseChannels(),{callbacks:4,messages:6});
  for(const uri of ["https://staging.jswb3.dev/auth/google/callback",callbacks.GOOGLE_REDIRECT_URI+"?extra",callbacks.GOOGLE_REDIRECT_URI+"/"])
    assert.throws(()=>rehearseChannels({...callbacks,GOOGLE_REDIRECT_URI:uri}));
  assert.throws(()=>rehearseChannels({...callbacks,X_REDIRECT_URI:""}));
});

for(const [key,uri] of Object.entries(callbacks)) test(key+" offline start and closed callback",async()=>{
  const prefix=key.split("_")[0], provider=prefix.toLowerCase();
  const env={[key]:uri,[prefix+"_CLIENT_ID"]:"fixture",[prefix+"_CLIENT_SECRET"]:"fixture",[prefix+"_OAUTH_ENABLED"]:"true"};
  if(provider==="apple") Object.assign(env,{APPLE_CLIENT_ID:"dev.jswb3.production.web",APPLE_TEAM_ID:"AAAAAAAAAA",APPLE_KEY_ID:"BBBBBBBBBB",
    APPLE_PRIVATE_KEY:generateKeyPairSync("ec",{namedCurve:"prime256v1"}).privateKey.export({type:"pkcs8",format:"pem"})});
  const db={prepare:()=>({bind:()=>({run:async()=>{}})}),batch:async rows=>rows.map(()=>({results:[{count:1}]}))};
  const url=new URL(uri.replace(/callback$/,"start"));
  const context={env,url,db,request:new Request(url)};
  const start=()=>provider==="google"?beginGoogle(context):socialLogin(context,provider,"start");
  const response=await start();
  const params=new URL(response.headers.get("location")).searchParams;
  assert.equal(params.get("redirect_uri"),uri);
  assert.ok(params.get("state"));
  if(provider==="telegram"){
    assert.equal(params.get("scope"),"openid");
    assert.equal(new URL(response.headers.get("location")).origin,"https://oauth.telegram.org");
    assert.ok(params.get("code_challenge"));
  }
  const cookie=response.headers.get("set-cookie");
  assert.ok(cookie.includes("Path="+new URL(uri).pathname) && cookie.includes("Secure") && cookie.includes("HttpOnly"));
  if(provider==="apple"){
    assert.equal(params.get("response_mode"),"form_post");
    assert.match(cookie,/SameSite=None/);
  }else assert.equal(params.get("code_challenge_method"),"S256");
  env[key]=uri.replace("jswb3.dev","staging.jswb3.dev");
  await assert.rejects(start(),e=>e.status===503);
  assert.equal(closed.fetch(new Request(uri,{method:provider==="apple"?"POST":"GET"})).status,503);
});

test("S0 exposure, lost heartbeat, deduplication and confirmed recovery",()=>{
  const now=1000000;
  const sample={at:now,worker:"jswb3-production",version:"b2f7cd20-e851-4114-a6cf-f8dd443ae87d",
    workersDev:false,previewUrls:false,routes:0,domains:0,schedules:0,probe:"static-only"};
  const initial=observeS0(null,sample,now);
  assert.equal(initial.event,null);
  for(const patch of [{probe:"http"},{routes:1},{domains:1},{schedules:1},{workersDev:true},{previewUrls:true}]){
    const alarm=observeS0(initial,{...sample,...patch},now);
    assert.equal(alarm.event.state,"exposure");
    assert.equal(observeS0(alarm,{...sample,...patch},now).event,null);
    const gap=observeS0(alarm,null,now+1);
    assert.equal(gap.event.state,"unknown");
    assert.deepEqual(observeS0(gap,sample,now+2).event,{id:alarm.incident,state:"closed"});
  }
  for(const patch of [{probe:"timeout"},{probe:"no-dns-record"},{probe:"changed"},{version:"other"},{at:now-180001},{at:now+1},{domains:null}])
    assert.equal(observeS0(initial,{...sample,...patch},now).state,"unknown");
});

test("production Google bindings alone cannot enable login or callback",async()=>{
  for(const flag of [undefined,"false"]){
    const env={GOOGLE_CLIENT_ID:"fixture",GOOGLE_CLIENT_SECRET:"fixture",
      GOOGLE_REDIRECT_URI:callbacks.GOOGLE_REDIRECT_URI,GOOGLE_OAUTH_ENABLED:flag};
    for(const [path,handler] of [["start",beginGoogle],["callback",finishGoogle]]){
      const url=new URL("/auth/google/"+path,"https://jswb3.dev");
      const request=new Request(url);
      await assert.rejects(handler({url,env,request}),e=>e.status===503);
      assert.equal(closed.fetch(request,env).status,503);
    }
  }
});

test("Apple disabled before private key, storage or network access",async()=>{
  const prod="https://jswb3.dev", stage="https://jswb3-staging.bitmorgan.workers.dev";
  const service="dev.jswb3.production.web";
  for(const [origin,id,flag] of [
    ...[undefined,"false","TRUE","1",true,""].map(flag=>[prod,service,flag]),
    [prod,"staging.fixture","true"],[stage,service,undefined],[stage,"staging.fixture","false"],
    ["https://other.example",service,"true"]
  ]){
    const env={APPLE_CLIENT_ID:id,APPLE_OAUTH_ENABLED:flag,APPLE_REDIRECT_URI:origin+"/auth/apple/callback",
      APPLE_TEAM_ID:"AAAAAAAAAA",APPLE_KEY_ID:"BBBBBBBBBB",
      get APPLE_PRIVATE_KEY(){assert.fail("unexpected private key access");}};
    for(const action of ["start","callback"]){
      const url=new URL("/auth/apple/"+action,origin);
      const request=new Request(url,{method:action==="start"?"GET":"POST"});
      const context={url,request,env};
      assert.equal(socialOptions(context).find(o=>o.key==="apple").enabled,false);
      await assert.rejects(socialLogin(context,"apple",action),e=>e.status===503);
      assert.equal(closed.fetch(request,env).status,503);
    }
  }
});

for(const provider of ["github","telegram"]){
  const prefix=provider.toUpperCase();
  const prod="https://jswb3.dev",stage="https://jswb3-staging.bitmorgan.workers.dev";
  const callback="/auth/"+provider+"/callback";
  test(provider+" switch independently gates options, start and callback",async()=>{
    for(const [origin,flag] of [
      ...[undefined,"false","TRUE",true,"1",""].map(flag=>[prod,flag]),
      [stage,"false"],["https://other.example","true"]
    ]){
      const env={GOOGLE_OAUTH_ENABLED:"true",APPLE_OAUTH_ENABLED:"true",
        GITHUB_OAUTH_ENABLED:"true",TELEGRAM_OAUTH_ENABLED:"true",
        [prefix+"_CLIENT_ID"]:"fixture",[prefix+"_OAUTH_ENABLED"]:flag,
        [prefix+"_REDIRECT_URI"]:origin+callback,
        get [prefix+"_CLIENT_SECRET"](){assert.fail("unexpected secret access");}};
      for(const action of ["start","callback"]){
        const url=new URL("/auth/"+provider+"/"+action,origin);
        const request=new Request(url);
        const context={url,request,env};
        assert.equal(socialOptions(context).find(o=>o.key===provider).enabled,false);
        await assert.rejects(socialLogin(context,provider,action),e=>e.status===503);
        assert.equal(closed.fetch(request,env).status,503);
      }
    }
  });

  test(provider+" callback must match the environment and exact path",async()=>{
    const live=callbacks[prefix+"_REDIRECT_URI"],sandbox=stage+callback;
    for(const [uri,redirect] of [[live,sandbox],[sandbox,live],[live,live+"/"],[live,live+"?extra"]]){
      const url=new URL(uri);
      const env={[prefix+"_OAUTH_ENABLED"]:"true",[prefix+"_CLIENT_ID"]:"fixture",
        [prefix+"_CLIENT_SECRET"]:"fixture",[prefix+"_REDIRECT_URI"]:redirect};
      await assert.rejects(socialLogin({url,env,request:new Request(url)},provider,"callback"),e=>e.status===503);
    }
  });
}

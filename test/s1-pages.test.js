import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {createRequire} from "node:module";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {drafts} from "../scripts/s1-legal.mjs";
import {versions} from "../apps/ui/legal.js";
import {digest} from "../apps/worker/auth/crypto.js";
import {workspace} from "../apps/admin/home.js";
import {capabilities} from "../apps/worker/launch.js";

test("stale owner-only grants are not advertised to ordinary administrators",()=>{
  const stale={owner:false,username:"fixture",uid:"A00002",role_name:"Audit",
    permissions:["admins.manage","payments.correct","audit.read"]};
  const view=workspace(stale,"/admin/audit",{});
  assert.doesNotMatch(view.sidebar,/\/admin\/(admins|roles|launch)/);
  assert.doesNotMatch(view.toolbar,/Payment corrections|Manage administrators/);
  assert.match(view.sidebar,/\/admin\/audit/);
  const state=capabilities({stage:"S2",stopped:'["withdraw","quote","BEP20"]',trc:0});
  assert.deepEqual(state.networks,[]);
  assert.equal(state.withdraw||state.quotes,false);
});

test("S1 authenticated pages and direct actions on an isolated Worker",async t=>{
  let mail,failMail=true;
  const mf=new Miniflare(convertV4MiniflareOptions({
    modules:true,script:readFileSync(".cloudflare/output/v1/workers/default/bundle/index.js","utf8"),
    d1Databases:["DB"],compatibilityDate:"2026-12-10",compatibilityFlags:["nodejs_compat"],
    bindings:{GITHUB_CLIENT_ID:"fixture",GITHUB_CLIENT_SECRET:"fixture",
      GITHUB_REDIRECT_URI:"https://jswb3-staging.bitmorgan.workers.dev/auth/github/callback",AUTH_EMAIL_FROM:"demo@example.invalid",RESEND_API_KEY:"fixture",AUTH_CODE_KEY:"s".repeat(48)},
    outboundService:async request=>{
      if(request.url==="https://github.com/login/oauth/access_token")return Response.json({access_token:"fixture"});
      if(request.url==="https://api.github.com/user")return Response.json({id:789});
      if(new URL(request.url).hostname!=="api.resend.com")throw Error("Unexpected outbound request");
      mail=await request.json();
      return new Response(null,{status:failMail?503:200});
    }
  }));
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database("DB");
  for(const file of readdirSync("migrations").filter(x=>x.endsWith(".sql")).sort()){
    const statements=readFileSync("migrations/"+file,"utf8").split(/(CREATE TRIGGER[\s\S]*?^END;)/gm)
      .flatMap(s=>s.startsWith("CREATE TRIGGER")?[s]:s.split(";").map(x=>x.trim()).filter(Boolean));
    await db.batch(statements.map(q=>db.prepare(q)));
  }
  const token="x".repeat(43);
  const hashes=await Promise.all([digest(token),digest("y".repeat(43))]);
  await db.batch([
    db.prepare("INSERT INTO users(id,email,registration_method,created_at) VALUES(1,'fixture@example.invalid','email',unixepoch())"),
    db.prepare("INSERT INTO admins(username,password_hash,totp_ciphertext,last_totp_step,role_id) VALUES('owner','fixture','fixture',1,1),('reviewer','fixture','fixture',1,2)"),
    db.prepare("UPDATE admin_roles SET permissions='[\"audit.read\",\"launch.review\"]' WHERE id=2"),
    ...["user","admin"].map((kind,i)=>db.prepare("INSERT INTO sessions VALUES(?,?,?,unixepoch()+900)").bind(hashes[i],kind,i+1))
  ]);
  const origin="https://jswb3-staging.bitmorgan.workers.dev";
  const headers={Cookie:"jswb3_user="+token+"; jswb3_admin="+"y".repeat(43)};
  const get=path=>mf.dispatchFetch(origin+path,{headers,redirect:"manual"});
  const post=(path,data={})=>mf.dispatchFetch(origin+path,{method:"POST",headers:{...headers,Origin:origin,"Content-Type":"application/json"},body:JSON.stringify(data)});
  // One pending invitation predates S1. Retain the record but close acceptance.
  await db.prepare("INSERT INTO users(id,email,registration_method,created_at) VALUES(2,'seller@example.invalid','email',unixepoch())").run();
  const terms={kind:"service",platform:"other",amount:"100",buyer:"fixture@example.invalid",seller:"seller@example.invalid",
    payer:"seller",buyerContact:"demo",sellerContact:"demo",conditions:"test",delivery:"2h",warranty:"no"};
  await db.prepare("INSERT INTO invitations(creator,recipient,buyer,seller,submission,terms,principal,payer,created_at) VALUES(2,1,1,2,'demo',?,100000000,'seller',unixepoch())").bind(JSON.stringify(terms)).run();
  assert.match(await (await get("/my/invitations")).text(),/action="\/api\/orders\/accept"/);
  for(const stage of ["S0","S1"]){
    await db.prepare("INSERT INTO launch_requests(base,applicant,action,reason,stage,members,trc,stopped) SELECT revision,1,'configure','fixture',?,'[]',0,'[]' FROM launch_current").bind(stage).run();
    await db.prepare("INSERT INTO launch_decisions(request_id,reviewer,verdict,note) SELECT max(id),2,'approve','fixture' FROM launch_requests").run();
  }
  assert.match(await (await get("/my/invitations")).text(),/New orders paused/);
  assert.equal((await post("/api/orders/accept",{id:"1"})).status,409);
  assert.equal((await get("/admin/launch-review")).status,200);
  for(const path of ["/admin/launch","/admin/admins","/admin/roles","/api/admin/launch"])
    assert.equal((await get(path)).status,403,path);
  await db.prepare("UPDATE admin_roles SET permissions='[]' WHERE id=2").run();
  assert.ok([401,403,302,303].includes((await get("/admin/launch-review")).status));
  for(const [path,label,back] of [
    ["/orders/99999","Trade unavailable","/my/orders"],["/my/orders?match=99999","Trade unavailable","/my/orders"],
    ["/listings/99999","Listing unavailable","/market"],["/old-checkout","Page not found","/"],
    ["/admin/old","Admin page not found","/admin/"]
  ]){
    const r=await get(path+(path.includes("?")?"&":"?")+"lang=en");
    assert.equal(r.status,404,path);
    const html=await r.text();
    assert.ok(html.includes("<title>"+label+"</title>"),path);
    assert.ok(html.includes('href="'+back+'"'),path);
  }
  const ownerToken="o".repeat(43);
  await db.prepare("INSERT INTO sessions VALUES(?,'admin',1,unixepoch()+900)").bind(await digest(ownerToken)).run();
  await db.prepare("INSERT INTO admin_roles(id,name,permissions) VALUES(3,'Audit','[]')").run();
  const assign=roleId=>mf.dispatchFetch(origin+"/api/admin/account",{method:"POST",
    headers:{Cookie:"jswb3_admin="+ownerToken,Origin:origin,"Content-Type":"application/json"},
    body:JSON.stringify({id:2,roleId,enabled:true})});
  const sessions=()=>db.prepare("SELECT count(*) n FROM sessions WHERE kind='admin' AND actor=2").first("n");
  assert.equal((await assign(999)).status,404);
  assert.equal(await sessions(),1);
  assert.equal((await assign(2)).status,200);
  assert.equal(await sessions(),1);
  // A failed audit must roll back both the assignment and session revocation.
  await db.prepare("CREATE TRIGGER fail_fixture_audit BEFORE INSERT ON admin_audit WHEN NEW.action='admin.update' BEGIN SELECT RAISE(ABORT,'fixture'); END").run();
  assert.equal((await assign(3)).status,500);
  assert.equal(await sessions(),1);
  assert.equal(await db.prepare("SELECT role_id FROM admins WHERE id=2").first("role_id"),2);
  await db.prepare("DROP TRIGGER fail_fixture_audit").run();
  assert.equal((await assign(3)).status,200);
  assert.equal(await sessions(),0);
  const audit=await db.prepare("SELECT admin_id,target FROM admin_audit WHERE action='admin.update' ORDER BY id DESC LIMIT 1").first();
  assert.deepEqual(audit,{admin_id:1,target:"A00002 role 2 → 3 enabled 1 → 1"});
  const changeRole=permissions=>mf.dispatchFetch(origin+"/api/admin/role",{method:"POST",
    headers:{Cookie:"jswb3_admin="+ownerToken,Origin:origin,"Content-Type":"application/json"},
    body:JSON.stringify({id:3,name:"Audit",permissions})});
  assert.equal((await changeRole(["admins.manage"])).status,403);
  assert.equal((await changeRole(["audit.read"])).status,200);
  assert.equal((await changeRole(["users.read"])).status,200);
  const changes=await db.prepare("SELECT target FROM admin_audit WHERE action='role.update' ORDER BY id").all();
  assert.equal(changes.results.length,2);
  assert.match(changes.results[1].target,/\+users.read -audit.read/);
  const email="new@example.invalid";
  const requestCode=()=>post("/api/email/code",{email,purpose:"login",language:"en"});
  for(const address of [email,"fixture@example.invalid"]){
    const rejected=await post("/api/user/login",{email:address,method:"password",password:"incorrect-test"});
    assert.equal(rejected.status,401);
    assert.equal((await rejected.json()).error,"credentials");
    assert.equal(rejected.headers.has("set-cookie"),false);
  }
  const login=code=>post("/api/user/login",{email,method:"code",code,destination:"/publish"});
  assert.equal((await requestCode()).status,503);
  assert.equal(await db.prepare("SELECT count(*) n FROM email_codes").first("n"),0);
  failMail=false;
  assert.equal((await requestCode()).status,200);
  const expired=mail.text.match(/\d{6}/)[0];
  await db.prepare("UPDATE email_codes SET expires_at=1").run();
  assert.equal((await login(expired)).status,401);
  assert.equal(await db.prepare("SELECT count(*) n FROM users WHERE email=?").bind(email).first("n"),0);
  assert.equal((await requestCode()).status,200);
  const code=mail.text.match(/\d{6}/)[0];
  assert.deepEqual(JSON.parse(readFileSync("apps/ui/legal-drafts.json","utf8")),drafts());
  const signup=await login(code);
  assert.equal(signup.status,200);
  const location=(await signup.json()).destination;
  assert.equal(location,"/register/confirm?next=%2Fpublish");
  const pending=signup.headers.get("set-cookie").split(";")[0];
  assert.match(pending,/^jswb3_registration=/);
  const gated=path=>mf.dispatchFetch(origin+path,{headers:{Cookie:pending},redirect:"manual"});
  assert.equal((await gated("/my")).status,303);
  const confirmation=await (await gated(location)).text();
  const englishConfirmation=await (await gated(location+"&lang=en")).text();
  assert.match(englishConfirmation,/>Confirm registration</);
  const challenge=confirmation.match(/name="challenge" value="([^"]+)"/)[1];
  const body={challenge,terms:"on",privacy:"on",termsVersion:versions.terms,privacyVersion:versions.privacy,destination:"/publish"};
  const accept=(patch={})=>mf.dispatchFetch(origin+"/api/user/confirm-registration",{
    method:"POST",headers:{Origin:origin,Cookie:pending,"Content-Type":"application/json"},body:JSON.stringify({...body,...patch})});
  assert.equal((await accept({terms:false})).status,400);
  assert.equal((await accept({privacy:""})).status,400);
  assert.equal((await accept({privacyVersion:"old"})).status,409);
  assert.equal((await accept({termsVersion:"old"})).status,409);
  assert.equal((await accept({challenge:"other"})).status,401);
  assert.equal((await db.prepare("SELECT count(*) n FROM s1_registration WHERE confirmed_at IS NOT NULL").first("n")),0);
  await db.prepare("UPDATE s1_registration SET expires_at=1 WHERE challenge=?").bind(challenge).run();
  assert.equal((await accept()).status,401);
  await db.prepare("UPDATE s1_registration SET expires_at=unixepoch()+600 WHERE challenge=?").bind(challenge).run();
  await db.prepare("CREATE TRIGGER reject_confirmation BEFORE UPDATE OF confirmed_at ON s1_registration BEGIN SELECT RAISE(ABORT,'fixture'); END").run();
  assert.equal((await accept()).status,500);
  assert.equal(await db.prepare("SELECT count(*) n FROM sessions s JOIN s1_registration r ON s.actor=r.user_id WHERE s.kind='user'").first("n"),0);
  await db.prepare("DROP TRIGGER reject_confirmation").run();
  const responses=await Promise.all([accept(),accept()]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,401]);
  const success=responses.find(r=>r.ok);
  assert.equal((await success.json()).destination,"/publish");
  const active=success.headers.getSetCookie().find(x=>x.startsWith("jswb3_user=")).split(";")[0];
  assert.equal((await mf.dispatchFetch(origin+"/my",{headers:{Cookie:active},redirect:"manual"})).status,200);
  assert.equal((await gated(location)).status,303);
  const record=await db.prepare("SELECT terms_version,privacy_version,confirmed_at,challenge FROM s1_registration WHERE confirmed_at IS NOT NULL").first();
  assert.equal(record.terms_version,versions.terms);
  assert.equal(record.privacy_version,versions.privacy);
  assert.ok(record.confirmed_at>0&&record.challenge===null);
  assert.equal(await db.prepare("SELECT count(*) n FROM s1_registration WHERE user_id=1").first("n"),0);
  assert.equal((await login(code)).status,401);
  assert.equal(await db.prepare("SELECT count(*) n FROM users WHERE email=?").bind(email).first("n"),1);
  assert.equal((await get("/api/admin/users")).status,401);
  for(const path of ["/my/orders?match=12","/my/orders?tab=invites&q=12","/my/balance?view=activity&ref=12","/my/balance?view=requests"]){
    const res=await mf.dispatchFetch(origin+path,{redirect:"manual"});
    const login=new URL(res.headers.get("Location"),origin);
    assert.equal(login.searchParams.get("next"),path);
    const html=await (await mf.dispatchFetch(login.href)).text();
    assert.ok(html.includes('value="'+path.replaceAll("&","&amp;")+'"'));
  }
  for(const path of ["orders/invite","orders/accept","orders/resume","orders/reserve","matches/start","matches/quote","matches/confirm","withdrawals","listings"]){
    const r=await post("/api/"+path,{kind:"sell-account",network:"BEP20"});
    assert.equal(r.status,409,path);
    assert.equal((await r.json()).error,"launch_paused",path);
  }
  for(const path of ["/publish?kind=buy-account","/publish?kind=sell-account","/escrow?new=1"]){
    const r=await get(path);
    assert.equal(new URL(r.headers.get("Location"),origin).pathname,path.split("?")[0]);
    assert.ok([302,303].includes(r.status));
  }
  const app={regions:["CN","US"],category:"tools",package:"white",features:["h5"],tracking:"ad",days:"2"};
  const listings=[
    {...app,kind:"sell-app",price:"100"},
    {kind:"service",mode:"white",regions:["CN","US"],custom:[],tracking:"none",days:"2",price:"23.50"},
    {...app,kind:"buy-app",hours:"48",min:"10",max:"12"}
  ];
  const ids=[];
  for(const [i,item] of listings.entries()){
    const data={...item,submission:String(i+1).padStart(22,"0"),title:"Demo"+i,platform:"apple",
      channel:"telegram",contact:"@fixture",note:"example",warranty:"no",payer:"buyer"};
    assert.equal((await post("/api/listings",{...data,title:"  "})).status,400);
    assert.equal((await post("/api/listings",data)).status,201,item.kind);
    assert.equal((await post("/api/listings",{...data,title:"Changed"})).status,409);
    assert.equal((await post("/api/listings",data)).status,200);
    const path=item.kind==="buy-app"?"/demand":"/market";
    const id=await db.prepare("SELECT id FROM listings WHERE submission_key=?").bind(data.submission).first("id");
    ids.push(String(id));
    assert.ok((await (await get(path+"?q=Demo"+i)).text()).includes('href="/listings/'+id+'"'));
  }
  const guestSupport=async lang=>{
    const response=await mf.dispatchFetch(origin+"/support?lang="+lang);
    assert.equal(response.status,200);
    return response.text();
  };
  assert.match(await guestSupport("zh"),/暂未配置客服渠道/);
  await db.prepare("INSERT INTO operations(kind,payload,updated) VALUES('support',?,unixepoch())")
    .bind(JSON.stringify({email:"help@example.invalid",wechat:"demo",telegram:"<script>bad()</script>"})).run();
  const help=await guestSupport("en");
  assert.match(help,/mailto:help@example.invalid/);
  assert.match(help,/search for it in WeChat/);
  assert.doesNotMatch(help,/<script>bad/);
  const social=async()=>{
    const start=await get("/auth/github/start?next=/my");
    const state=new URL(start.headers.get("location")).searchParams.get("state");
    const Cookie=start.headers.get("set-cookie").split(";")[0];
    return mf.dispatchFetch(origin+"/auth/github/callback?code=fixture&state="+encodeURIComponent(state),{headers:{Cookie},redirect:"manual"});
  };
  const callback=await social();
  assert.equal(callback.status,303);
  assert.equal(callback.headers.get("location"),"/register/confirm?next=%2Fmy");
  const registration=callback.headers.getSetCookie().find(x=>x.startsWith("jswb3_registration=")).split(";")[0];
  assert.ok(!callback.headers.getSetCookie().some(x=>x.startsWith("jswb3_user=")));
  let page;
  if(process.env.JSWB3_S1_BROWSER==="1"){
    const {chromium}=createRequire(import.meta.url)("playwright");
    const browser=await chromium.launch({channel:"chrome",headless:true});
    t.after(()=>browser.close());
    const fresh=await browser.newPage({offline:true,serviceWorkers:"block",viewport:{width:390,height:844}});
    fresh.setDefaultTimeout(5000);
    await fresh.context().addCookies([{name:"jswb3_registration",value:registration.split("=")[1],url:origin,httpOnly:true,secure:true}]);
    await fresh.route("**/*",async route=>{
      const req=route.request();
      if(new URL(req.url()).origin!==origin)return route.abort();
      const res=await mf.dispatchFetch(req.url(),{method:req.method(),headers:await req.allHeaders(),body:req.postData()??undefined,redirect:"manual"});
      const headers=Object.fromEntries(res.headers);
      if(res.headers.has("set-cookie"))headers["set-cookie"]=res.headers.getSetCookie().join("\n");
      await route.fulfill({status:res.status,headers,body:await res.text()});
    });
    await fresh.goto(origin+callback.headers.get("location"));
    const registrationForm=fresh.locator('form[data-api="/api/user/confirm-registration"]');
    await registrationForm.locator("button").click();
    assert.equal(new URL(fresh.url()).pathname,"/register/confirm");
    for(const field of ["terms","privacy"])await registrationForm.locator('[name="'+field+'"]').check();
    await registrationForm.locator("button").click();
    await fresh.waitForURL(origin+"/my");
    assert.equal((await social()).headers.get("location"),"/my");
    await fresh.close();
    page=await browser.newPage({offline:true,serviceWorkers:"block"});
    await page.route("**/*",route=>route.abort());
  }
  if(page)for(const markup of [confirmation,englishConfirmation])for(const width of [320,390,750,1440]){
    await page.setViewportSize({width,height:850});
    await page.setContent(markup.replace(/<script [^>]*><\/script>/g,""));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
    assert.equal(await page.locator("form").evaluate(f=>f.checkValidity()),false);
    for(const field of ["terms","privacy"])await page.locator('[name="'+field+'"]').check();
    assert.equal(await page.locator("form").evaluate(f=>f.checkValidity()),true);
  }
  let count=0;
  for(const path of ["/",...ids.map(id=>"/listings/"+id),"/sitemap","/support","/terms","/privacy","/market","/demand","/publish","/publish?kind=sell-app","/publish?kind=buy-app","/publish?kind=service","/my","/my/listings","/my/balance","/my/orders?tab=invites","/escrow","/my/invitations","/my/cases"]){
    for(const locale of ["zh","en"]){
      const r=await get(path+(path.includes("?")?"&":"?")+"lang="+locale);
      assert.equal(r.status,200,path);
      const html=await r.text();
      assert.doesNotMatch(html,/href="\/escrow(?:\?|")|href="\/publish\?kind=\w+-account|action="\/api\/(withdrawals|orders\/(invite|accept|reserve|resume)|matches\/(start|quote|confirm))"/);
      // Only the explicit S1 prohibition may mention this category.
      const prohibition="S1 excludes developer account sales and purchases.";
      const termsPage=path==="/terms";
      if(termsPage)assert.ok(html.includes(locale==="en"?prohibition:"S1 暂不开放开发者账号买卖。"));
      assert.doesNotMatch(termsPage?html.replaceAll(prohibition,""):html,/可交易|Pay within 45 minutes|开发者账户|developer account/i);
      assert.ok(html.includes('href="/support"'),path);
      if(path.startsWith("/listings/"))assert.match(html,/仅展示|View only/);
      if(path==="/sitemap")assert.match(html,/href="\/publish\?kind=service"/);
      if(path==="/my/balance")assert.match(html,/view=requests/);
      if(page)for(const width of [320,390,750,1440]){
        await page.setViewportSize({width,height:850});
        await page.setContent(html.replace(/<script [^>]*><\/script>/g,""));
        assert.equal(await page.locator("html").getAttribute("lang"),locale==="en"?"en":"zh-CN");
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0,path+" "+locale+" "+width);
        await page.locator("#personal summary").click();
        assert.ok(await page.locator('#personal a[href="/my/listings"]').isVisible());
        count++;
      }
    }
  }
  for(const id of ids){
    assert.equal((await post("/api/listings/cancel",{id})).status,200);
    assert.equal((await mf.dispatchFetch(origin+"/listings/"+id)).status,404);
  }
  assert.equal(await db.prepare("SELECT count(*) n FROM invitations WHERE accepted_at IS NULL").first("n"),1);
  for(const table of ["orders","withdrawals","listing_matches"])
    assert.equal(await db.prepare("SELECT count(*) n FROM "+table).first("n"),0);
  if(page){
    t.diagnostic("browser layouts: "+count);
    const errors=[];
    let failLanguage=true;
    page.on("pageerror",err=>errors.push(err.message));
    // Route every request into the local Worker, never the public hostname.
    await page.route("**/*",async route=>{
      const u=new URL(route.request().url());
      if(u.origin!==origin||route.request().method()!=="GET")return route.abort();
      if(failLanguage&&u.pathname==="/api/language"){
        failLanguage=false;
        return route.fulfill({status:503,body:""});
      }
      const response=await get(u.pathname+u.search);
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
    });
    page.setDefaultTimeout(3000);
    for(const width of [320,390,750,1440]){
      await page.setViewportSize({width,height:850});
      await page.goto(origin+"/publish?kind=service&lang=zh");
      await page.locator("[data-listing-form] button[type=submit]").click();
      await page.waitForSelector('[aria-invalid="true"]');
      assert.ok(await page.locator('.field-error[role=alert]').isVisible());
      await page.locator('[name="title"]').fill("Demo");
      if(width===320){
        await page.locator("#language").click();
        await page.waitForSelector("#language-status");
        assert.equal(await page.locator("#language").isEnabled(),true);
        assert.equal(await page.locator('[name="title"]').inputValue(),"Demo");
      }
      await page.locator('[name="warranty"]').selectOption("yes");
      await page.locator('[name="warrantyDays"]').fill("8");
      for(const lang of ["en","zh-CN"]){
        await page.locator("#language").click();
        await page.waitForSelector('html[lang="'+lang+'"]');
        assert.equal(await page.locator("#language-status").count(),0);
        assert.equal(await page.locator('[name="title"]').inputValue(),"Demo");
        assert.equal(await page.locator('[name="warrantyDays"]').inputValue(),"8");
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
      }
      await page.locator('[name="warranty"]').selectOption("no");
      assert.equal(await page.locator('[name="warrantyDays"]').isDisabled(),true);
    }
    // Synthetic responses only. The real email handler is never invoked.
    let calls=0;
    await page.route("**/api/email/code",route=>{
      calls++;
      return route.fulfill({status:503,json:{error:"error"}});
    });
    await page.goto(origin+"/login?lang=en");
    const send=page.locator('form[data-api="/api/email/code"]');
    await send.locator('[name="email"]').fill("demo@example.invalid");
    await send.evaluate(form=>{form.requestSubmit();form.requestSubmit();});
    await send.locator('output[data-error="true"]').waitFor();
    assert.equal(calls,1);
    assert.equal(await send.locator("button").isEnabled(),true);
    assert.equal(await send.locator('[name="email"]').inputValue(),"demo@example.invalid");
    await send.locator("button").click();
    await page.waitForSelector('form[data-api="/api/email/code"]:not([aria-busy])');
    assert.equal(calls,2);
    const sign=page.locator("#login-email");
    await sign.locator("[name=email]").fill("demo@example.invalid");
    await sign.locator("[name=code]").fill("123456");
    let attempts=0;
    await page.route("**/api/user/login",route=>{
      attempts++;
      if(attempts===1)return route.fulfill({status:401,json:{error:"invalid_code"}});
      if(attempts===2)return route.fulfill({json:{ok:true,destination:"//example.invalid/"}});
      return route.fulfill({contentType:"text/html",body:"gateway unavailable"});
    });
    for(const expected of [/incorrect/,/unconfirmed/,/unconfirmed/]){
      await sign.locator("button").click();
      await page.waitForSelector("#login-email:not([aria-busy])");
      assert.match(await sign.locator("output").textContent(),expected);
      assert.equal(await sign.locator("button").isEnabled(),true);
      assert.equal(await sign.locator("[name=email]").inputValue(),"demo@example.invalid");
    }
    assert.equal(attempts,3);
    // Accelerate only the request deadline. Simulate a stalled response body.
    const stall=()=>page.evaluate(()=>{
      const timer=window.setTimeout,fetch=window.fetch;
      window.setTimeout=(fn,ms,...args)=>timer(fn,ms===20000||ms===30000?25:ms,...args);
      window.fetch=(_url,{signal})=>{
        window.fetch=fetch;
        window.setTimeout=timer;
        return Promise.resolve({ok:true,json:()=>new Promise((_,reject)=>
          signal.addEventListener("abort",()=>reject(signal.reason),{once:true}))});
      };
    });
    await stall();
    await sign.locator("button").click();
    await page.waitForSelector("#login-email:not([aria-busy])");
    assert.match(await sign.locator("output").textContent(),/unconfirmed/);
    assert.equal(attempts,3);
    // Mobile upload control on a synthetic case form. No case or image leaves the browser.
    const slots=[],batches=[];
    let submitted=0;
    await page.route("**/api/orders/evidence?*",route=>{
      const params=new URL(route.request().url()).searchParams;
      slots.push(params.get("slot"));
      batches.push(params.get("batch"));
      if(slots.length===2||slots.length===4)return route.abort("internetdisconnected");
      return route.fulfill({json:{ok:true}});
    });
    await page.route("**/api/orders/dispute",route=>{
      submitted++;
      return route.fulfill({json:{ok:true,destination:"/orders/5"}});
    });
    await page.setViewportSize({width:390,height:844});
    const markup='<form data-api="/api/orders/dispute"><input name="id" value="5"><textarea name="reason">test</textarea><input type="file" multiple><div class="previews"></div><button type="submit">submit</button><output></output></form>';
    const shell=await (await get("/login?lang=en")).text();
    await page.route(origin+"/fixture-upload",route=>route.fulfill({contentType:"text/html",body:shell.replace("<main>","<main>"+markup)}));
    await page.goto(origin+"/fixture-upload");
    await page.route(origin+"/orders/5",route=>route.fulfill({status:204}));
    const upload=page.locator('form[data-api="/api/orders/dispute"]');
    const files=["a.png","b.png"].map(name=>({name,mimeType:"image/png",buffer:Buffer.from("fixture")}));
    const sendFiles=async()=>{
      await upload.locator("button[type=submit]").click();
      await page.waitForSelector('form[data-api="/api/orders/dispute"]:not([aria-busy])');
    };
    await upload.locator('[type=file]').setInputFiles({...files[0],buffer:Buffer.alloc(0)});
    await sendFiles();
    assert.equal(slots.length+submitted,0);
    assert.equal(await upload.locator('[type=file]').getAttribute("aria-invalid"),"true");
    await upload.locator(".previews button").click();
    assert.equal(await upload.locator('[type=file]').evaluate(el=>el.files.length),0);
    const picker=upload.locator('[type=file]');
    await picker.setInputFiles([files[0],{...files[0],name:"extra.png"},files[1]]);
    await upload.getByRole("button",{name:"Remove image 2"}).click();
    assert.deepEqual(await picker.evaluate(el=>Array.from(el.files,f=>f.name)),["a.png","b.png"]);
    await page.context().setOffline(true);
    try{
      await sendFiles();
      assert.match(await upload.locator("output").textContent(),/Offline/);
      assert.equal(slots.length+submitted,0);
    }finally{await page.context().setOffline(false);}
    assert.equal(await picker.evaluate(el=>el.files.length),2);
    await stall();
    await sendFiles();
    assert.match(await upload.locator("output").textContent(),/Upload interrupted/);
    assert.equal(submitted,0);
    assert.equal(await upload.locator('[type=file]').isEnabled(),true);
    assert.equal(await upload.locator('[type=file]').evaluate(el=>el.files.length),2);
    await sendFiles();
    assert.match(await upload.locator("output").textContent(),/Upload interrupted/);
    assert.match(await upload.locator("output").textContent(),/Confirmed 1\/2/);
    assert.equal(submitted,0);
    await page.context().setOffline(true);
    try{
      await sendFiles();
      assert.match(await upload.locator("output").textContent(),/Confirmed 1\/2/);
      assert.equal(slots.length,2);
      assert.equal(submitted,0);
    }finally{await page.context().setOffline(false);}
    await upload.locator("[data-online-hint]").waitFor({timeout:3000});
    assert.match(await upload.locator("output").textContent(),/Retry manually/);
    assert.deepEqual(slots,["0","1"]);
    assert.equal(submitted,0);
    await sendFiles();
    assert.deepEqual(slots,["0","1","1"]);
    assert.equal(new Set(batches).size,1);
    assert.equal(submitted,1);
    await sendFiles();
    await page.evaluate(()=>{
      const now=Date.now;
      Date.now=()=>now()+3000001;
      window.dispatchEvent(new Event("online"));
      Date.now=now;
    });
    await page.evaluate(()=>{
      window.dispatchEvent(new Event("offline"));
      window.dispatchEvent(new Event("online"));
    });
    assert.match(await upload.locator("output").textContent(),/Resume expired/);
    assert.equal(await upload.locator("[data-online-hint]").count(),0);
    assert.equal(submitted,1);
    await upload.locator('[type=file]').setInputFiles(files.slice(1));
    assert.equal(await upload.locator("output").textContent(),"");
    await sendFiles();
    assert.notEqual(batches[3],batches[4]);
    assert.equal(submitted,2);
    await picker.setInputFiles(files.slice(1));
    await page.evaluate(()=>{
      const original=window.fetch;
      window.fetch=async(...args)=>{
        window.fetch=original;
        const res=await original(...args);
        const now=Date.now;
        window.savedClock=now;
        Date.now=()=>now()+3000001;
        return res;
      };
    });
    await sendFiles();
    assert.match(await upload.locator("output").textContent(),/Resume expired/);
    assert.equal(submitted,2);
    await page.evaluate(()=>{Date.now=window.savedClock;});
    await picker.setInputFiles([]);
    assert.equal(await upload.locator("output").textContent(),"");
    await upload.evaluate(form=>{
      form.requestSubmit();
      window.lockedDuringSubmit=form.elements.reason.disabled;
    });
    await page.waitForSelector('form[data-api="/api/orders/dispute"]:not([aria-busy])');
    assert.equal(await page.evaluate(()=>window.lockedDuringSubmit),true);
    assert.equal(await upload.locator("textarea").isEnabled(),true);
    assert.equal(await upload.locator("textarea").inputValue(),"test");
    await stall();
    await sendFiles();
    assert.match(await upload.locator("output").textContent(),/Case submission unconfirmed/);
    assert.equal(await upload.locator("output a").getAttribute("href"),"/orders/5");
    await page.locator("#language").click();
    await page.waitForSelector('html[lang="zh-CN"]');
    assert.equal(await upload.locator("output a").textContent(),"查看订单");
    assert.equal(await upload.locator("output a").getAttribute("href"),"/orders/5");
    assert.equal(await upload.locator("button[type=submit]").isDisabled(),true);
    await upload.evaluate(el=>el.requestSubmit());
    assert.equal(submitted,3);
    assert.deepEqual(errors,[]);
  }
});

test("S1 bilingual staging drafts match the app and prototype",()=>{
  const data=drafts();
  assert.equal(readFileSync("prototype/legal-drafts.js","utf8"),"window.s1Drafts="+JSON.stringify(data,null,2)+";\n");
  for(const key of ["terms","privacy"]){
    assert.ok(versions[key].startsWith("draft-0.6-"));
    for(const i of [1,2]){
      const body=data[key].rows.map(row=>row[i]).join(" ");
      assert.ok(body.includes("support@jswb3.dev"));
      assert.ok(!body.includes("privacy@jswb3.dev"));
      assert.ok(body.includes(i===1?"全球":"worldwide"));
      assert.ok(body.includes(i===1?"平台对外公布的运营方名称为 JSwb3 官方社区":"JSwb3 Official Community"));
      assert.ok(body.includes(i===1?"客服咨询与隐私请求":"support and privacy requests"));
      assert.ok(body.includes("https://t.me/jswb3dev"));
      assert.ok(body.includes(i===1?"S1 不提供交易担保":"S1 does not provide transaction guarantees"));
      assert.ok(body.includes("jswb3.dev"));
      assert.ok(body.includes(i===1?"北京时间 2026 年 12 月 30 日 S1":"30 December 2026, Beijing time (UTC+8)"));
    }
  }
});

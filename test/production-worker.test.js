import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {bundleS1} from "../scripts/build-s1.mjs";
import {baseline} from "../scripts/production-baseline.mjs";
import {approved,drafts} from "../scripts/s1-legal.mjs";

test("S1 release bundle: isolated email registration, approval, listing and closed routes",async t=>{
  let mail;
  const script=await bundleS1();
  const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script,d1Databases:["DB"],
    compatibilityDate:"2026-12-10",compatibilityFlags:["nodejs_compat"],
    bindings:{S1_PUBLIC:"true",AUTH_EMAIL_FROM:"no-reply@notify.jswb3.dev",AUTH_CODE_KEY:"fixture".repeat(8),RESEND_API_KEY:"fixture"},
    outboundService:async req=>{
      assert.equal(req.url,"https://api.resend.com/emails");
      mail=await req.json();
      return new Response(null,{status:200});
    }}));
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database("DB"),origin="https://jswb3.dev";
  let cookie="";
  const get=path=>mf.dispatchFetch(origin+path,{headers:{Cookie:cookie},redirect:"manual"});
  const post=(path,data)=>mf.dispatchFetch(origin+path,{method:"POST",headers:{Origin:origin,Cookie:cookie,"Content-Type":"application/json"},body:JSON.stringify(data)});
  // Freeze the database clock in the launch fixture only, including timestamp defaults.
  const fixed=Date.parse("2026-12-30T22:00:00+08:00")/1000;
  const freeze=statement=>statement.replaceAll("unixepoch()",String(fixed));
  const {statements}=baseline();
  for(let i=0;i<statements.length;i+=30) await db.batch(statements.slice(i,i+30).map(sql=>db.prepare(freeze(sql))));
  assert.equal((await get("/")).status,503);
  const sql=readFileSync("production/s1-review.sql","utf8").split("DROP TRIGGER")[0];
  await db.batch([db.prepare(freeze(sql)),db.prepare("DROP TRIGGER production_s0_lock")]);
  assert.equal((await get("/")).status,503);
  // This fixture models an already approved launch on the approved calendar day.
  await db.batch([
    db.prepare("INSERT INTO admins(username,password_hash,totp_ciphertext,last_totp_step,role_id) VALUES('owner','fixture','fixture',1,1),('reviewer','fixture','fixture',1,2)"),
    db.prepare("UPDATE admin_roles SET permissions='[\"launch.review\"]' WHERE id=2"),
    db.prepare("INSERT INTO launch_requests(base,applicant,action,reason,stage,members,trc,stopped) VALUES(0,1,'configure','fixture','S1','[]',0,'[]')"),
    db.prepare("INSERT INTO launch_decisions(request_id,reviewer,verdict,note) VALUES(1,2,'approve','fixture')")
  ]);
  for(const path of ["/","/login","/market","/demand","/support","/sitemap","/terms","/legal/privacy?lang=en"]){
    const res=await get(path);
    assert.equal(res.status,200,path);
    const html=await res.text();
    assert.doesNotMatch(html,/预发环境|Staging draft|href="\/(escrow|admin\/|my\/balance|my\/orders)"/);
    if(["/support","/terms","/legal/privacy?lang=en"].includes(path))assert.ok(html.includes("support@jswb3.dev"),path);
  }
  for(const path of ["/api/admin/staging-correction","/api/withdrawals","/api/orders/invite","/api/matches/start"])
    assert.equal((await post(path,{})).status,404);
  for(const path of ["/privacy","/privacy/","/my/balance","/admin/","/escrow","/auth/google/start"])assert.equal((await get(path)).status,404);
  const email="fixture@example.invalid";
  assert.equal((await post("/api/email/code",{email,purpose:"login"})).status,200);
  const signup=await post("/api/user/login",{email,method:"code",code:mail.text.match(/\b\d{6}\b/)[0]});
  assert.equal(signup.status,200);
  cookie=signup.headers.get("set-cookie").split(";")[0];
  const html=await (await get("/register/confirm")).text();
  assert.match(html,/href="\/legal\/privacy"/);
  assert.doesNotMatch(html,/审核稿|draft-|\(test\)/);
  const confirmation={terms:"on",privacy:"on",challenge:html.match(/name="challenge" value="([^"]+)"/)[1],
    termsVersion:approved().terms.version,privacyVersion:approved().privacy.version};
  const accept=patch=>post("/api/user/confirm-registration",{...confirmation,...patch});
  assert.equal((await accept({termsVersion:drafts().terms.version})).status,409);
  const res=await accept({});
  assert.equal(res.status,200);
  cookie=res.headers.get("set-cookie").split(";")[0];
  for(const path of ["/my","/publish","/my/listings"]){
    const page=await get(path);
    assert.equal(page.status,200);
    assert.doesNotMatch(await page.text(),/href="\/my\/(balance|orders|cases|invitations)"/);
  }
  const listing={kind:"service",mode:"white",regions:["CN","US"],custom:[],tracking:"none",days:"2",price:"23.50",submission:"1".repeat(22),
    title:"DemoS1",platform:"apple",channel:"telegram",contact:"@fixture",note:"example",warranty:"no",payer:"buyer"};
  assert.equal((await post("/api/listings",{...listing,kind:"sell-account"})).status,409);
  assert.equal((await post("/api/listings",listing)).status,201);
  assert.equal((await post("/api/listings",listing)).status,200);
  assert.match(await (await get("/market?q=DemoS1")).text(),/DemoS1/);
  assert.equal((await get("/listings/1")).status,200);
  assert.equal((await post("/api/listings/cancel",{id:"1"})).status,200);
  assert.doesNotMatch(await (await get("/market")).text(),/DemoS1/);
});

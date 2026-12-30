import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {generateKeyPair,exportJWK,SignJWT} from "jose";
import {baseline} from "../scripts/production-baseline.mjs";
import {bundleS1} from "../scripts/build-s1.mjs";
import {digest,randomToken} from "../apps/worker/auth/crypto.js";

test("isolated two-host release: role and session binding, approval, public health and rollback",async t=>{
  const {privateKey,publicKey}=await generateKeyPair("RS256");
  const jwk=await exportJWK(publicKey),aud="a".repeat(64),iss="https://fixture.cloudflareaccess.com";
  const fixed=Date.parse("2026-12-30T22:00:00+08:00")/1000;
  const freeze=s=>s.replaceAll("unixepoch()",String(fixed));
  const script=(await bundleS1({review:true})).replaceAll(/Date\.now\(\)(?= (?:<|>=) Date\.parse\("2026-12-3)/g,String(fixed*1000));
  const mf=new Miniflare(convertV4MiniflareOptions({script,modules:true,d1Databases:["DB"],compatibilityDate:"2026-12-10",compatibilityFlags:["nodejs_compat"],
    bindings:{OWNER_EMAIL:"owner@gmail.com",REVIEWER_EMAIL:"reviewer@gmail.com",ACCESS_TEAM:"fixture",ACCESS_AUD:aud,ENROLLMENT:"closed",ADMIN_TOTP_KEY:randomToken(),S1_PUBLIC:"true"},
    outboundService:async req=>{
      if(req.url.startsWith("https://jswb3.dev/")){
        assert.equal(req.headers.has("Cookie"),false);
        return new Response("original "+new URL(req.url).pathname);
      }
      assert.equal(req.url,iss+"/cdn-cgi/access/certs");return Response.json({keys:[{...jwk,kid:"local"}]})}}));
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database("DB"),{statements}=baseline();
  for(let i=0;i<statements.length;i+=30)await db.batch(statements.slice(i,i+30).map(s=>db.prepare(freeze(s))));
  await db.prepare(`INSERT INTO admin_roles(name,permissions) VALUES('Production launch reviewer','["launch.review"]')`).run();
  const origin="https://admin.jswb3.dev",sessions={};
  for(const [who,id,role] of [["owner",1,1],["reviewer",2,3]]){
    sessions[who]=randomToken();
    await db.prepare("INSERT INTO admins(id,username,password_hash,totp_ciphertext,last_totp_step,role_id) VALUES(?,?,'fixture','fixture',0,?)").bind(id,"production_"+who,role).run();
    await db.prepare("INSERT INTO sessions VALUES(?,'admin',?,?)").bind(await digest(sessions[who]),id,Math.max(fixed,Math.floor(Date.now()/1000))+600).run();
  }
  const call=async(who,path,body,session=who)=>{
    const jwt=await new SignJWT({email:who+"@gmail.com",aud,iss,sub:who,type:"app"}).setIssuedAt().setExpirationTime("5m").setProtectedHeader({alg:"RS256",kid:"local"}).sign(privateKey);
    return mf.dispatchFetch(origin+path,{method:body?"POST":"GET",headers:{Origin:origin,Cookie:"jswb3_admin="+sessions[session],"Content-Type":"application/json","Cf-Access-Jwt-Assertion":jwt},body:body?JSON.stringify(body):undefined});
  };
  const health=()=>mf.dispatchFetch("https://jswb3.dev/api/health");
  const publicPage=async path=>(await mf.dispatchFetch("https://jswb3.dev"+path,{headers:{Cookie:"fixture=private"}})).text();
  assert.equal(await publicPage("/"),"original /");
  assert.equal((await mf.dispatchFetch("https://jswb3.dev/login")).status,503);
  for(const who of ["owner","reviewer"]){
    assert.equal((await (await call(who,"/state")).json()).locked,1);
    assert.equal((await call(who,"/apply",{revision:0,target:"S1",reason:"locked"})).status,403);
    assert.equal((await call(who,"/decide",{revision:0,target:"S1",reason:"locked",id:1,verdict:"approve"})).status,403);
  }
  assert.equal((await health()).status,404);
  assert.equal((await db.prepare("SELECT count(*) n FROM launch_requests").first()).n,0);
  await db.batch([db.prepare(freeze(readFileSync("production/s1-review.sql","utf8").split("DROP TRIGGER")[0])),db.prepare("DROP TRIGGER production_s0_lock")]);
  assert.equal((await call("owner","/state",null,"reviewer")).status,403);
  assert.equal((await health()).status,404);
  for(const [revision,target] of [[0,"S1"],[1,"S0"]]){
    const body={revision,target,reason:"fixture",verdict:"approve"};
    assert.equal((await call("reviewer","/apply",body)).status,403);
    assert.equal((await call("owner","/apply",{...body,target:"S2"})).status,403);
    assert.equal((await call("owner","/apply",body)).status,200);
    body.id=(await (await call("reviewer","/state")).json()).pending.id;
    assert.equal((await call("owner","/decide",body)).status,403);
    assert.equal((await call("reviewer","/decide",body)).status,200);
    assert.equal(await publicPage("/privacy/"),"original /privacy/");
    assert.equal((await publicPage("/"))==="original /",target==="S0");
    assert.equal((await health()).status,target==="S1"?200:404);
    assert.equal((await call("reviewer","/decide",body)).status,403);
  }
});

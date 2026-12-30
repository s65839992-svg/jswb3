import test from "node:test";
import assert from "node:assert/strict";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {generateKeyPair,exportJWK,SignJWT} from "jose";
import {baseline} from "../scripts/production-baseline.mjs";
import {bundleAdmin} from "../scripts/build-admin.mjs";
import {totp,randomToken} from "../apps/worker/auth/crypto.js";
test("private S0 enrollment uses signed identities, isolated cookies and restricted roles",async t=>{
  const {privateKey,publicKey}=await generateKeyPair("RS256");
  const jwk=await exportJWK(publicKey),aud="a".repeat(64),iss="https://fixture.cloudflareaccess.com";
  const mf=new Miniflare(convertV4MiniflareOptions({script:await bundleAdmin(),modules:true,d1Databases:["DB"],compatibilityDate:"2026-12-10",compatibilityFlags:["nodejs_compat"],
    bindings:{OWNER_EMAIL:"owner@gmail.com",REVIEWER_EMAIL:"reviewer@gmail.com",ACCESS_TEAM:"fixture",ACCESS_AUD:aud,ENROLLMENT:"open",ADMIN_TOTP_KEY:randomToken()},
    outboundService:async req=>{assert.equal(req.url,iss+"/cdn-cgi/access/certs");return Response.json({keys:[{...jwk,kid:"local"}]})}}));
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database("DB"),{statements}=baseline();
  for(let i=0;i<statements.length;i+=30)await db.batch(statements.slice(i,i+30).map(s=>db.prepare(s)));
  await db.prepare(`INSERT INTO admin_roles(name,permissions) VALUES('Production launch reviewer','["launch.review"]')`).run();
  const origin="https://admin.jswb3.dev",password="local-only-password";
  const call=async(name,path="/",body,cookie="")=>{
    const jwt=await new SignJWT({email:name+"@gmail.com",aud,iss,sub:name,type:"app"}).setIssuedAt().setExpirationTime("5m").setProtectedHeader({alg:"RS256",kid:"local"}).sign(privateKey);
    return mf.dispatchFetch(origin+path,{method:body?"POST":"GET",headers:{Origin:origin,Cookie:cookie,"Content-Type":"application/json","Cf-Access-Jwt-Assertion":jwt},body:body?JSON.stringify(body):undefined});
  };
  assert.equal((await mf.dispatchFetch(origin+"/")).status,403);
  assert.equal((await mf.dispatchFetch("https://jswb3.dev/")).status,503);
  assert.equal((await call("other")).status,403);
  for(const [name,role] of [["owner",1],["reviewer",3]]){
    assert.match(await (await call(name)).text(),/data-mode="setup"/);
    const start=await call(name,"/setup",{password,roleId:2});
    assert.equal(start.status,200);
    const {secret}=await start.json(),cookie=start.headers.get("Set-Cookie").split(";")[0];
    const code=await totp(secret,Math.floor(Date.now()/30000));
    assert.equal((await call(name==="owner"?"reviewer":"owner","/confirm",{code},cookie)).status,403);
    assert.equal((await call(name,"/confirm",{code},cookie)).status,200);
    assert.equal((await call(name,"/setup",{password})).status,403);
    assert.equal((await db.prepare("SELECT role_id FROM admins WHERE username=?").bind("production_"+name).first()).role_id,role);
    await db.prepare("UPDATE admins SET last_totp_step=0 WHERE role_id=?").bind(role).run();
    const login=await call(name,"/login",{password,code});
    assert.equal(login.status,200);
    const session=login.headers.get("Set-Cookie").split(";")[0];
    assert.match(await (await call(name,"/",null,session)).text(),/data-mode="signed"/);
    assert.doesNotMatch(await (await call(name==="owner"?"reviewer":"owner","/",null,session)).text(),/data-mode="signed"/);
    assert.equal((await call(name,"/launch",{stage:"S1"},session)).status,403);
    await db.prepare("UPDATE admins SET enabled=0 WHERE role_id=?").bind(role).run();
    assert.equal((await call(name,"/",null,session)).status,403);
  }
  assert.equal((await db.prepare("SELECT count(*) n FROM admin_audit WHERE action='admin.create'").first()).n,2);
});

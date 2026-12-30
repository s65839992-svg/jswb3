import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPair,SignJWT} from "jose";
import {adminIdentity} from "../production/admin-access.mjs";

test("private admin gate rejects forged headers, wrong application, expired and unlisted identities",async()=>{
  const {publicKey,privateKey}=await generateKeyPair("RS256");
  const env={ACCESS_TEAM:"fixture",ACCESS_AUD:"a".repeat(64),OWNER_EMAIL:"owner@gmail.com",REVIEWER_EMAIL:"reviewer@gmail.com"};
  const now=Math.floor(Date.now()/1000);
  const check=async(overrides={},config=env,host="admin.jswb3.dev")=>{
    const jwt=await new SignJWT({iss:"https://fixture.cloudflareaccess.com",aud:env.ACCESS_AUD,sub:"fixture",type:"app",iat:now,exp:now+60,email:env.OWNER_EMAIL,...overrides})
      .setProtectedHeader({alg:"RS256"}).sign(privateKey);
    return adminIdentity(new Request("https://"+host,{headers:{"Cf-Access-Jwt-Assertion":jwt,"Cf-Access-Authenticated-User-Email":env.OWNER_EMAIL}}),config,()=>publicKey);
  };
  assert.equal(await check(),"owner");
  assert.equal(await check({email:env.REVIEWER_EMAIL}),"reviewer");
  for(const payload of [{iss:"https://other.cloudflareaccess.com"},{aud:"b".repeat(64)},{email:"other@gmail.com"},{exp:now-1},{type:"service_token"}])
    assert.equal(await check(payload),null);
  assert.equal(await check({},{...env,REVIEWER_EMAIL:"ow.ner@gmail.com"}),null);
  assert.equal(await check({},env,"jswb3.dev"),null);
  assert.equal(await adminIdentity(new Request("https://admin.jswb3.dev",{headers:{"Cf-Access-Authenticated-User-Email":env.OWNER_EMAIL}}),env),null);
});

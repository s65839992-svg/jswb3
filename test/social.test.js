import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { exportPKCS8, jwtVerify, exportJWK, generateKeyPair, SignJWT } from "jose";
import { digest, randomToken } from "../apps/worker/auth/crypto.js";

test("Four social providers use separate identities and one-use browser-bound callbacks", async t => {
  const origin = "https://jswb3-staging.bitmorgan.workers.dev", bindings = {};
  Object.assign(bindings,{AUTH_EMAIL_FROM:"staging@example.test",RESEND_API_KEY:randomToken(),AUTH_CODE_KEY:randomToken()});
  let lastMail;
  const names = ["apple", "telegram", "github", "x"];
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const keys = [{ ...await exportJWK(publicKey), kid: "test" }];
  for (const name of [...names, "wechat", "qq", "google"]) {
    const prefix = name.toUpperCase();
    bindings[prefix + "_CLIENT_ID"] = name;
    bindings[prefix + "_CLIENT_SECRET"] = randomToken();
    bindings[prefix + "_REDIRECT_URI"] = origin + "/auth/" + name + "/callback";
  }
  const signing=await generateKeyPair("ES256",{extractable:true});
  delete bindings.APPLE_CLIENT_SECRET;
  bindings.APPLE_TEAM_ID="ABCDE12345";
  bindings.APPLE_KEY_ID="12345ABCDE";
  bindings.APPLE_PRIVATE_KEY=(await exportPKCS8(signing.privateKey)).replaceAll("\n","\\n");
  let claims={},appleSub="123";
  let params, invalid = false, badNonce=false, signed=0;
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true, scriptPath: ".cloudflare/output/v1/workers/default/bundle/index.js",
    compatibilityDate: "2026-12-10", compatibilityFlags: ["nodejs_compat"], d1Databases: ["DB"], bindings,
    outboundService: async request => {
      const url = new URL(request.url);
      if(url.hostname==="api.resend.com"){
        lastMail=await request.json();
        return Response.json({id:"demo"});
      }
      if (url.pathname.endsWith("/keys") || url.pathname.endsWith("/jwks.json")) return Response.json({ keys });
      if (url.pathname === "/user") return Response.json({ id: 123 });
      if (url.pathname === "/2/users/me") return Response.json({ data: { id: "123" } });
      const form = new URLSearchParams(await request.text()), id = form.get("client_id");
      assert.equal(form.get("redirect_uri"), bindings[id.toUpperCase() + "_REDIRECT_URI"]);
      if (["github", "x", "telegram"].includes(id)) {
        assert.equal(await digest(form.get("code_verifier")), params.get("code_challenge"));
      }
      if (id==="apple") {
        const {payload,protectedHeader}=await jwtVerify(form.get("client_secret"),signing.publicKey,{
          algorithms:["ES256"],audience:"https://appleid.apple.com",issuer:bindings.APPLE_TEAM_ID,subject:id
        });
        assert.equal(protectedHeader.kid,bindings.APPLE_KEY_ID);
        assert.equal(payload.exp-payload.iat,300);
        signed++;
      }
      if (id === "apple" || id === "telegram") {
        const id_token = await new SignJWT({ ...claims, nonce: badNonce?"wrong":params.get("nonce") }).setProtectedHeader({ alg: "RS256", kid: "test" })
          .setIssuedAt().setExpirationTime("5m").setAudience(invalid ? "other" : id)
          .setIssuer(url.origin).setSubject(id==="apple"?appleSub:"123").sign(privateKey);
        return Response.json({ id_token });
      }
      return Response.json({ access_token: randomToken() });
    },
  }));
  t.after(() => runtime.dispose());
  const db = await runtime.getD1Database("DB");
  for (const file of (await readdir("migrations")).filter(f => f.endsWith(".sql")).sort()) {
    const sql = await readFile("migrations/" + file, "utf8");
    const statements = sql.split(/(CREATE TRIGGER[\s\S]*?^END;)/gm).flatMap(block =>
      block.startsWith("CREATE TRIGGER") ? [block] : block.split(";").map(statement => statement.trim()).filter(Boolean));
    await db.batch(statements.map(statement => db.prepare(statement)));
  }
  const get = (path, cookie = "") => runtime.dispatchFetch(origin + path, { headers: { Cookie: cookie }, redirect: "manual" });
  const login = await (await get("/login")).text();
  assert.doesNotMatch(login, /auth\/(google|qq|wechat)\/start|>QQ<|>微信<|>WeChat</);
  assert.match(login,/disabled>Google.*Apple ID.*Telegram.*GitHub.*>X</s);
  assert.ok(!login.includes("PRIVATE KEY") && !login.includes(bindings.APPLE_TEAM_ID));
  assert.match(login, /disabled>Google<small>.*暂不可用/);
  assert.match(await (await get("/login?lang=en")).text(), /disabled>Google<small>.*Unavailable/);
  for (const action of ["start", "callback"]) {
    for (const removed of ["qq", "wechat"]) assert.equal((await get("/auth/" + removed + "/" + action)).status, 404);
    assert.equal((await get("/auth/google/" + action)).status, 503);
  }
  for (const name of names) {
    assert.ok(login.includes("/auth/" + name + "/start"));
    async function run(expected,matched=false) {
      const path = "/auth/" + name;
      const start = await get(path + "/start?next=%2Fpublish");
      assert.equal(start.status, 303);
      params = new URL(start.headers.get("Location")).searchParams;
      const cookie = start.headers.get("Set-Cookie").split(";")[0];
      const callback = path + "/callback?code=demo&state=" + params.get("state");
      assert.equal((await get(callback)).status, 400);
      const submit=()=> name!=="apple"?get(callback,cookie):runtime.dispatchFetch(origin+path+"/callback",{
        method:"POST",headers:{Cookie:cookie,"Content-Type":"application/x-www-form-urlencoded",Origin:"https://appleid.apple.com"},
        body:new URLSearchParams({code:"demo",state:params.get("state"),user:JSON.stringify({email:"untrusted@example.test"})}).toString(),
        redirect:"manual"
      });
      if(name==="apple"){
        assert.equal(params.get("scope"),"email");
        assert.equal(params.get("response_mode"),"form_post");
        assert.match(start.headers.get("Set-Cookie"),/SameSite=None; Secure/);
      }
      const response = await submit();
      assert.equal(response.status, expected, name);
      assert.equal((await submit()).status, 400);
      if (expected === 303) {
        assert.equal(response.headers.get("Location"), "/publish");
        const session = response.headers.getSetCookie()[0].split(";")[0];
        const profile=await get("/api/user/publish-eligibility",session);
        assert.equal(profile.status,matched?200:403);
        if(matched) assert.equal((await profile.json()).uid,matched);
        return session;
      }
    }
    if (["apple", "telegram"].includes(name)) {
      invalid = true;
      await run(502);
      invalid = false;
    }
    if(name==="apple"){
      badNonce=true;
      await run(502);
      badNonce=false;
    }
    const oldSession=await run(303);
    await run(303);
    if(name==="apple"){
      await db.prepare("INSERT INTO users(email,registration_method,created_at) VALUES ('original@example.test','email',unixepoch()),('other@example.test','email',unixepoch())").run();
      claims={email:"ORIGINAL@example.test",email_verified:"true",is_private_email:"false"};
      await run(303,"U00146");
      assert.equal((await get("/api/user/publish-eligibility",oldSession)).status,401);
      assert.equal(await db.prepare("SELECT count(*) n FROM apple_link_history").first("n"),1);
      claims={};
      await run(303,"U00146");
      appleSub="fresh";
      claims={email:"other@example.test",email_verified:true};
      await db.prepare("UPDATE users SET frozen=1 WHERE id=147").run();
      await run(403);
      await db.prepare("UPDATE users SET frozen=0 WHERE id=147").run();
      await run(303,"U00147");
      appleSub="conflict";
      await run(403);
      appleSub="relay";
      claims.is_private_email=true;
      await run(303);
      appleSub="unverified";
      claims={email:"original@example.test",email_verified:false};
      await run(303);
      await db.prepare("UPDATE users SET username='protected' WHERE id=(SELECT user_id FROM oauth_identities WHERE provider='apple' AND subject='unverified')").run();
      await db.prepare("INSERT INTO users(email,registration_method,created_at) VALUES ('protected@example.test','email',unixepoch())").run();
      claims={email:"protected@example.test",email_verified:true};
      await run(303);
      assert.equal(await db.prepare("SELECT count(*) n FROM apple_link_history").first("n"),1);
      claims={};
    }
    await db.prepare("UPDATE users SET frozen=1 WHERE registration_method=?").bind(name).run();
    await run(403);
  }
  assert.equal(signed,13);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM users").first()).n, names.length+5);
  assert.equal((await db.prepare("SELECT COUNT(DISTINCT user_id) n FROM oauth_identities").first()).n, names.length+3);
  const post=(path,cookie,body)=>runtime.dispatchFetch(origin+path,{method:"POST",headers:{
    Origin:origin,Cookie:cookie,"Content-Type":"application/json"},body:JSON.stringify(body),redirect:"manual"});
  const endpoint="/api/user/link-existing";
  for(const provider of names){
    const id=await db.prepare("SELECT id FROM users WHERE registration_method=? AND username='' AND id IN (SELECT user_id FROM oauth_identities WHERE provider=?) LIMIT 1").bind(provider,provider).first("id");
    await db.prepare("UPDATE users SET frozen=0 WHERE id=?").bind(id).run();
    const session=async()=>{
      const token=randomToken();
      await db.prepare("INSERT INTO sessions VALUES (?,'user',?,unixepoch()+600)").bind(await digest(token),id).run();
      return "jswb3_user="+token;
    };
    const first=await session(),second=await session();
    const profile=await (await get("/my",first)).text();
    assert.match(profile,/id="link-existing"/);
    assert.match(profile,/绑定新邮箱/);
    assert.match(profile,/href="#link-existing"/);
    const fields={provider,expectedUser:"U"+String(id).padStart(5,"0"),email:"protected@example.test",confirm:"yes"};
    const send=async()=>{
      assert.equal((await post("/api/email/code",first,{...fields,purpose:"link"})).status,200);
      assert.match(lastMail.text,/关联/);
      return lastMail.text.match(/\d{6}/)[0];
    };
    if(provider==="apple"){
      const conflict={...fields,email:"original@example.test",purpose:"link"};
      assert.equal((await post("/api/email/code",first,conflict)).status,200);
      const conflictCode=lastMail.text.match(/\d{6}/)[0];
      assert.equal((await post(endpoint,first,{...conflict,code:conflictCode})).status,409);
      assert.equal((await post(endpoint,first,{...conflict,code:conflictCode})).status,401);
    }
    const code=await send();
    assert.equal((await post(endpoint,second,{...fields,code})).status,401);
    if(provider==="apple") assert.equal((await post("/api/user/bind",first,{...fields,code})).status,401);
    assert.equal((await post(endpoint,first,{...fields,code,confirm:"no"})).status,400);
    const result=await post(endpoint,first,{...fields,code});
    assert.equal(result.status,200);
    const linked=result.headers.getSetCookie()[0].split(";")[0];
    assert.equal((await (await get("/api/user/publish-eligibility",linked)).json()).email,fields.email);
    assert.equal((await post(endpoint,first,{...fields,code})).status,401);
    assert.equal((await get("/my",second)).status,303);
    assert.equal(await db.prepare("SELECT count(*) n FROM social_link_history WHERE old_user=? AND provider=?").bind(id,provider).first("n"),1);
  }
  assert.equal(await db.prepare("SELECT count(DISTINCT new_user) n FROM social_link_history").first("n"),2);
  assert.equal(await db.prepare("SELECT count(DISTINCT provider) n FROM social_link_history WHERE new_user=(SELECT id FROM users WHERE email='protected@example.test')").first("n"),4);
});

test("Apple signing accepts equivalent PKCS8 encodings and rejects malformed keys",async()=>{
  const {appleSettings,appleSecret}=await import("../apps/worker/auth/apple.js");
  const pair=await generateKeyPair("ES256",{extractable:true});
  const pem=await exportPKCS8(pair.privateKey);
  const settings=value=>appleSettings({APPLE_TEAM_ID:"12345ABCDE",APPLE_KEY_ID:"ABCDE12345",APPLE_PRIVATE_KEY:value});
  for(const text of [pem,JSON.stringify(pem),pem.replaceAll("\n"," "),btoa(pem),pem.split("-----")[2].trim()]){
    const jwt=await appleSecret(settings(text),"test.service");
    await jwtVerify(jwt,pair.publicKey,{algorithms:["ES256"],subject:"test.service",audience:"https://appleid.apple.com"});
  }
  assert.equal(settings("not a signing key"),null);
  await assert.rejects(appleSecret(settings("-----BEGIN PRIVATE KEY-----AAAA-----END PRIVATE KEY-----"),"test.service"));
});

test("Apple diagnostic categories distinguish missing, unverified and private addresses",async()=>{
  const {appleMailbox}=await import("../apps/worker/auth/apple.js");
  for (const [claims,reason] of [
    [{},"missing"],[{email:"untrusted@example.test"},"unverified"],
    [{email:"invalid",email_verified:true},"invalid"],
    [{email:"masked@privaterelay.appleid.com",email_verified:"true"},"relay"],
    [{email:"hidden@example.test",is_private_email:true,email_verified:true},"relay"]
  ]) assert.deepEqual(appleMailbox(claims),{email:null,reason});
});

import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {randomToken,newTotpSecret,encryptTotp,hashPassword,totp} from "../apps/worker/auth/crypto.js";

test("S1 staging role profiles through login, revocation and audit in an isolated Worker",async t=>{
  const key=randomToken();
  const mf=new Miniflare(convertV4MiniflareOptions({
    modules:true,script:readFileSync(".cloudflare/output/v1/workers/default/bundle/index.js","utf8"),
    d1Databases:["DB"],compatibilityDate:"2026-12-10",compatibilityFlags:["nodejs_compat"],
    bindings:{ADMIN_TOTP_KEY:key},outboundService:()=>{throw Error("external access disabled");}
  }));
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database("DB");
  for(const file of readdirSync("migrations").filter(x=>x.endsWith(".sql")).sort()){
    const statements=readFileSync("migrations/"+file,"utf8").split(/(CREATE TRIGGER[\s\S]*?^END;)/gm)
      .flatMap(s=>s.startsWith("CREATE TRIGGER")?[s]:s.split(";").map(x=>x.trim()).filter(Boolean));
    await db.batch(statements.map(q=>db.prepare(q)));
  }
  const origin="https://jswb3-staging.bitmorgan.workers.dev";
  const request=(path,cookie="",body)=>mf.dispatchFetch(origin+path,{
    redirect:"manual",headers:{Origin:origin,Cookie:cookie,"Content-Type":"application/json"},
    ...(body?{method:"POST",body:JSON.stringify(body)}:{})
  });
  // Only permission combinations from the read-only inventory. All identities are ephemeral.
  const profiles=[
    ["users.read","users.write","audit.read","listings.manage","payments.read","disputes.manage",
      "finance.read","withdrawals.review","withdrawals.manage","orders.read","settings.manage",
      "payments.review","users.security","orders.reprice","admins.manage","payments.correct","parameters.manage"],
    ["users.read"],["finance.read","withdrawals.review"],["finance.read","withdrawals.manage"]
  ];
  const support={kind:"support",action:"save",id:0,email:"desk@example.invalid",
    wechat:"desk-fixture",qq:"1234567",telegram:"fixture_desk",whatsapp:"+12025550123"};
  let owner;
  for(const [i,permissions] of profiles.entries()){
    const id=i+1,username="staff"+id,password=randomToken(),secret=newTotpSecret();
    await db.prepare("INSERT INTO admin_roles(id,name,permissions) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET permissions=excluded.permissions")
      .bind(id,"Profile"+id,JSON.stringify(permissions)).run();
    await db.prepare("INSERT INTO admins(id,username,password_hash,totp_ciphertext,last_totp_step,role_id) VALUES(?,?,?,?,0,?)")
      .bind(id,username,await hashPassword(password),await encryptTotp(key,secret,username),id).run();
    const login=await request("/api/admin/login","",{username,password,code:await totp(secret,Math.floor(Date.now()/30000))});
    assert.equal(login.status,200);
    const session=login.headers.get("set-cookie").split(";")[0];
    if(!i)owner=session;
    for(const [route,grant] of Object.entries({users:"users.read",withdrawals:"finance.read",audit:"audit.read",settings:"settings.manage",admins:"admins.manage"})){
      assert.equal((await request("/admin/"+route,session)).status,permissions.includes(grant)?200:403,username+" "+route);
    }
    if(!i){
      assert.equal((await request("/api/admin/settings",owner,support)).status,200);
      for(const lang of ["zh","en"]){
        const html=await (await request("/support?lang="+lang)).text();
        for(const value of ["mailto:desk@example.invalid","desk-fixture","uin=1234567","https://t.me/fixture_desk","https://wa.me/12025550123"])
          assert.ok(html.includes(value));
      }
      continue;
    }
    assert.equal((await request("/api/admin/settings",session,support)).status,403);
    const body={id,roleId:id,enabled:false};
    assert.equal((await request("/api/admin/account",session,body)).status,403);
    assert.equal((await request("/api/admin/account",owner,body)).status,200);
    assert.equal(await db.prepare("SELECT count(*) n FROM sessions WHERE kind='admin' AND actor=?").bind(id).first("n"),0);
    assert.ok([401,403,302,303].includes((await request(i===1?"/admin/users":"/admin/withdrawals",session)).status));
    const audit=await db.prepare("SELECT admin_id,target FROM admin_audit WHERE action='admin.disable' ORDER BY id DESC LIMIT 1").first();
    assert.deepEqual(audit,{admin_id:1,target:"A"+String(id).padStart(5,"0")+" role "+id+" → "+id+" enabled 1 → 0"});
  }
  const id=await db.prepare("SELECT id FROM operations WHERE kind='support'").first("id");
  assert.equal((await request("/api/admin/settings",owner,{kind:"support",action:"delete",id})).status,200);
  assert.doesNotMatch(await (await request("/support")).text(),/desk@example.invalid/);
  const log=await db.prepare("SELECT action FROM admin_audit WHERE action LIKE 'support.%' ORDER BY id").all();
  assert.deepEqual(log.results.map(row=>row.action),["support.save","support.delete"]);
});

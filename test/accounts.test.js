import { participantMatches } from "../apps/matching/store.js";
import { settleDue } from "../apps/orders/fulfillment.js";
import { configurations, scan, expireUnreserved } from "../apps/orders/chain.js";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { randomToken, totp } from "../apps/worker/auth/crypto.js";

const origin = "https://jswb3-staging.bitmorgan.workers.dev";


test("Worker accounts, D1, OAuth and admin permissions", async t => {
  // Ephemeral values for the isolated Worker and its mocked outbound services.
  const password = randomToken(), replacement = randomToken(), accessToken = randomToken();
  let sent;
  const notices = new Map();
  const deliveriesByKey = new Map();
  let google = { sub: "google-test-subject", email: "google@example.test", email_verified: true };
  const fixture = {
    AUTH_CODE_KEY: randomToken(),
    AUTH_EMAIL_FROM: "staging@example.test",
    RESEND_API_KEY: randomToken(),
    GOOGLE_OAUTH_ENABLED: "true", // Only in this isolated mock.
    GOOGLE_CLIENT_ID: randomToken(),
    GOOGLE_CLIENT_SECRET: randomToken(),
    GOOGLE_REDIRECT_URI: origin + "/auth/google/callback",
    ADMIN_TOTP_KEY: randomToken(),
    ADMIN_BOOTSTRAP_TOKEN: randomToken(),
  };
  for (const network of ["TRC20","BEP20"]) {
    fixture[network+"_TOKEN"]="0x"+"a".repeat(40);
    fixture[network+"_ADDRESS"]="0x"+"b".repeat(40);
    fixture[network+"_RPC"]=network==="TRC20"?"https://nile.example/jsonrpc":"https://bsc.example";
    fixture[network+"_START_BLOCK"]="90";
  }
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    scriptPath: ".cloudflare/output/v1/workers/default/bundle/index.js",
    compatibilityDate: "2026-12-10",
    compatibilityFlags: ["nodejs_compat"],
    d1Databases: ["DB"],
    bindings: fixture,
    outboundService: async request => {
      const url = new URL(request.url);
      if (["bsc.example","bsc-testnet.drpc.org"].includes(url.hostname)) return globalThis.fetch(request.url,{body:await request.text()});
      if (url.hostname === "api.resend.com") {
        const mail = await request.json();
        assert.equal(mail.from,"JSwb3 <staging@example.test>");
        assert.ok(mail.html.includes("cid:jswb3-logo") && mail.text.length>0);
        assert.equal(mail.attachments[0].content_id,"jswb3-logo");
        if (mail.subject.includes("验证码") || mail.subject.includes("verification code")) sent = mail;
        else {
          const key=request.headers.get("Idempotency-Key");
          deliveriesByKey.set(key,(deliveriesByKey.get(key)??0)+1);
          notices.set(key,mail);
        }
        return Response.json({ id: "test-email" });
      }
      if (url.hostname === "oauth2.googleapis.com") {
        const fields = await request.formData();
        assert.ok(fields.get("code_verifier"));
        assert.equal(fields.get("redirect_uri"), fixture.GOOGLE_REDIRECT_URI);
        return Response.json({ access_token: accessToken });
      }
      if (url.hostname === "openidconnect.googleapis.com") {
        assert.equal(request.headers.get("Authorization"), "Bearer " + accessToken);
        return Response.json(google);
      }
      throw new Error("Unexpected outbound request");
    },
  }));
  t.after(() => runtime.dispose());
  const db = await runtime.getD1Database("DB");
  for (const filename of ["0001_staging_health.sql", "0002_accounts.sql", "0002_accounts.sql", "0003_listings.sql", "0004_listing_matches.sql", "0005_orders.sql", "0006_fulfillment.sql","0007_withdrawals.sql","0008_payment_window.sql","0009_admin.sql","0010_payment_corrections.sql","0011_admin_history.sql","0012_admin_edits.sql","0013_owner_permissions.sql","0014_delivery_cycles.sql","0015_parameters.sql","0016_quote_cents.sql","0017_payout_wallets.sql","0018_payout_recovery.sql","0019_payment_lookup.sql","0020_deposit_actions.sql","0021_staging_corrections.sql","0022_apple_link.sql","0023_social_email_link.sql","0024_notification_queue.sql","0025_paid_events.sql","0026_monitor_state.sql","0027_launch_policy.sql","0028_launch_reviews.sql","0029_s1_registration.sql"]) {
    const sql = await readFile("migrations/" + filename, "utf8");
    const statements = sql.split(/(CREATE TRIGGER[\s\S]*?^END;)/gm).flatMap(block =>
      block.startsWith("CREATE TRIGGER") ? [block] : block.split(";").map(statement => statement.trim()).filter(Boolean));
    await db.batch(statements.map(statement => db.prepare(statement)));
  }

  function browser() {
    const cookies = new Map();
    return async (path, { body, status = 200, csrf = origin, useCookies = true } = {}) => {
      const headers = new Headers();
      if (useCookies) headers.set("Cookie", [...cookies.values()].join("; "));
      if (body) {
        headers.set("Origin", csrf);
        headers.set("Content-Type", "application/json");
      }
      const response = await runtime.dispatchFetch(origin + path, {
        method: body ? "POST" : "GET", headers, body: body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined, redirect: "manual",
      });
      for (const value of response.headers.getSetCookie()) {
        const pair = value.split(";")[0];
        cookies.set(pair.split("=")[0], pair);
      }
      const accepted=Array.isArray(status)?status:[status];
      if (!accepted.includes(response.status)) assert.fail(path+": "+await response.text());
      return response;
    };
  }

  const user = browser();
  const anonymous = browser();
  const emptyHome = await (await anonymous("/")).text();
  assert.match(emptyHome, /暂无发布记录/);
  assert.match(emptyHome, /href="\/login"/);
  assert.doesNotMatch(emptyHome, /529[.]50/);
  assert.match(await (await anonymous("/sitemap.xml")).text(), /market<\/loc>/);
  const email = "user@example.test";
  const payload = { email, method: "code", destination: "/publish" };
  await user("/my", { status: 303 });
  await user("/api/user/publish-eligibility", { status: 401 });
  await user("/api/email/code", { body: { email, purpose: "login" }, csrf: "https://unrelated.example", status: 403 });
  await user("/api/email/code", { body: { email, purpose: "login" } });
  assert.equal(sent.to[0], email);
  let code = sent.text.match(/\d{6}/)[0];
  await user("/api/user/login", { body: { ...payload, code: code === "000000" ? "000001" : "000000" }, status: 401 });
  const login = await user("/api/user/login", { body: { ...payload, code } });
  assert.equal((await login.json()).destination, "/publish");
  await anonymous("/api/user/login", { body: { ...payload, code }, status: 401 });
  assert.deepEqual(await (await user("/api/user/publish-eligibility")).json(), { uid: "U00145", email });
  await user("/api/email/code", { body: { email, purpose: "login" } });
  code = sent.text.match(/\d{6}/)[0];
  await anonymous("/api/user/login", { body: { ...payload, code } });
  assert.equal((await (await anonymous("/api/user/publish-eligibility")).json()).uid, "U00145");
  await user("/api/user/profile", { body: { username: "<account>", accountLabel: "market label" } });
  const profileHtml = await (await user("/my?lang=en")).text();
  assert.match(profileHtml, /My account/);
  const counters=async client=>{
    const html=await (await client("/my")).text();
    return Object.fromEntries([...html.matchAll(/href="\/my\/(\w+)"><span[^>]*>[^<]*<\/span><b>(\d+\/\d+)<\/b>/g)].map(m=>[m[1],m[2]]));
  };
  assert.deepEqual(await counters(user),{listings:"0/0",balance:"0/0",orders:"0/0",invitations:"0/0",cases:"0/0"});
  for(const path of ["/my/invitations","/my/cases","/escrow?new=1"]) await browser()(path,{status:303});
  assert.match(profileHtml, /&lt;account&gt;/);
  await user("/api/user/password", { body: { password } });
  await user("/api/user/password", { body: { password: replacement, current: randomToken() }, status: 401 });
  await user("/api/user/password", { body: { password: replacement, current: password } });
  await user("/api/user/logout", { body: {} });
  await user("/api/user/login", { body: { email, method: "password", password }, status: 401 });
  await user("/api/user/login", { body: { email, method: "password", password: replacement } });

  const oauth = browser();
  async function googleCallback(status) {
    const start = await oauth("/auth/google/start?next=%2Fpublish", { status: 303 });
    const params = new URL(start.headers.get("Location")).searchParams;
    assert.equal(params.get("code_challenge_method"), "S256");
    const path = "/auth/google/callback?code=local-code&state=" + params.get("state");
    await oauth(path, { status: 400, useCookies: false });
    return oauth(path, { status });
  }
  const callback = await googleCallback(303);
  assert.equal(callback.headers.get("Location"), "/publish");
  await oauth("/api/user/publish-eligibility", { status: 403 });
  const publishRedirect = await oauth("/publish", { status: 303 });
  assert.equal(publishRedirect.headers.get("Location"), "/my?next=%2Fpublish");
  await oauth("/api/email/code", { body: { email, purpose: "bind" } });
  await oauth("/api/user/bind", { body: { email, code: sent.text.match(/\d{6}/)[0] }, status: 409 });
  await oauth("/api/email/code", { body: { email: google.email, purpose: "bind" } });
  await oauth("/api/user/bind", { body: { email: google.email, code: sent.text.match(/\d{6}/)[0], destination: "/publish" } });
  await googleCallback(303);
  assert.equal((await (await oauth("/api/user/publish-eligibility")).json()).uid, "U00146");
  google = { ...google, sub: "conflicting-subject" };
  await googleCallback(409);

  {
    const previous=google;
    const addr="test-existing@gmail.com";
    const local=browser();
    await local("/api/email/code",{body:{email:addr,purpose:"login"}});
    await local("/api/user/login",{body:{method:"code",email:addr,code:sent.text.match(/\d{6}/)[0]}});
    const uidOf=async client=>(await (await client("/api/user/publish-eligibility")).json()).uid;
    const expected=await uidOf(local);
    const count=()=>db.prepare("SELECT count(*) n FROM users").first("n");
    const n=await count();
    google={email:addr.toUpperCase(),sub:"existing-google",email_verified:false};
    await googleCallback(502);
    google.email_verified=true;
    await db.prepare("UPDATE users SET frozen=1 WHERE email=?").bind(addr).run();
    await googleCallback(409);
    await db.prepare("UPDATE users SET frozen=0 WHERE email=?").bind(addr).run();
    await googleCallback(303);
    assert.equal(await uidOf(oauth),expected);
    await googleCallback(303);
    google.sub="other-google";
    await googleCallback(409);
    google.email=email;
    await googleCallback(409);
    google.hd="unrelated.example";
    await googleCallback(409);
    google.hd="example.test";
    await googleCallback(303);
    assert.equal(await uidOf(oauth),"U00145");
    assert.equal(await count(),n);
    google={...previous,sub:"google-test-subject"};
    await googleCallback(303);
    assert.equal(await uidOf(oauth),"U00146");
    google=previous;
  }
  const owner = browser();
  const viewer = browser();
  const ownerData = { username: "owner", password };
  await user("/api/admin/users", { status: 401 });
  await owner("/api/admin/bootstrap", { body: { ...ownerData, token: "incorrect" }, status: 403 });
  const setup = await (await owner("/api/admin/bootstrap", { body: { ...ownerData, token: fixture.ADMIN_BOOTSTRAP_TOKEN } })).json();
  const currentStep = Math.floor(Date.now() / 30_000);
  const setupCode = await totp(setup.secret, currentStep);
  await owner("/api/admin/enroll/finish", { body: { code: setupCode } });
  await owner("/api/admin/bootstrap", { body: { ...ownerData, token: fixture.ADMIN_BOOTSTRAP_TOKEN }, status: 409 });
  await owner("/api/admin/login", { body: { ...ownerData, code: setupCode }, status: 401 });
  const ownerCode = await totp(setup.secret, currentStep + 1);
  await owner("/api/admin/login", { body: { ...ownerData, code: ownerCode } });
  await viewer("/api/admin/login", { body: { ...ownerData, code: ownerCode }, status: 401 });

  await owner("/api/admin/role", { body: { name: "Support", permissions: ["users.read"] } });
  const roles = await (await owner("/api/admin/access?kind=roles")).json();
  const roleId = roles.records.find(role => role.name === "Read only").id;
  const viewerData = { username: "viewer", password };
  const pending = await (await owner("/api/admin/enroll/start", { body: { ...viewerData, roleId } })).json();
  await owner("/api/admin/enroll/finish", { body: { code: await totp(pending.secret, currentStep) } });
  await viewer("/api/admin/login", { body: { ...viewerData, code: await totp(pending.secret, currentStep + 1) } });
  async function reviewed(body,verdict="approve"){
    const proposal=await (await owner("/api/admin/launch/change",{body,status:202})).json();
    assert.equal(proposal.revision,body.revision);
    const review="/api/admin/launch/review";
    const decision={id:proposal.pending,action:verdict,expectedAdmin:"A00002",reason:"checked",revision:body.revision};
    await owner(review,{body:decision,status:403});
    await viewer(review,{body:decision,status:403});
    const permissions=await db.prepare("SELECT permissions FROM admin_roles WHERE id=2").first("permissions");
    await db.prepare("UPDATE admin_roles SET permissions=json_insert(permissions,'$[#]','launch.review') WHERE id=2").run();
    assert.match(await (await viewer("/admin/launch-review")).text(),/待独立复核/);
    await viewer(review,{body:decision});
    await viewer(review,{body:decision,status:409});
    await db.prepare("UPDATE admin_roles SET permissions=? WHERE id=2").bind(permissions).run();
  }
  {
    const change="/api/admin/launch/change";
    const initial=await (await owner("/api/admin/launch")).json();
    assert.equal(initial.stage,"sandbox");
    const stop={action:"stop",operations:["publish"],revision:initial.revision,expectedAdmin:initial.expectedAdmin,reason:"isolated hold"};
    await viewer("/api/admin/launch",{status:403});
    await viewer(change,{body:stop,status:403});
    await owner(change,{body:{...stop,expectedAdmin:"A99999"},status:409});
    await owner(change,{body:stop});
    await owner(change,{body:stop,status:409});
    const paused=await (await owner("/api/admin/launch")).json();
    assert.deepEqual(paused.stopped,["publish"]);
    assert.match(await (await anonymous("/")).text(),/已暂停/);
    const resume={...stop,revision:paused.revision,action:"resume",approved:true};
    await owner(change,{body:resume,status:400});
    await reviewed({...resume,reconciled:true},"reject");
    assert.equal(await db.prepare("SELECT revision FROM launch_current").first("revision"),paused.revision);
    await reviewed({...resume,reconciled:true});
    assert.equal(await db.prepare("SELECT count(*) AS n FROM launch_history").first("n"),3);
  }
  for(const path of ["","users","admins","roles","audit","orders","settings","words","withdrawals","payments","listings","disputes","launch"]) {
    const html=await (await owner("/admin/"+path)).text();
    assert.match(html,/class="rail"/);
    if(path && path!=="users") await viewer("/admin/"+path,{status:403});
  }
  for (const lang of ["zh","en"]) {
    const home=await (await viewer("/admin/?lang="+lang)).text();
    assert.match(home,/href="\/admin\/users/);
    assert.doesNotMatch(home,/href="\/admin\/(orders|payments|disputes|settings|words|withdrawals|roles|admins|audit|listings)/);
    await viewer("/admin/users?lang="+lang);
  }
  const support={kind:"support",action:"save",id:"0",qq:"",wechat:"",telegram:"",whatsapp:"",email:"test@example.com"};
  await viewer("/api/admin/settings",{body:support,status:403});
  await owner("/api/admin/settings",{body:support});
  assert.match(await (await owner("/admin/settings")).text(),/test@example.com/);
  await owner("/api/admin/settings",{body:{...support,id:"2",action:"delete"}});
  await owner("/api/admin/settings",{body:{...support,kind:"link",name:"test",url:"javascript:void(0)"},status:400});
  await viewer("/api/admin/review",{body:{},status:403});
  for (const [key,label] of [["support.save","保存客服配置"],["support.delete","删除客服配置"]]) {
    const {records}=await (await owner("/api/admin/audit?q="+encodeURIComponent(label))).json();
    assert.equal(records.length,1);
    assert.equal(records[0].action,key);
    assert.equal(records[0].actionLabel[0],label);
  }
  await viewer("/api/admin/audit?q=support",{status:403});
  {
    const endpoint="/api/admin/role", list="/api/admin/access?kind=roles";
    const root=roles.records.find(row=>row.id===1);
    const rights=JSON.parse(root.permissions);
    assert.ok(rights.includes("admins.manage")&&rights.includes("payments.correct"));
    const edit={id:1,name:root.name,previousPermissions:root.permissions,permissions:[]};
    await viewer(endpoint,{body:edit,status:403});
    for(const key of ["admins.manage","payments.correct"])
      await owner(endpoint,{body:{id:roleId,name:"Read only",permissions:["payments.read",key]},status:403});
    await owner(endpoint,{body:{...edit,name:"Other"},status:409});
    await owner(endpoint,{body:{...edit,permissions:["orders.reprice"]},status:400});
    await owner(endpoint,{body:edit});
    for(const url of ["/admin/users","/admin/admins","/api/admin/access?kind=admins","/admin/payments","/admin/orders","/api/admin/audit"])
      await owner(url,{status:403});
    for(const url of ["/api/admin/account","/api/admin/security","/api/admin/reprice","/api/admin/correction"])
      await owner(url,{body:{},status:403});
    await owner("/admin/roles");
    const saved=(await (await owner(list)).json()).records.find(row=>row.id===1);
    assert.deepEqual(JSON.parse(saved.permissions),[]);
    await owner(endpoint,{body:{...edit,permissions:rights},status:409});
    await owner(endpoint,{body:{...edit,previousPermissions:saved.permissions,permissions:rights}});
    await owner("/admin/admins");
    const changes=(await (await owner("/api/admin/audit?q=role.owner")).json()).records;
    assert.equal(changes.length,2);
    assert.match(changes[0].target,/[+]orders.reprice/);
    assert.match(changes[1].target,/-users.security/);
  }
  const query = await (await viewer("/api/admin/users?q=U00145")).json();
  assert.deepEqual(query.users.map(record => record.uid), ["U00145"]);
  assert.equal("account_label" in query.users[0], false);
  assert.equal("accountLabel" in query.users[0], false);
  assert.deepEqual((await (await viewer("/api/admin/users?q=market%20label")).json()).users, []);
  const common = {
    title: "Staging <listing>", platform: "apple", warranty: "no", warrantyDays: "8",
    payer: "buyer", channel: "telegram", contact: "@listing_test",
  };
  const app = { regions: ["US","CN"], category: "tools", package: "white", features: ["h5"], tracking: "ad", days: "2" };
  const cases = [
    { kind: "sell-app", ...app, price: "100" },
    { kind: "service", mode: "white", regions: ["CN","US","GB","JP","DE","FR","AU","KR"], custom: [], tracking: "none", days: "2", price: "23.50" },
    { kind: "sell-account", platform:"other", account: "new", hours: "4", price: "80" },
    { kind: "buy-app", ...app, hours:"48", regions:["CN","US","GB","JP","DE","FR","AU","KR","CA"], min: "10", max: "12" },
    { kind: "buy-account", platform:"other", account: "old", registration: "business", hours: "6", min: "5", max: "9" },
  ];
  for(const invalid of [{...cases[3],hours:undefined},{...cases[4],min:"5.25"},{...cases[4],max:"9.50"},{...cases[0],title:"字".repeat(81)}]) {
    await user("/api/listings",{body:{...common,...invalid,submission:randomToken(16)},status:400});
  }
  const first = { ...common, ...cases[0], note: "Details <demo>", submission: randomToken(16) };
  await browser()("/api/listings", { body: first, status: 401 });
  await user("/api/listings", { body: { ...first, regions: [] }, status: 400 });
  await user("/api/listings", { body: { ...common, ...cases[1], submission: randomToken(16), custom: ["h5","native"] }, status: 400 });
  await user("/api/listings", { body: { ...common, ...cases[3], submission: randomToken(16), min: "13" }, status: 400 });
  await user("/api/listings", { body: { ...first, contact: " " }, status: 400 });
  await user("/api/listings", { body: { ...first, warranty: "yes", warrantyDays: "0" }, status: 400 });
  await user("/api/listings", { body: first, status: 201 });
  await user("/api/listings", { body: first });
  await user("/api/listings", { body: { ...first, title: "Other" }, status: 409 });
  for (const item of cases.slice(1)) {
    await user("/api/listings", { body: { ...common, ...item, submission: randomToken(16), title: item.kind + " 1234567890".repeat(6) }, status: 201 });
  }
  const publish = await (await user("/publish?kind=sell-app&lang=en")).text();
  assert.equal([...publish.matchAll(/name="regions"/g)].length,177);
  assert.match(publish, /Sell an app/);
  const homepage = await (await user("/")).text();
  assert.match(homepage, /Staging &lt;listing&gt;/);
  assert.doesNotMatch(homepage, /Sign out/);
  assert.match(await (await user("/my")).text(),/Sign out/);
  assert.equal(homepage.match(/class="tile"/g).length, 5);
  for (const path of ["/market", "/?q=Staging"]) {
    const market = await (await user(path)).text();
    assert.match(market, /Staging &lt;listing&gt;/);
    assert.doesNotMatch(market, /class="hero"/);
  }
  assert.match(await (await user("/demand?q=" + encodeURIComponent("buy-account" + " 1234567890".repeat(6)))).text(), /buy-account/);
  assert.doesNotMatch(await (await user("/demand")).text(), /Staging &lt;listing&gt;/);
  const settingsPath="/api/admin/settings";
  for(const email of ["a@example.org","b@example.org"]) await owner(settingsPath,{body:{...support,email,qq:"123456",telegram:"@support_demo",whatsapp:"+12025550123",wechat:email.startsWith("a")?"demo":"https://work.weixin.qq.com/kf/demo"}});
  const configured=await (await user("/listings/1")).text();
  assert.match(configured,/a@example.org/);
  assert.match(configured,/b@example.org/);
  assert.equal(configured.match(/class="support-grid"/g).length,2);
  for (const target of ["mailto:a@example.org","https://t.me/support_demo","https://wa.me/12025550123",
    "https://wpa.qq.com/msgrd?v=3&amp;uin=123456","https://work.weixin.qq.com/kf/demo"])
    assert.ok(configured.includes('href="'+target+'"'),target);
  assert.match(configured,/popovertarget="contact-help-/);
  for(const id of [3,4]) await owner(settingsPath,{body:{kind:"support",action:"delete",id}});
  assert.match(await (await user("/listings/1")).text(),/暂未配置客服/);
  const keyword={kind:"word",action:"save",id:0,word:"testword"};
  await owner(settingsPath,{body:keyword});
  await owner(settingsPath,{body:{...keyword,id:5,word:"changedword"}});
  assert.match(await (await owner("/admin/settings?kind=word")).text(),/changedword/);
  assert.match(await (await owner("/admin/words")).text(),/changedword/);
  const configPage=await (await owner("/admin/settings")).text();
  assert.match(configPage,/新增客服/);
  assert.match(configPage,/新增链接/);
  assert.doesNotMatch(configPage,/changedword/);
  await owner(settingsPath,{body:{...keyword,id:5,action:"delete"}});
  await owner(settingsPath,{body:{kind:"link",action:"save",id:1,name:"Test link",url:"https://example.org"}});
  assert.match(await (await anonymous("/")).text(),/Test link/);
  await owner(settingsPath,{body:{kind:"link",action:"delete",id:1}});
  assert.doesNotMatch(await (await anonymous("/")).text(),/Test link/);
  assert.match(await (await owner("/admin/listings?number=L000001&q=U00145&status=open&kind=sell-app")).text(),/L000001/);
  const detail = await (await user("/listings/1")).text();
  assert.match(detail, /Details &lt;demo&gt;/);
  assert.match(detail, /data-confirm-listing/);
  assert.match(detail, /offer-back[\s\S]+<h1>[\s\S]+交易安全提示/);
  assert.equal(detail.match(/<div><dt>/g).length,6);
  assert.match(detail, /<dl class="offer-specs">/);
  assert.doesNotMatch(detail, /<details class="offer-specs"/);
  assert.match(detail, /class="countries".*<b>CN<.*<b>US</);
  assert.doesNotMatch(detail, /<details class="more-regions"/);
  const byKind=async kind=>{
    const {id}=await db.prepare("SELECT id FROM listings WHERE kind=?").bind(kind).first();
    return (await user("/listings/"+id)).text();
  };
  const eight=await byKind("service");
  const nine=await byKind("buy-app");
  assert.doesNotMatch(eight, /<details class="more-regions"/);
  const [visible,extra]=nine.split('<details class="more-regions">');
  assert.equal(visible.split('class="countries"')[1].match(/<b>[A-Z]{2}<[/]b>/g).length,8);
  assert.equal(extra.split("</details>")[0].match(/<b>[A-Z]{2}<[/]b>/g).length,1);
  for (const {kind} of cases) {
    const html=await (await user("/publish?kind="+kind)).text();
    assert.match(html,/aria-controls="trade-rules"/);
    assert.equal(html.includes("data-country-search"),!kind.endsWith("account"));
  }
  for(const path of ["/market","/demand"]) {
    const html=await (await user(path+"?platform=other")).text();
    assert.equal(html.match(/class="tile"/g)?.length,1);
  }
  assert.match(detail, /<div class="amount">/);
  assert.doesNotMatch(detail, /action="\/api\/matches\/start"/);
  const filtered = await (await user("/market?q=APP出售&platform=apple&kind=sell-app")).text();
  assert.equal(filtered.match(/class="tile"/g).length, 1);
  assert.doesNotMatch(await (await user("/market?platform=google")).text(), /class="tile"/);
  assert.match(await (await anonymous("/listings/1")).text(), /login[?]next=\/listings\/1/);
  await user("/api/listings", {body:{...first,note:" ".repeat(2)},status:400});
  await user("/api/listings", {body:{...first,note:"x".repeat(601)},status:400});
  assert.match(detail,/https:\/\/t.me\/listing_test/);
  assert.doesNotMatch(detail,/user@example.test/);
  assert.match(await (await user("/my/listings?q=L000001&status=open")).text(), /L000001/);
  assert.doesNotMatch(await (await oauth("/my/listings")).text(), /L000001/);
  await oauth("/api/listings/cancel", { body: { id: "1" }, status: 404 });
  await viewer("/api/admin/listings", { status: 403 });
  await viewer("/api/admin/listing", { body: { id: "1", status: "hidden" }, status: 403 });
  const found = await (await owner("/api/admin/listings?q=U00145&status=open")).json();
  assert.equal(found.records.length,5);
  assert.equal(found.records[0].owner_email,email);
  await owner("/api/admin/listing", { body: { id:"1",status:"hidden" } });
  await browser()("/listings/1", { status: 404 });
  await viewer("/api/admin/listing", { body: { id: "1", status: "open" }, status: 403 });
  await owner("/api/admin/listing", { body: { id:"1",status:"open" } });
  assert.match(await (await browser()("/listings/1")).text(), /Staging &lt;listing&gt;/);
  for (const { id } of found.records) {
    await user("/api/listings/cancel", { body: {id:String(id)} });
    await browser()("/listings/"+id, { status:404 });
  }
  await user("/api/listings/cancel", { body: {id:"1"} });
  assert.equal((await (await owner("/api/admin/listings?q=U00145&status=cancelled")).json()).records.length,5);

  const demand = { ...common, ...cases[3], title: "Matching acceptance", note:"Order <snapshot>", submission: randomToken(16) };
  const otherDemand = { ...demand, title: "Expiring demand".padEnd(80,"需"), submission: randomToken(16) };
  await user("/api/listings", { body: demand, status: 201 });
  await user("/api/listings", { body: otherDemand, status: 201 });
  const { id: demandId } = await db.prepare("SELECT id FROM listings WHERE title = ?").bind(demand.title).first();
  const { id: expiringId } = await db.prepare("SELECT id FROM listings WHERE title = ?").bind(otherDemand.title).first();
  assert.equal((await counters(user)).listings,"2/7");
  assert.equal((await counters(oauth)).listings,"0/0");
  await anonymous("/my/orders", { status: 303 });
  await anonymous("/api/matches/start", { body: { id: demandId }, status: 401 });
  await user("/api/matches/start", { body:{contactType:"Telegram",contact:"test contact", id: demandId }, status: 409 });
  assert.match(await (await oauth("/listings/" + demandId)).text(), /商家拍下需求/);
  for(const contactType of [undefined,"Email",""]) await oauth("/api/matches/start",{body:{id:demandId,contact:"demo",contactType},status:400});
  for(const contact of [undefined,"","  ",42,"x".repeat(121)]) {
    const res=await oauth("/api/matches/start",{body:{id:demandId,contact},status:400});
    assert.equal((await res.json()).error,"match_contact");
  }
  await oauth("/api/matches/start", { body: { id: demandId, contactType:"Telegram",contact:"  @testPartner  " } });
  await oauth("/api/matches/start", { body:{contactType:"Telegram",contact:"test contact", id: demandId }, status: 409 });
  await anonymous("/listings/" + demandId, { status: 404 });
  await user("/api/listings/cancel", { body: { id: String(demandId) }, status: 409 });
  await oauth("/api/matches/quote", { body: { id: 1, price: 21 }, status: 409 });
  await user("/api/matches/quote", { body: { id: 1, price: 21 } });
  for(const price of ["0","1.001","1e2","1000000000",["1"]]) await user("/api/matches/quote",{body:{id:1,price},status:400});
  await user("/api/matches/quote", { body: { id: 1, price: "22.37" } });
  assert.match(await (await user("/my/orders?role=buyer&status=confirm&q=1")).text(),/22\.37 USDT/);
  assert.doesNotMatch(await (await user("/my/orders?role=seller&status=confirm")).text(),/22\.37 USDT/);
  assert.match(await (await oauth("/my/orders?match=1&lang=en")).text(),/Trade overview/);
  await user("/my/orders?match=99999",{status:404});
  await oauth("/api/matches/confirm", { body: { id: 1, revision: 1 }, status: 409 });
  await user("/api/matches/confirm", { body: { id: 1, revision: 2 }, status: 409 });
  await oauth("/api/matches/confirm", { body: { id: 1, revision: 2 } });
  assert.match(await (await oauth("/my/orders")).text(), /22\.37 USDT/);
  assert.match(await (await user("/my/orders?tab=matches")).text(),/去付款/);
  assert.doesNotMatch(await (await oauth("/my/orders?tab=matches")).text(),/去付款/);
  await oauth("/api/matches/cancel", { body: { id: 1 }, status: 409 });
  for (const field of ["payment_evidence_at", "paid_at"]) {
    await db.prepare("UPDATE listing_matches SET " + field + " = 1 WHERE id = 1").run();
    await user("/api/matches/cancel", { body: { id: 1 }, status: 409 });
    await db.prepare("UPDATE listing_matches SET " + field + " = NULL WHERE id = 1").run();
  }
  await user("/api/matches/cancel", { body: { id: 1 } });
  assert.match(await (await user("/my/orders")).text(), /已取消/);
  await anonymous("/listings/" + demandId, { status: 404 });
  await oauth("/api/matches/start", { body:{contactType:"Telegram",contact:"test contact", id: expiringId } });
  await db.prepare("UPDATE listing_matches SET quote_deadline = 1 WHERE id = 2").run();
  await user("/api/matches/quote", { body: { id: 2, price: 21 }, status: 409 });
  assert.match(await (await anonymous("/demand")).text(), /Expiring demand/);
  await oauth("/api/matches/start", { body:{contactType:"Telegram",contact:"test contact", id: expiringId } });
  await t.waitFor(() => {
    assert.ok([...notices.values()].some(mail => mail.subject.includes("商家已确认报价") && mail.to[0] === email));
    assert.ok([...notices.values()].some(mail => mail.subject.includes("买家已取消求购") && mail.to[0] === "google@example.test"));
  });

  const demandOrder = await db.prepare("SELECT * FROM orders WHERE match_id=1").first();
  assert.equal(demandOrder.deadline,demandOrder.created_at+2700);
  assert.equal(demandOrder.state,"cancelled");
  const buyerOrder = await (await user("/orders/"+demandOrder.id)).text();
  assert.match(buyerOrder,/Telegram · @testPartner/);
  assert.match(buyerOrder,/more-regions/);
  assert.match(buyerOrder,/Order &lt;snapshot&gt;/);
  assert.doesNotMatch(await (await oauth("/orders/"+demandOrder.id)).text(),/@testPartner/);
  assert.equal(demandOrder.principal,22370000);
  assert.equal(demandOrder.fee,2237000);
  await anonymous("/orders/"+demandOrder.id,{status:303});
  await viewer("/admin/payments",{status:403});
  await owner("/admin/payments");
  assert.match(await (await user("/escrow")).text(),/担保交易/);
  assert.match(await (await user("/escrow?new=1")).text(),/data-invite/);
  const invitation = {
    buyer:email, seller:google.email, role:"buyer", buyerContact:"buyer contact", sellerContact:"seller contact",
    amount:"500", kind:"app", platform:"apple", payer:"buyer", delivery:"3 days",
    conditions:"test <terms>", warranty:"no", submission:randomToken(16),
  };
  for(const role of ["buyer","seller"]) {
    const missing={...invitation,role,buyer:email,seller:"missing@example.test"};
    if(role==="seller") [missing.buyer,missing.seller]=[missing.seller,missing.buyer];
    const counterparty=role==="buyer"?"seller":"buyer";
    const invalid=await user("/api/orders/invite",{body:{...missing,[counterparty]:"absent@example"},status:400});
    assert.equal((await invalid.json()).error,"invalid_email");
    const response=await user("/api/orders/invite",{body:missing,status:409});
    assert.equal((await response.json()).error,"invite_invalid");
  }
  await user("/api/orders/invite",{body:invitation});
  await user("/api/orders/invite",{body:invitation});
  await user("/api/orders/accept",{body:{id:"1"},status:409});
  assert.match(await (await oauth("/my/orders?tab=invites")).text(),/test &lt;terms&gt;/);
  assert.equal((await counters(user)).invitations,"1/1");
  assert.match(await (await oauth("/my/invitations")).text(),/test &lt;terms&gt;/);
  const beforeAccept=await counters(oauth);
  // Simulate an invitation near expiry. Acceptance starts a separate payment window.
  await db.prepare("UPDATE invitations SET created_at=unixepoch()-3540 WHERE id=1").run();
  await oauth("/api/orders/accept",{body:{id:"1"}});
  await oauth("/api/orders/accept",{body:{id:"1"}});
  const escrow = await db.prepare("SELECT * FROM orders WHERE invitation_id=1").first();
  assert.equal((await db.prepare("SELECT count(*) n FROM orders WHERE invitation_id=1").first()).n,1);
  const accepted=await db.prepare("SELECT created_at,accepted_at FROM invitations WHERE id=1").first();
  assert.equal(escrow.created_at,accepted.accepted_at);
  assert.ok(accepted.accepted_at-accepted.created_at>=3540 && accepted.accepted_at-accepted.created_at<3600);
  const afterAccept=await counters(oauth);
  assert.equal(afterAccept.invitations,"0/1");
  assert.equal(afterAccept.orders,beforeAccept.orders.split("/").map(n=>Number(n)+1).join("/"));
  const escrowPage = await (await user("/orders/"+escrow.id)).text();
  assert.match(escrowPage,/seller contact/);
  assert.doesNotMatch(escrowPage,/buyer contact/);
  await db.prepare("UPDATE orders SET deadline=deadline-60 WHERE id=?").bind(escrow.id).run();
  assert.equal(escrow.original_amount,530000000);
  assert.equal(escrow.deadline,escrow.created_at+2700);
  assert.equal(escrow.fee,30000000);
  await user("/api/orders/invite",{body:{...invitation,submission:randomToken(16),payer:"seller"}});
  await db.prepare("UPDATE invitations SET created_at=unixepoch()-3600 WHERE id=2").run();
  await oauth("/api/orders/accept",{body:{id:"2"},status:409});
  assert.equal(await db.prepare("SELECT id FROM orders WHERE invitation_id=2").first(),null);
  await user("/api/listings",{body:{...common,...cases[1],submission:randomToken(16),payer:"seller"},status:201});
  const product = await db.prepare("SELECT max(id) AS id FROM listings").first();
  await oauth("/api/matches/start",{body:{contactType:"Telegram",contact:"test contact", id:product.id}});
  const sale = await db.prepare("SELECT * FROM orders WHERE seller=145 ORDER BY id DESC LIMIT 1").first();
  assert.equal(sale.principal,23500000);
  assert.equal(sale.fee,2350000);
  assert.equal(sale.original_amount,sale.principal);
  await user("/orders/"+sale.id);
  await user("/api/orders/reserve",{body:{id:String(sale.id),network:"BEP20"},status:404});
  const chains = configurations(fixture);
  const blockHash = "0x"+"e".repeat(64);
  const tx = "0x"+"f".repeat(64);
  const word = number => "0x"+BigInt(number).toString(16).padStart(64,"0");
  const hex = number => "0x"+number.toString(16);
  let logs = [];
  let solid = 100;
  let blockTime = Math.floor(Date.now()/1000)-2;
  let failed = false;
  let failedCall;
  let duringReceipt;
  let receiptFailures=0, blockMode="", blockTx, archiveReads=0;
  let wrongChain = false;
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    const tron = String(url).includes("nile");
    const {method,params} = JSON.parse(options.body);
    if (!method) return Response.json({block_header:{raw_data:{number:solid}}});
    if(blockMode==="limited" && method==="eth_getTransactionReceipt") return new Response(null,{status:429});
    if(blockMode && method==="eth_getTransactionReceipt") return Response.json({result:null});
    if(blockMode && method==="eth_getBlockReceipts"){
      assert.deepEqual(params,["0x65"]);
      if(blockMode.startsWith("archive")){
        if(!String(url).includes("bsc-testnet.drpc.org")) return Response.json({result:null});
        archiveReads++;
        if(blockMode==="archiveMissing") return Response.json({result:null});
      }
      const item={transactionHash:blockTx,transactionIndex:"0x0",blockNumber:"0x65",blockHash,status:"0x1",logs};
      return Response.json({result:blockMode==="duplicate"?[item,item]:[item]});
    }
    if(method==="eth_getTransactionReceipt" && duringReceipt){
      const once=duringReceipt;
      duringReceipt=null;
      await once();
    }
    if(method==="eth_getTransactionReceipt" && receiptFailures>0){
      receiptFailures--;
      return new Response(null,{status:429});
    }
    const responses = {
      eth_chainId:()=>wrongChain?"0x1":tron?"0xcd8690dc":"0x61",
      eth_call:()=>word(tron?6:18),
      eth_blockNumber:()=>"0x65",
      eth_getBlockByNumber:()=>({number:params[0]==="finalized"?hex(solid):params[0],hash:blockHash,transactions:blockMode==="wrong"?[]:[blockTx],timestamp:hex(blockTime)}),
      eth_getLogs:()=>logs,
      eth_getTransactionByHash:()=>failedCall,
      eth_getTransactionReceipt:()=>({from:"0x"+word(424242).slice(-40),to:chains[0].token,blockNumber:"0x65",transactionHash:params[0],blockHash,status:failed?"0x0":"0x1",logs}),
    };
    return Response.json({result:responses[method]()});
  });
  for (const config of chains) {
    const {network,address,token} = config;
    const isTron = network==="TRC20";
    const order = isTron?escrow:sale;
    const buyer = isTron?user:oauth;
    const body = {id:String(order.id),network};
    logs=[];
    solid=100;
    wrongChain=true;
    await assert.rejects(scan(db,config),/Unexpected chain/);
    wrongChain=false;
    await buyer("/api/orders/reserve",{body,status:503});
    await scan(db,config);
    await Promise.all([buyer("/api/orders/reserve",{body}),buyer("/api/orders/reserve",{body})]);
    const current = () => db.prepare("SELECT * FROM orders WHERE id=?").bind(order.id).first();
    const reserved = await current();
    assert.equal(reserved.deadline,isTron?escrow.deadline-60:reserved.starts_at+2700);
    assert.equal(reserved.original_amount-reserved.coupon_discount,reserved.payable_amount);
    assert.ok(reserved.coupon_discount>=0 && reserved.coupon_discount<=990000);
    assert.match(await (await buyer("/orders/"+order.id)).text(),/测试收款地址/);
    blockTime=reserved.starts_at;
    const units = BigInt(reserved.payable_amount)*(isTron?1n:10n**12n);
    const transfer = {
      blockNumber:"0x65",transactionHash:tx,logIndex:"0x0",address:token,blockHash,
      topics:["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",word(1),word(address)],
      data:word(units),
    };
    logs=[{...transfer,address:"0x"+"c".repeat(40)}];
    await assert.rejects(scan(db,config),/Inconsistent log/);
    logs=[transfer];
    failed=true;
    await assert.rejects(scan(db,config),/Unverified transfer/);
    failed=false;
    await scan(db,config);
    assert.equal((await current()).state,"pending");
    const pendingPage = await (await buyer("/orders/"+order.id)).text();
    assert.match(pendingPage,/请勿重复支付/);
    assert.doesNotMatch(pendingPage,/未支付/);
    solid=101;
    await scan(db,config);
    await scan(db,config);
    assert.equal((await current()).state,"paid");
    assert.equal((await current()).paid_at,blockTime);
    logs.push({...transfer,logIndex:"0x1"},{...transfer,logIndex:"0x2",data:word(units+1n)});
    await scan(db,config);
    const events=await db.prepare("SELECT status FROM chain_events WHERE network=? ORDER BY event_index").bind(network).all();
    assert.deepEqual(events.results.map(row=>row.status),["credited","duplicate","unassigned"]);
  }

  // Closing must wait for finalized coverage, even when the 45-minute clock has elapsed.
  const chain = chains.find(item=>item.network==="BEP20");
  logs=[];
  const publishSale = async (revision="0",listing=cases[1]) => {
    await user("/api/listings",{body:{...common,...listing,submission:randomToken(16),payer:"seller"},status:201});
    const row = await db.prepare("SELECT max(id) AS id FROM listings").first();
    await oauth("/api/matches/start",{body:{contactType:"Telegram",contact:"test contact", revision,id:row.id}});
    const order = await db.prepare("SELECT * FROM orders ORDER BY id DESC LIMIT 1").first();
    await oauth("/api/orders/reserve",{body:{id:String(order.id),network:chain.network}});
    return db.prepare("SELECT * FROM orders WHERE id=?").bind(order.id).first();
  };
  const secondSale = await publishSale();
  assert.notEqual(secondSale.payable_amount,
    (await db.prepare("SELECT payable_amount FROM orders WHERE id=?").bind(sale.id).first()).payable_amount);
  const status = () => db.prepare(`SELECT o.state,l.status FROM orders o
    JOIN listing_matches m ON m.id=o.match_id JOIN listings l ON l.id=m.listing_id
    WHERE o.id=?`).bind(secondSale.id).first();
  const deadline = Math.floor(Date.now()/1000)-5;
  await db.prepare("UPDATE orders SET starts_at=?-2700,deadline=? WHERE id=?").bind(deadline,deadline,secondSale.id).run();
  blockTime=deadline-1;
  await scan(db,chain);
  assert.deepEqual(await status(),{state:"pay",status:"matched"});
  blockTime=deadline+1;
  await scan(db,chain);
  assert.deepEqual(await status(),{state:"closed",status:"open"});
  logs=[{
    blockNumber:"0x65",transactionHash:tx,logIndex:"0x3",address:chain.token,blockHash,
    topics:["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",word(1),word(chain.address)],
    data:word(BigInt(secondSale.payable_amount)*10n**12n),
  }];
  await scan(db,chain);
  assert.equal((await db.prepare("SELECT status FROM chain_events WHERE event_index=3").first()).status,"late");
  assert.deepEqual(await status(),{state:"closed",status:"open"});

  // Use the two scanner-credited orders for the main fulfillment paths.
  const delivery = id=>({id:String(id),proof:"test <proof>"});
  const requestCase = id=>({id:String(id),kind:"refund",reason:"missing item",buyerType:"Telegram",sellerType:"QQ",buyerContact:"buyer",sellerContact:"seller"});
  const decision = (id,decision)=>({id:String(id),decision,note:"reviewed evidence"});
  const settlement = id=>db.prepare("SELECT * FROM settlements WHERE order_id=?").bind(id).first();
  const delivered="/api/orders/deliver", confirm="/api/orders/confirm", dispute="/api/orders/dispute", decide="/api/admin/decide";
  await anonymous(delivered,{body:delivery(sale.id),status:401});
  await oauth(delivered,{body:delivery(sale.id),status:409});
  await oauth(confirm,{body:{id:String(sale.id)},status:409});
  await user(delivered,{body:delivery(sale.id)});
  await user(delivered,{body:delivery(sale.id),status:409});
  await user(confirm,{body:{id:String(sale.id)},status:409});
  assert.match(await (await oauth("/orders/"+sale.id)).text(),/test &lt;proof&gt;/);
  assert.match(await (await user("/orders/"+sale.id)).text(),/data-payment-until="/);
  assert.match(await (await oauth("/orders/"+sale.id)).text(),/class="previews"/);
  await oauth(confirm,{body:{id:String(sale.id)}});
  await oauth(confirm,{body:{id:String(sale.id)},status:409});
  const saleCredit=await settlement(sale.id);
  assert.equal(saleCredit.credit,sale.principal-sale.fee);
  assert.equal(saleCredit.beneficiary,sale.seller);
  assert.equal(saleCredit.reason,"confirmed");
  assert.match(await (await user("/my/balance")).text(),/21.15 USDT/);
  await user(dispute,{body:requestCase(escrow.id),status:409});
  await oauth(delivered,{body:delivery(escrow.id)});
  await oauth(dispute,{body:requestCase(escrow.id),status:409});
  const batch=crypto.randomUUID();
  const upload="/api/orders/evidence?id="+escrow.id+"&batch="+batch+"&slot=0";
  const bytes=new Uint8Array(5242880);
  bytes.set([137,80,78,71,13,10,26,10]);
  await user(upload,{body:new Uint8Array(8),status:400});
  await user(upload.replace("slot=0","slot=10"),{body:bytes.slice(0,16),status:400});
  await oauth(upload,{body:bytes.slice(0,16),status:409});
  await anonymous(upload,{body:bytes.slice(0,16),status:401});
  // Abort the second part, then reuse the same key. A partial first write would block retry.
  await db.prepare("CREATE TRIGGER fail_part BEFORE INSERT ON evidence WHEN NEW.part=1 BEGIN SELECT RAISE(ABORT,'fixture'); END").run();
  await user(upload,{body:bytes.slice(0,524289),status:500});
  await db.prepare("DROP TRIGGER fail_part").run();
  assert.equal(await db.prepare("SELECT count(*) FROM evidence WHERE batch=?").bind(batch).first("count(*)"),0);
  await user(upload,{body:bytes});
  await user(upload,{body:bytes.slice(0,16),status:409});
  const race=upload.replace("slot=0","slot=1");
  const files=[bytes.slice(0,524287),bytes.slice(0,1048577)];
  files.forEach((file,i)=>file.fill(i+1,12));
  const replies=await Promise.all(files.map(body=>user(race,{body,status:[200,409]})));
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
  assert.equal((await replies.find(r=>r.status===409).json()).error,"conflict");
  const winner=files[replies.findIndex(r=>r.status===200)];
  const submission={...requestCase(escrow.id),batch,count:2};
  await user(dispute,{body:{...submission,count:3},status:409});
  const caseAttempts=await Promise.all([1,2].map(()=>user(dispute,{body:submission,status:[200,409]})));
  assert.deepEqual(caseAttempts.map(r=>r.status).sort(),[200,409]);
  assert.equal(await db.prepare("SELECT count(*) FROM disputes WHERE upload_batch=?").bind(batch).first("count(*)"),1);
  for (const client of [anonymous,user,oauth]) await client("/admin/evidence/1/1",{status:303});
  const original=await owner("/admin/evidence/1/1");
  assert.equal(original.headers.get("X-Content-Type-Options"),"nosniff");
  assert.deepEqual(new Uint8Array(await original.arrayBuffer()),winner);
  await owner("/admin/evidence/1/2",{status:404});
  await user(confirm,{body:{id:String(escrow.id)},status:409});
  assert.doesNotMatch(await (await user("/orders/"+escrow.id)).text(),/data-payment-until="/);
  assert.match(await (await user("/my/orders?tab=invites&status=cases")).text(),/test &lt;terms&gt;/);
  await viewer("/admin/disputes",{status:403});
  await viewer("/admin/evidence/1/0",{status:403});
  assert.equal((await counters(user)).cases,"1/1");
  const casePage=await (await oauth("/my/cases")).text();
  assert.match(casePage,/missing item/);
  assert.match(casePage,/data-tone="review"/);
  assert.match(casePage,/class="record-field narrative"/);
  assert.match(await (await user("/orders/"+escrow.id)).text(),/class="case-summary"/);
  assert.match(await (await owner("/admin/disputes?q="+escrow.id)).text(),/missing item/);
  const dashboard=await (await owner("/admin/")).text();
  assert.match(dashboard,/class="task" href="\/admin\/disputes\?id=1"/);
  assert.match(await (await owner("/admin/disputes?id=1")).text(),/missing item/);
  const image=await owner("/admin/evidence/1/0");
  assert.match(image.headers.get("Cache-Control"),/no-store/);
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()),bytes);
  assert.match(await (await owner("/admin/disputes?q=U00145&status=pending")).text(),/missing item/);
  await viewer(decide,{body:decision(1,"refund"),status:403});
  const ageReview=id=>db.prepare("UPDATE deliveries SET submitted=unixepoch()-86401,review_until=unixepoch()-1 WHERE order_id=?").bind(id).run();
  await ageReview(escrow.id);
  await settleDue(db);
  assert.equal(await settlement(escrow.id),null);
  await Promise.all([settleDue(db),owner(decide,{body:decision(1,"refund")})]);
  await owner(decide,{body:decision(1,"reject"),status:409});
  assert.equal((await counters(user)).cases,"0/1");
  const refund=await settlement(escrow.id);
  assert.equal(refund.credit,(await db.prepare("SELECT payable_amount FROM orders WHERE id=?").bind(escrow.id).first()).payable_amount);
  assert.equal(refund.beneficiary,escrow.buyer);
  assert.equal(refund.revenue,0);
  // Only the local D1 fixture advances the clock and simulates additional credits.
  const paidFixture=async()=>{
    const order=await publishSale();
    await db.prepare(`UPDATE orders SET state='paid',paid_at=unixepoch()-10000000,
      terms=json_set(terms,'$.details.warrantyDays','3','$.details.warranty','yes') WHERE id=?`).bind(order.id).run();
    return order.id;
  };
  const timed=await paidFixture();
  await oauth(dispute,{body:requestCase(timed)});
  await user(delivered,{body:delivery(timed),status:409});
  await owner(decide,{body:decision(2,"reject")});
  assert.equal(await settlement(timed),null);
  await user(delivered,{body:delivery(timed)});
  const review=await db.prepare("SELECT submitted,review_until FROM deliveries WHERE order_id=?").bind(timed).first();
  assert.equal(review.review_until-review.submitted,86400);
  await settleDue(db);
  assert.equal(await settlement(timed),null);
  const balances=()=>db.prepare("SELECT id,available,reserved FROM funds WHERE id IN (SELECT buyer FROM orders WHERE id=?1 UNION SELECT seller FROM orders WHERE id=?1) ORDER BY id").bind(timed).all().then(r=>r.results);
  const beforeTimeout=await balances();
  await ageReview(timed);
  await oauth(confirm,{body:{id:String(timed)},status:409});
  assert.equal(await settlement(timed),null);
  await settleDue(db);
  await settleDue(db);
  const auto=await settlement(timed);
  assert.equal(auto.reason,"timeout");
  const expected=await db.prepare("SELECT seller,net FROM fulfillment WHERE id=?").bind(timed).first();
  assert.equal(auto.beneficiary,expected.seller);
  assert.equal(auto.credit,expected.net);
  assert.equal(beforeTimeout.length,2);
  assert.deepEqual(await balances(),beforeTimeout.map(row=>row.id===expected.seller?
    {...row,available:row.available+expected.net}:row));
  assert.equal((await db.prepare("SELECT count(*) n FROM order_mail WHERE event='balance' AND source_id=?").bind(timed).first()).n,1);
  await oauth(dispute,{body:requestCase(timed),status:409});
  await oauth(dispute,{body:{...requestCase(timed),kind:"complaint"}});
  await owner(decide,{body:decision(3,"redeliver"),status:409});
  await owner(decide,{body:decision(3,"refund"),status:409});
  const warrantyFunds=await balances();
  await owner(decide,{body:decision(3,"reject"),status:409});
  await owner(decide,{body:decision(3,"handled")});
  await owner(decide,{body:decision(3,"handled"),status:409});
  assert.deepEqual(await balances(),warrantyFunds);
  assert.deepEqual(await settlement(timed),auto);
  const rejected=await paidFixture();
  await user(delivered,{body:delivery(rejected)});
  await oauth(dispute,{body:requestCase(rejected)});
  await oauth(dispute,{body:requestCase(rejected),status:409});
  await ageReview(rejected);
  const heldFunds=await balances();
  await settleDue(db);
  assert.equal(await settlement(rejected),null);
  assert.deepEqual(await balances(),heldFunds);
  const buyerPage=async id=>(await oauth("/orders/"+id)).text();
  assert.doesNotMatch(await buyerPage(rejected),/data-release/);
  await oauth(confirm,{body:{id:String(rejected)},status:409});
  await Promise.all([settleDue(db),owner(decide,{body:decision(4,"reject")})]);
  await owner(decide,{body:decision(4,"refund"),status:409});
  await settleDue(db);
  assert.doesNotMatch(await buyerPage(rejected),/data-release/);
  t.diagnostic(JSON.stringify(await db.prepare("SELECT id,review_until,posted,unixepoch() observed FROM fulfillment WHERE id=?").bind(rejected).first()));
  assert.equal((await settlement(rejected)).reason,"timeout");
  assert.equal((await db.prepare("SELECT count(*) n FROM admin_audit WHERE action LIKE 'dispute.%'").first()).n,4);
  assert.equal((await db.prepare("SELECT count(*) n FROM order_mail WHERE event='balance'").first()).n,4);

  await user("/api/listings",{body:{...demand,submission:randomToken(16)},status:201});
  const newest=await db.prepare("SELECT max(id) id FROM listings").first();
  await oauth("/api/matches/start",{body:{contactType:"Telegram",contact:"test contact", id:newest.id}});
  const m=await db.prepare("SELECT max(id) id FROM listing_matches").first();
  await user("/api/matches/quote",{body:{id:m.id,price:"22.01"}});
  await oauth("/api/matches/confirm",{body:{id:m.id,revision:1}});
  const bought=await db.prepare("SELECT id,seller FROM orders WHERE match_id=?").bind(m.id).first();
  await user("/api/orders/reserve",{body:{id:String(bought.id),network:chain.network}});
  await db.prepare("UPDATE orders SET state='paid',paid_at=unixepoch() WHERE id=?").bind(bought.id).run();
  assert.equal(await db.prepare("SELECT due-paid_at AS span FROM fulfillment WHERE id=?").bind(bought.id).first("span"),48*3600);
  await oauth(delivered,{body:delivery(bought.id)});
  await user(confirm,{body:{id:String(bought.id)}});
  const income=await settlement(bought.id);
  assert.equal(income.credit,22010000);
  assert.equal(income.beneficiary,bought.seller);
  assert.equal(income.credit+income.revenue,(await db.prepare("SELECT payable_amount FROM orders WHERE id=?").bind(bought.id).first()).payable_amount);
  await user("/my/orders");
  await oauth("/my/orders");
  const {reconcile}=await import("../apps/finance/service.js");
  const {displayAddress}=await import("../apps/orders/chain.js");
  const payoutEnv={...fixture,DB:db};
  const address7="0x"+"d".repeat(40);
  const apply="/api/withdrawals",processPath="/api/admin/withdrawal";
  const request7=(amount="2.51")=>({network:"BEP20",recipient:address7,amount,submission:randomToken(16)});
  const funds=()=>db.prepare("SELECT * FROM funds WHERE id=145").first();
  const last=()=>db.prepare("SELECT * FROM withdrawals ORDER BY id DESC LIMIT 1").first();
  const renderedActor=async client=>{
    const html=await (await client("/admin/withdrawals")).text();
    assert.match(html,/当前账号权限/);
    return /name="expectedAdmin" value="(A[0-9]+)"/.exec(html)?.[1];
  };
  const adminUID=async name=>"A"+String(await db.prepare("SELECT id FROM admins WHERE username=?").bind(name).first("id")).padStart(5,"0");
  const ownerUID=await adminUID("owner");
  const process7=async(action,fields={},status=200)=>owner(processPath,{body:{expectedAdmin:ownerUID,id:String((await last()).id),action,...fields},status});
  async function financeActor(username,permission) {
    const client=browser();
    await owner("/api/admin/role",{body:{name:username,permissions:["finance.read",permission]}});
    const roleId=(await db.prepare("SELECT id FROM admin_roles WHERE name=?").bind(username).first()).id;
    const enrollment=await (await owner("/api/admin/enroll/start",{body:{username,password,roleId}})).json();
    const step=Math.floor(Date.now()/30000);
    await owner("/api/admin/enroll/finish",{body:{code:await totp(enrollment.secret,step)}});
    await client("/api/admin/login",{body:{username,password,code:await totp(enrollment.secret,step+1)}});
    return client;
  }
  const reviewer=await financeActor("reviewer","withdrawals.review");
  const sender=await financeActor("sender","withdrawals.manage");
  for (const client of [reviewer,sender]) await client("/admin/evidence/1/1",{status:403});
  const reviewUID=await adminUID("reviewer"),senderUID=await adminUID("sender");
  const payoutAction=async(action,fields={},status=200)=>sender(processPath,{body:{
    expectedAdmin:senderUID,id:String((await last()).id),action,...fields},status});
  const before7=await funds();
  await anonymous(apply,{body:request7(),status:401});
  await viewer("/admin/withdrawals",{status:403});
  for(const amount of ["0","2.5","2.50","2.5000001","3e0","-1"]) await user(apply,{body:request7(amount),status:400});
  await user(apply,{body:request7("999999"),status:409});
  await user(apply,{body:{...request7(),network:"TRC20"},status:400});
  const all=(before7.available/1e6).toFixed(6);
  const priorBalanceCount=(await counters(user)).balance;
  const attempts=await Promise.allSettled([user(apply,{body:request7(all)}),user(apply,{body:request7(all)})]);
  assert.equal((await counters(user)).balance,priorBalanceCount.split("/").map(n=>Number(n)+1).join("/"));
  assert.equal(attempts.filter(r=>r.status==="fulfilled").length,1);
  assert.match(attempts.find(r=>r.status==="rejected").reason.message,/balance_low/);
  assert.equal((await funds()).available,0);
  await viewer(processPath,{body:{id:"1",action:"approve"},status:403});
  await process7("reject",{note:"test reject"});
  assert.deepEqual(await funds(),before7);
  await process7("reject",{note:"again"},409);
  await user(apply,{body:request7()});
  const ref=String((await last()).id);
  assert.match(await (await reviewer("/admin/withdrawals")).text(),/审核通过/);
  assert.doesNotMatch(await (await sender("/admin/withdrawals")).text(),/审核通过/);
  assert.equal(await renderedActor(reviewer),reviewUID);
  assert.equal(await renderedActor(owner),ownerUID);
  const stale=await owner(processPath,{body:{id:ref,expectedAdmin:reviewUID,action:"approve"},status:409});
  assert.equal((await stale.json()).error,"admin_changed");
  assert.equal((await last()).status,"pending");
  await sender(processPath,{body:{expectedAdmin:senderUID,id:ref,action:"approve"},status:403});
  await reviewer(processPath,{body:{expectedAdmin:reviewUID,id:ref,action:"approve"}});
  await reviewer(processPath,{body:{expectedAdmin:reviewUID,id:ref,action:"claim"},status:403});
  assert.match(await (await sender("/admin/withdrawals")).text(),/领取出款任务/);
  assert.equal(await renderedActor(sender),senderUID);
  assert.match(await (await owner("/admin/withdrawals")).text(),/没有其他超级管理员可最终复核/);
  assert.doesNotMatch(await (await sender("/admin/withdrawals")).text(),/没有其他超级管理员可最终复核/);
  await owner(processPath,{body:{id:ref,expectedAdmin:senderUID,action:"claim"},status:409});
  assert.equal((await last()).status,"approved");
  await sender(processPath,{body:{expectedAdmin:senderUID,id:ref,action:"claim"}});
  await process7("claim",{},409);
  await sender(processPath,{body:{expectedAdmin:senderUID,id:ref,action:"uncertain",note:"timeout"}});
  await process7("resolve",{note:"missing attestation"},400);
  assert.equal((await funds()).reserved,2510000);
  await process7("resolve",{note:"no outstanding authorization",final:"yes"});
  assert.deepEqual(await funds(),before7);
  const walletPath="/api/admin/payout-wallet",reviewPath="/api/admin/payout-review";
  const alternate="0x"+"e".repeat(40);
  const addWallet={expectedAdmin:ownerUID,network:"BEP20",address:alternate,action:"add",preferred:"0"};
  await sender(walletPath,{body:addWallet,status:403});
  await owner(walletPath,{body:addWallet});
  await owner(walletPath,{body:addWallet,status:409});
  await user(apply,{body:{...request7(),recipient:alternate},status:409});
  for (const config of chains) {
    const {network,token,address}=config;
    const body={...request7(),network,recipient:await displayAddress(network,address7)};
    await user(apply,{body});
    const pending=await last();
    await user(apply,{body});
    assert.equal((await last()).id,pending.id);
    assert.equal((await funds()).reserved,2510000);
    assert.match(await (await user("/my/balance")).text(),/2.51 USDT/);
    assert.doesNotMatch(await (await oauth("/my/balance")).text(),/2.51 USDT/);
    assert.match(await (await owner("/admin/withdrawals?q=U00145&status=pending")).text(),/审核通过/);
    await owner("/admin/withdrawals?view=credits");
    await process7("approve");
    const approvedPage=await (await owner("/admin/withdrawals?id="+pending.id)).text();
    assert.match(approvedPage,/你是本单审核人，不能领取/);
    assert.doesNotMatch(approvedPage,/value="claim"/);
    const beforeDenied=await last();
    const denied=await process7("claim",{},403);
    assert.equal((await denied.json()).error,"withdraw_self_claim");
    assert.deepEqual(await last(),beforeDenied);
    assert.equal((await funds()).reserved,2510000);
    assert.match(await (await sender("/admin/withdrawals?id="+pending.id)).text(),/领取出款任务/);
    await payoutAction("claim");
    await payoutAction("register",{tx:word(7111)});
    blockTime=(await last()).started;
    solid=100;
    failed=false;
    const transfer={address:token,topics:["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",word(address),word(address7)],
      data:word(network==="TRC20"?10000n:10000n*10n**12n)};
    logs=[transfer];
    await reconcile(payoutEnv);
    assert.equal((await last()).status,"broadcast");
    solid=101;
    wrongChain=true;
    await reconcile(payoutEnv);
    assert.equal((await last()).status,"checking");
    wrongChain=false;
    for(const bad of [{data:word(1)},{address:address7},{topics:[transfer.topics[0],word(1),word(address7)]},{topics:[transfer.topics[0],word(address),word(1)]}]) {
      logs=[{...transfer,...bad}];
      await reconcile(payoutEnv);
      assert.equal((await last()).note,bad.topics?.[1]===word(1)?"unauthorized":bad.topics?"external":bad.data&&network==="TRC20"?"short":"mismatch");
      assert.equal((await funds()).reserved,2510000);
    }
    await process7("resolve",{note:"not proven",final:"yes"},409);
    const second={...transfer,topics:[transfer.topics[0],word(alternate),word(address7)]};
    logs=[transfer,second];
    await reconcile(payoutEnv);
    assert.equal((await last()).note,"mismatch");
    logs=[second];
    if(network==="TRC20"){
      await reconcile(payoutEnv);
      assert.equal((await last()).note,"unauthorized");
      logs=[transfer];
    } else {
      assert.equal((await last()).suggested,address);
    }
    await reconcile(payoutEnv);
    await reconcile(payoutEnv);
    assert.equal((await last()).status,"paid");
    assert.equal((await last()).actual_sender,network==="BEP20"?alternate:address);
    assert.equal((await funds()).reserved,0);
  }
  assert.match(await (await user("/my/balance?status=paid")).text(),/链上确认到账/);
  assert.equal((await funds()).withdrawn,5020000);
  assert.equal((await funds()).fees,5000000);
  assert.equal((await funds()).available,before7.available-5020000);
  await user(apply,{body:request7()});
  await process7("approve");
  await payoutAction("claim");
  await payoutAction("register",{tx:word(7111)},409);
  const failedHash="0x"+"9".repeat(64);
  await payoutAction("register",{tx:failedHash});
  const currentPayout=await last();
  blockTime=currentPayout.started;
  failed=true;
  logs=[];
  const matchingCall={hash:failedHash,blockNumber:"0x65",blockHash,from:currentPayout.sender,
    to:currentPayout.token,value:"0x0",input:"0xa9059cbb"+word(address7).slice(2)+word(10000n*10n**12n).slice(2)};
  for(const bad of [{from:address7},{to:address7},{input:"0x"},{blockHash:tx}]) {
    failedCall={...matchingCall,...bad};
    await reconcile(payoutEnv);
    assert.equal((await last()).note,"mismatch");
    await process7("resolve",{note:"wrong transfer",final:"yes"},409);
    assert.equal((await funds()).reserved,2510000);
  }
  failedCall=matchingCall;
  await reconcile(payoutEnv);
  assert.equal((await last()).note,"failed");
  assert.equal((await funds()).reserved,2510000);
  await process7("resolve",{note:"verified failed transfer",final:"yes"});
  assert.equal((await funds()).reserved,0);
  assert.match(await (await user("/my/balance?status=paid")).text(),/链上确认到账/);
  assert.equal((await funds()).withdrawn,5020000);
  assert.equal((await db.prepare("SELECT count(*) n FROM withdrawal_events WHERE status='paid' AND actor IS NULL").first()).n,2);
  assert.equal((await db.prepare("SELECT count(*) n FROM order_mail WHERE event='withdraw_paid'").first()).n,2);

  const walletId=(await db.prepare("SELECT id FROM payout_wallets WHERE address=?").bind(alternate).first()).id;
  await owner(walletPath,{body:{...addWallet,id:String(walletId),action:"revoke"}});
  await user(apply,{body:request7()});
  const rid=String((await last()).id);
  await process7("approve");
  await sender(processPath,{body:{expectedAdmin:senderUID,id:rid,action:"claim",suggested:alternate},status:409});
  await sender(processPath,{body:{expectedAdmin:senderUID,id:rid,action:"claim"}});
  const testTx="0x"+"8".repeat(64);
  await sender(processPath,{body:{expectedAdmin:senderUID,id:rid,action:"register",tx:testTx}});
  failed=false;
  blockTime=(await last()).started;
  logs=[{address:chain.token,topics:["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",word(alternate),word(address7)],data:word(10000n*10n**12n)}];
  await reconcile(payoutEnv);
  assert.equal((await last()).note,"unauthorized");
  receiptFailures=1;
  await reconcile(payoutEnv);
  const interrupted=await last();
  assert.equal(interrupted.note,"unavailable");
  assert.equal(interrupted.confirmed_block,101,"temporary outage discarded the original block");
  assert.equal(interrupted.actual_sender,null);
  assert.equal(interrupted.status,"checking");
  assert.equal((await funds()).reserved,2510000);
  await reconcile(payoutEnv);
  const payoutReview={expectedAdmin:reviewUID,id:rid,stage:"attest",tx:testTx,sender:alternate,block:"101",verified:"yes",reason:"synthetic receipt"};
  await sender(reviewPath,{body:payoutReview,status:403});
  await owner(reviewPath,{body:{...payoutReview,expectedAdmin:ownerUID,stage:"countersign"},status:409});
  await owner(reviewPath,{body:{...payoutReview,expectedAdmin:ownerUID},status:403});
  assert.match(await (await owner("/admin/withdrawals?id="+rid)).text(),/请等待提现审核员/);
  await reviewer(reviewPath,{body:payoutReview});
  await reconcile(payoutEnv);
  assert.equal((await last()).status,"checking");
  assert.match(await (await owner("/admin/withdrawals?id="+rid)).text(),/复核并等待链上复验/);
  await owner(reviewPath,{body:{...payoutReview,expectedAdmin:ownerUID,stage:"countersign"}});
  await reconcile(payoutEnv);
  assert.equal((await last()).note,"reviewed");
  assert.equal((await funds()).reserved,0);
  // Recovery: independent approval never issues a transfer or creates a second hold.
  const recoveryPath="/api/admin/payout-case";
  const recoveryLog=(to,micros)=>({address:chain.token,logIndex:"0x7",topics:[
    "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",word(alternate),word(to)],
    data:word(BigInt(micros)*10n**12n)});
  let serial=9000;
  const newTx=()=>word(++serial);
  for(const [kind,resolution,to,part] of [
    ["returned","retry",chain.address,10000],["external","retry","0x"+word(77).slice(-40),10000],
    ["short","supplement",address7,4000],["excess","excess",address7,11000],
    ["external","replace","0x"+"7".repeat(40),10000]
  ]){
    const baseline=await funds();
    await user(apply,{body:request7()});
    await process7("approve");
    await payoutAction("claim");
    const original=newTx(),replacement=newTx();
    await payoutAction("register",{tx:original});
    blockTime=(await last()).started;
    logs=[recoveryLog(to,part)];
    await reconcile(payoutEnv);
    const exception=await last();
    assert.equal(exception.note,kind);
    assert.equal(exception.status,"checking");
    const id=String(exception.id),url="/admin/withdrawals?id="+id;
    const proposal={id,kind,attempt:"1",tx:original,expectedAdmin:reviewUID,action:"request",
      resolution,verified:"yes",reason:"synthetic platform reconciliation",replacement};
    if(kind==="returned"){
      await reviewer(recoveryPath,{body:proposal,status:409});
      await db.prepare(`INSERT INTO chain_events(network,tx,event_index,block_height,block_time,token,address,amount,status,decimals,final_micros)
        VALUES('BEP20',?,7,101,?,?,?,'10000000000000000','unassigned',18,10000)`)
        .bind(original,blockTime,chain.token,chain.address).run();
      assert.match(await (await reviewer(url)).text(),/申请重新出款/);
      await owner("/api/admin/review",{body:{network:"BEP20",tx:original,index:"7",note:"conflict"},status:409});
    }
    await sender(recoveryPath,{body:{...proposal,expectedAdmin:senderUID},status:403});
    await owner(recoveryPath,{body:{...proposal,expectedAdmin:ownerUID},status:403});
    await reviewer(recoveryPath,{body:proposal});
    await reviewer(recoveryPath,{body:proposal,status:409});
    assert.match(await (await owner(url)).text(),/提交异常审批/);
    const getId=async()=>String(await db.prepare("SELECT max(id) n FROM payout_cases").first("n"));
    const approval={...proposal,caseId:await getId(),action:"approve",expectedAdmin:ownerUID};
    await reviewer(recoveryPath,{body:{...approval,expectedAdmin:reviewUID},status:403});
    if(kind==="returned"){
      await owner(recoveryPath,{body:{...approval,action:"reject"}});
      assert.equal((await last()).status,"checking");
      await reviewer(recoveryPath,{body:proposal});
      approval.caseId=await getId();
      receiptFailures=2;
      await owner(recoveryPath,{body:approval,status:503});
      assert.equal(receiptFailures,0);
      assert.equal((await last()).attempt,1);
      assert.equal((await funds()).reserved,2510000);
    }
    const originalLogs=logs;
    logs=[];
    await owner(recoveryPath,{body:approval,status:409});
    assert.equal((await funds()).reserved,2510000);
    logs=resolution==="replace"?[recoveryLog(address7,10000)]:originalLogs;
    if(kind==="external" && resolution==="retry"){
      // Simulate revocation between permission checks and the final RPC response.
      const ownerId=Number(ownerUID.slice(1));
      for(const [change,restore] of [
        ["UPDATE admins SET enabled=0 WHERE id=?","UPDATE admins SET enabled=1 WHERE id=?"],
        ["UPDATE admins SET role_id=2 WHERE id=?","UPDATE admins SET role_id=1 WHERE id=?"],
        ["UPDATE sessions SET expires_at=0 WHERE kind='admin' AND actor=?",
          "UPDATE sessions SET expires_at=unixepoch()+3600 WHERE kind='admin' AND actor=? AND expires_at=0"]
      ]){
        duringReceipt=()=>db.prepare(change).bind(ownerId).run();
        await owner(recoveryPath,{body:approval,status:409});
        assert.equal(duringReceipt,null);
        assert.equal((await last()).attempt,1);
        assert.equal((await funds()).reserved,2510000);
        assert.equal(await getId(),approval.caseId);
        await db.prepare(restore).bind(ownerId).run();
      }
      receiptFailures=1;
    }
    if(kind==="returned"){
      blockTx=original;
      for(blockMode of ["wrong","duplicate"]){
        await owner(recoveryPath,{body:approval,status:409});
        assert.equal((await last()).attempt,1);
        assert.equal((await funds()).reserved,2510000);
      }
      blockMode="archiveMissing";
      await owner(recoveryPath,{body:approval,status:503});
      assert.equal((await last()).attempt,1);
      blockMode="archiveValid";
      await reconcile(payoutEnv);
      assert.equal((await last()).attempt,1);
      assert.equal(archiveReads,2);
    }
    await owner(recoveryPath,{body:approval});
    if(kind==="returned") assert.equal(archiveReads,3);
    blockMode="";
    await owner(recoveryPath,{body:approval,status:409});
    assert.equal((await last()).attempt,2);
    if(resolution==="retry"||resolution==="supplement"){
      assert.equal((await last()).status,"approved");
      assert.equal((await funds()).reserved,2510000);
      assert.equal((await last()).tx,null);
      await payoutAction("claim",{},409);
      await process7("claim",{attempt:"2"},403);
      await payoutAction("claim",{attempt:"2"});
      await payoutAction("register",{attempt:"2",tx:original},409);
      await payoutAction("register",{attempt:"2",tx:replacement});
      blockTime=(await last()).started;
      logs=[recoveryLog(address7,10000-(resolution==="supplement"?part:0))];
      logs[0].topics[1]=word(chain.address);
    }
    if(resolution==="replace") logs[0].topics[1]=word(chain.address);
    await reconcile(payoutEnv);
    await reconcile(payoutEnv);
    assert.equal((await last()).status,"paid");
    assert.equal((await funds()).reserved,0);
    assert.equal((await funds()).fees,baseline.fees+2500000);
    assert.equal((await funds()).available,baseline.available-2510000);
    assert.equal(await db.prepare("SELECT count(*) n FROM withdrawal_events WHERE withdrawal=? AND status='paid'").bind(exception.id).first("n"),1);
    assert.match(await (await owner(url)).text(),new RegExp(original));
    if(kind==="returned"){
      assert.match(await (await owner("/admin/payments?q="+original)).text(),/出款异常回流/);
      await owner("/api/admin/review",{body:{network:"BEP20",tx:original,index:"7",note:"blocked"},status:409});
    }
  }
  // Four open investigations must not consume the entire scheduled scan.
  for(let i=0;i<5;i++){
    const sample=newTx();
    await db.prepare(`INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount,fee,status,tx,note,started)
      SELECT applicant,?,network,token,sender,recipient,amount,fee,?,?,?,started FROM withdrawals WHERE id=?`)
      .bind(sample,i<4?"checking":"broadcast",sample,i<4?"external":"",rid).run();
    if(i<4) await db.prepare(`INSERT INTO payout_cases(withdrawal,attempt,network,tx,handler,started,expected,kind,resolution,evidence,reviewer)
      SELECT w.id,1,w.network,w.tx,c.handler,w.started,w.amount-w.fee,'external','retry','fixture',c.reviewer
      FROM withdrawals w JOIN payout_cases c ON c.id=1 WHERE w.tx=?`).bind(sample).run();
  }
  const beforeQueue=await funds();
  blockTime=(await last()).started;
  logs=[recoveryLog(address7,10000)];
  logs[0].topics[1]=word(chain.address);
  await reconcile(payoutEnv);
  await reconcile(payoutEnv);
  assert.equal((await last()).status,"paid","pending cases starved a confirmed payout");
  assert.equal((await funds()).reserved,beforeQueue.reserved-2510000);
  assert.equal((await funds()).fees,beforeQueue.fees+2500000);
  assert.equal((await funds()).available,beforeQueue.available);
  assert.equal(await db.prepare("SELECT count(*) n FROM payout_cases WHERE decision IS NULL").first("n"),4);
  logs=[];
  await user("/api/matches/quote",{body:{id:3,price:24}});
  await oauth("/api/matches/confirm",{body:{id:3,revision:1}});
  const exp = await db.prepare("SELECT * FROM orders WHERE match_id=3").first();
  assert.equal(exp.deadline,exp.created_at+2700);
  assert.match(await (await user("/orders/"+exp.id)).text(),/data-payment-until="/);
  await expireUnreserved(db);
  assert.equal((await db.prepare("SELECT state FROM orders WHERE id=?").bind(exp.id).first()).state,"ready");
  await db.prepare("UPDATE orders SET deadline=unixepoch() WHERE id=?").bind(exp.id).run();
  await user("/api/orders/reserve",{body:{id:String(exp.id),network:"BEP20"},status:409});
  await expireUnreserved(db);
  await expireUnreserved(db);
  assert.equal((await db.prepare("SELECT state FROM orders WHERE id=?").bind(exp.id).first()).state,"closed");
  assert.equal((await db.prepare("SELECT status FROM listings WHERE id=?").bind(expiringId).first()).status,"open");
  const reviewBody={network:chain.network,tx,index:"3",note:"fixture"};
  await owner("/api/admin/review",{body:reviewBody});
  await owner("/api/admin/review",{body:reviewBody,status:409});
  const correction="/api/admin/correction";
  const body12={...reviewBody,target:secondSale.id,action:"request",proof:"local test only"};
  await owner(correction,{body:body12,status:409});
  failed=false;
  logs=[];
  const manual=await publishSale();
  const request12={...body12,index:"9",target:manual.id};
  blockTime=manual.starts_at-1;
  logs=[{blockNumber:"0x65",transactionHash:tx,logIndex:"0x9",address:chain.token,blockHash,
    topics:["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",word(1),word(chain.address)],
    data:word(BigInt(manual.payable_amount)*10n**12n)}];
  solid=100;
  await scan(db,chain);
  await owner(correction,{body:request12,status:409});
  solid=101;
  await scan(db,chain);
  for (const client of [viewer,reviewer,sender]) {
    await client(correction,{body:request12,status:403});
    await client("/api/admin/review",{body:{...reviewBody,index:"9"},status:403});
  }
  await owner(correction,{body:{...request12,target:sale.id},status:409});
  assert.match(await (await owner("/admin/payments?status=exception")).text(),/申请补单/);
  const rejectMismatch=async body=>{
    for(const [field,value] of [["final_micros",null],["final_micros",manual.payable_amount+1],
      ["token","wrong"],["address","wrong"]]) {
      const event=db.prepare("SELECT * FROM chain_events WHERE tx=? AND event_index=9").bind(tx);
      const original=await event.first();
      const change=v=>db.prepare("UPDATE chain_events SET "+field+"=? WHERE tx=? AND event_index=9").bind(v,tx).run();
      await change(value);
      await owner(correction,{body,status:409});
      await change(original[field]);
    }
    const clue=v=>db.prepare("UPDATE listing_matches SET payment_evidence_at=? WHERE id=?").bind(v,manual.match_id).run();
    await clue(1);
    await owner(correction,{body,status:409});
    await clue(null);
    await owner(correction,{body:{...body,network:"TRC20"},status:409});
    assert.equal((await db.prepare("SELECT state FROM orders WHERE id=?").bind(manual.id).first()).state,"pay");
  };
  assert.match(await (await owner("/admin/payments?status=exception&q="+tx)).text(),/申请补单/);
  assert.doesNotMatch(await (await owner("/admin/payments?status=exception&q=not-a-test-transfer")).text(),/申请补单/);
  const challengeReceipt=async body=>{
    const saved=logs;
    logs=[];
    await owner(correction,{body,status:409});
    logs=[{...saved[0],data:word(BigInt(manual.payable_amount+1)*10n**12n)}];
    await owner(correction,{body,status:409});
    logs=[saved[0],saved[0]];
    await owner(correction,{body,status:409});
    logs=[{...saved[0],removed:true}];
    await owner(correction,{body,status:409});
    logs=saved;
    const mark=value=>db.prepare("UPDATE listing_matches SET payment_evidence_at=? WHERE id=?").bind(value,manual.match_id).run();
    duringReceipt=()=>mark(1);
    await owner(correction,{body,status:409});
    assert.equal(duringReceipt,null);
    await mark(null);
    solid=100;
    await owner(correction,{body,status:409});
    solid=101;
    wrongChain=true;
    await owner(correction,{body,status:409});
    wrongChain=false;
    receiptFailures=1;
    await owner(correction,{body,status:503});
    assert.equal(receiptFailures,0);
    assert.equal(await db.prepare("SELECT state FROM orders WHERE id=?").bind(manual.id).first("state"),"pay");
  };
  await challengeReceipt(request12);
  await rejectMismatch(request12);
  await owner(correction,{body:request12});
  await owner(correction,{body:request12,status:409});
  const approve12={...request12,action:"approve"};
  await sender(correction,{body:approve12,status:403});
  await reviewer(correction,{body:approve12,status:403});
  await challengeReceipt(approve12);
  await rejectMismatch(approve12);
  const correctionBalances=()=>db.prepare("SELECT * FROM funds WHERE id IN (?,?) ORDER BY id").bind(manual.buyer,manual.seller).all().then(r=>r.results);
  const beforeApproval=await correctionBalances();
  const prior=await funds();
  const approvalAttempts=await Promise.all([1,2].map(()=>owner(correction,{body:approve12,status:[200,409]})));
  assert.deepEqual(approvalAttempts.map(r=>r.status).sort(),[200,409]);
  await owner(correction,{body:approve12,status:409});
  await scan(db,chain);
  assert.deepEqual(await funds(),prior);
  assert.deepEqual(await correctionBalances(),beforeApproval);
  assert.equal(await db.prepare("SELECT count(*) n FROM settlements WHERE order_id=?").bind(manual.id).first("n"),0);
  assert.equal((await db.prepare("SELECT state FROM orders WHERE id=?").bind(manual.id).first()).state,"paid");
  assert.equal((await db.prepare("SELECT count(*) n FROM order_mail WHERE event='delivery' AND source_id=?").bind(manual.id).first()).n,1);
  assert.match(await (await owner("/admin/orders?id="+manual.id+"&q=U00145&status=paid")).text(),/已核销/);
  assert.match(await (await owner("/admin/orders?status=closed&id="+manual.id)).text(),/暂无记录/);
  assert.equal((await (await owner("/api/admin/audit?q=correction.")).json()).records.length,2);
  const credited=await db.prepare("SELECT o.paid_at,c.approved,c.applicant,c.approver FROM orders o JOIN payment_corrections c ON o.id=c.target WHERE o.id=?").bind(manual.id).first();
  assert.ok(credited.approved);
  assert.equal(credited.approved,credited.paid_at);
  assert.equal(credited.applicant,credited.approver);

  // A rejection inside the review window leaves the original deadline intact.
  const active=await paidFixture();
  await user(delivered,{body:delivery(active)});
  const reviewDeadline=()=>db.prepare("SELECT review_until FROM deliveries WHERE order_id=?").bind(active).first();
  const until=await reviewDeadline();
  const complaint={...requestCase(active),kind:"complaint"};
  await oauth(dispute,{body:complaint});
  const activeCase=await db.prepare("SELECT id FROM disputes WHERE order_id=?").bind(active).first();
  await owner(decide,{body:decision(activeCase.id,"reject")});
  assert.deepEqual(await reviewDeadline(),until);
  assert.equal(await settlement(active),null);
  const restored=await buyerPage(active);
  assert.match(restored,/data-release/);
  assert.doesNotMatch(restored,/data-api="\/api\/orders\/dispute"/);
  await oauth(dispute,{body:complaint,status:409});
  await oauth(confirm,{body:{id:String(active)}});
  await oauth(confirm,{body:{id:String(active)},status:409});
  assert.equal((await settlement(active)).reason,"confirmed");
  const repeat=await paidFixture();
  await user(delivered,{body:delivery(repeat)});
  const typed={...requestCase(repeat),kind:"complaint"};
  await oauth(dispute,{body:{...typed,buyerType:""},status:400});
  await oauth(dispute,{body:{...typed,sellerType:"Email"},status:400});
  await oauth(dispute,{body:typed});
  const lastCase=()=>db.prepare("SELECT max(id) id FROM disputes WHERE order_id=?").bind(repeat).first("id");
  const previous=await lastCase();
  const caseDetail=await (await owner("/admin/disputes?id="+previous)).text();
  for(const label of ["买家联系方式","商家联系方式","Telegram · buyer","QQ · seller","订单从新交付"]) assert.ok(caseDetail.includes(label));
  await ageReview(repeat);
  const originalFunds=await balances();
  await Promise.all([owner(decide,{body:decision(previous,"redeliver")}),settleDue(db)]);
  await owner(decide,{body:decision(previous,"refund"),status:409});
  await settleDue(db);
  assert.equal(await settlement(repeat),null);
  assert.deepEqual(await balances(),originalFunds);
  assert.deepEqual(await db.prepare("SELECT submitted,review_until,state,cycle FROM fulfillment WHERE id=?").bind(repeat).first(),
    {submitted:null,review_until:null,state:"paid",cycle:1});
  await user(delivered,{body:delivery(repeat),status:409});
  await user(delivered,{body:{...delivery(repeat),proof:"new proof",cycle:"1"}});
  await oauth(confirm,{body:{id:String(repeat)},status:409});
  assert.equal(await db.prepare("SELECT review_until-submitted span FROM deliveries WHERE order_id=?").bind(repeat).first("span"),86400);
  assert.match(await (await owner("/admin/disputes?id="+previous)).text(),/test &lt;proof&gt;/);
  await oauth(dispute,{body:{...typed,cycle:"1"}});
  await owner(decide,{body:decision(await lastCase(),"refund")});
  await settleDue(db);
  assert.equal((await settlement(repeat)).reason,"refund");
  assert.match(await (await owner("/admin/orders?id="+repeat)).text(),/关联发布订单号/);
  assert.match(await buyerPage(repeat),/发布类型/);
  await viewer("/admin/withdrawals?view=holders",{status:403});
  assert.match(await (await owner("/admin/withdrawals?view=holders")).text(),/可提现余额持有人/);
  assert.match(await (await oauth("/my/balance?view=activity&kind=refund&ref="+repeat)).text(),/可提现变动/);
  assert.doesNotMatch(await (await user("/my/balance?view=activity&kind=refund&ref="+repeat)).text(),/可提现变动/);
  assert.match(await (await user("/my/balance?view=activity&kind=paid")).text(),/预留变动/);
  // Updating an older trade must outrank a more recent order ID.
  const account=await db.prepare("SELECT buyer FROM orders WHERE id=?").bind(repeat).first("buyer");
  const latest=async()=>(await participantMatches(db,account,null)).results[0].order_id;
  assert.equal(await latest(),repeat);
  await oauth(dispute,{body:{...requestCase(active),kind:"complaint"}});
  assert.equal(await latest(),active);
  const warrantyId=await db.prepare("SELECT id FROM disputes WHERE order_id=? AND decision IS NULL").bind(active).first("id");
  await owner(decide,{body:decision(warrantyId,"handled")});
  const outsider=browser(), outsideEmail="outside@example.test";
  await outsider("/api/email/code",{body:{email:outsideEmail,purpose:"login"}});
  await outsider("/api/user/login",{body:{...payload,email:outsideEmail,code:sent.text.match(/\d{6}/)[0]}});
  const transferTemplate=logs[0];
  for(const [i,item] of cases.entries()){
    const demandKind=item.kind.startsWith("buy-");
    const buyer=demandKind?user:oauth, seller=demandKind?oauth:user;
    await user("/api/listings",{body:{...common,...item,submission:randomToken(16)},status:201});
    const listing=await db.prepare("SELECT max(id) id FROM listings").first();
    await oauth("/api/matches/start",{body:{...listing,contactType:"Telegram",contact:"test contact"}});
    const match=await db.prepare("SELECT id,quote_deadline FROM listing_matches WHERE listing_id=?").bind(listing.id).first();
    if(demandKind){
      for(const price of [12,13]) await buyer("/api/matches/quote",{body:{id:match.id,price}});
      assert.deepEqual(await db.prepare("SELECT id,quote_deadline FROM listing_matches WHERE id=?").bind(match.id).first(),match);
      await seller("/api/matches/confirm",{body:{id:match.id,revision:1},status:409});
      await seller("/api/matches/confirm",{body:{id:match.id,revision:2}});
    }
    const currentOrder=()=>db.prepare("SELECT * FROM orders WHERE match_id=?").bind(match.id).first();
    const id=String((await currentOrder()).id), reserveBody={id,network:chain.network};
    await outsider("/orders/"+id,{status:404});
    for(const actor of [seller,outsider]) await actor("/api/orders/reserve",{body:reserveBody,status:404});
    await buyer("/api/orders/reserve",{body:reserveBody});
    const order=await currentOrder();
    blockTime=order.starts_at;
    logs=[{...transferTemplate,logIndex:"0x"+(10+i).toString(16),data:word(BigInt(order.payable_amount)*10n**12n)}];
    solid=100;
    await scan(db,chain);
    assert.equal((await currentOrder()).state,"pending");
    await buyer("/api/matches/cancel",{body:{id:match.id},status:409});
    solid=101;
    await scan(db,chain);
    await scan(db,chain);
    assert.equal((await currentOrder()).state,"paid");
    await outsider(delivered,{body:delivery(id),status:409});
    await seller(delivered,{body:delivery(id)});
    await outsider(dispute,{body:requestCase(id),status:409});
    await outsider(confirm,{body:{id},status:409});
    await buyer(confirm,{body:{id}});
    const paid=await settlement(id);
    assert.equal(paid.beneficiary,order.seller);
    assert.equal(paid.credit+paid.revenue,order.payable_amount);
    assert.equal((await db.prepare("SELECT count(*) n FROM order_mail WHERE source_id=? AND event IN ('delivery','balance')").bind(id).first()).n,2);
    t.diagnostic(JSON.stringify({kind:item.kind,id,deadline:order.deadline,posted:paid.posted}));
  }
  // Isolate approval from the scanner by seeding a final late event in local D1.
  for(const [index,state] of [[20,"pay"],[21,"cancelled"],[22,"closed"]]){
    const target=await publishSale();
    await db.prepare("UPDATE orders SET starts_at=unixepoch()-2800,deadline=unixepoch()-100 WHERE id=?").bind(target.id).run();
    await db.prepare(`INSERT INTO chain_events(network,tx,event_index,block_height,block_time,token,address,amount,order_id,status,decimals,final_micros)
      SELECT network,?,?,101,deadline+1,token,address,?,id,'late',18,payable_amount FROM orders WHERE id=?`)
      .bind(tx,index,String(BigInt(target.payable_amount)*10n**12n),target.id).run();
    blockTime=await db.prepare("SELECT deadline+1 AS t FROM orders WHERE id=?").bind(target.id).first("t");
    logs=[{...recoveryLog(chain.address,target.payable_amount),blockNumber:"0x65",blockHash,transactionHash:tx,logIndex:hex(index)}];
    const request={...body12,index:String(index),target:target.id};
    await owner(correction,{body:request});
    if(state!=="pay") await db.prepare("UPDATE orders SET state=? WHERE id=?").bind(state,target.id).run();
    const approve={...request,action:"approve"};
    await owner(correction,{body:approve,status:state==="pay"?200:409});
    const finalOrder=await db.prepare("SELECT state,paid_at FROM orders WHERE id=?").bind(target.id).first();
    assert.equal(finalOrder.state,state==="pay"?"paid":state);
    assert.equal(Boolean(finalOrder.paid_at),state==="pay");
    await owner(correction,{body:approve,status:409});
  }
  // New orders and distinct synthetic hashes. No staging events are imported.
  {
    const sample=label=>publishSale("0",{...cases[2],price:"50",hours:"24",title:label});
    const deposit=async(order,micros,time)=>{
      const hash=newTx();
      blockTime=time;
      logs=[{...recoveryLog(chain.address,micros),blockNumber:"0x65",blockHash,transactionHash:hash}];
      await scan(db,chain);
      await scan(db,chain);
      const events=(await db.prepare("SELECT status,order_id,final_micros FROM chain_events WHERE network=? AND tx=?")
        .bind(chain.network,hash).all()).results;
      assert.equal(events.length,1);
      assert.equal(events[0].final_micros,micros);
      return {event:events[0],body:{network:chain.network,tx:hash,index:"7",action:"request",
        target:order.id,proof:"isolated test receipt",note:"isolated event review"}};
    };
    const snapshot=order=>db.prepare("SELECT * FROM funds WHERE id IN (?,?) ORDER BY id")
      .bind(order.buyer,order.seller).all().then(r=>r.results);
    const state=order=>db.prepare("SELECT state FROM orders WHERE id=?").bind(order.id).first("state");
    const reviewOnly=async body=>{
      await viewer("/api/admin/review",{body,status:403});
      const replies=await Promise.all([1,2].map(()=>owner("/api/admin/review",{body,status:[200,409]})));
      assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
      assert.equal(await db.prepare("SELECT count(*) n FROM payment_reviews WHERE network=? AND tx=? AND event_index=7")
        .bind(body.network,body.tx).first("n"),1);
    };
    const e1=await sample("B16-E1");
    const baseline=await snapshot(e1);
    for(const [delta,expected] of [[-1,"unassigned"],[1,"unassigned"],[0,"credited"],[0,"duplicate"]]){
      const {event,body}=await deposit(e1,e1.payable_amount+delta,e1.starts_at);
      assert.equal(event.status,expected);
      assert.equal(event.order_id,delta?null:e1.id);
      if(expected!=="credited") await reviewOnly(body);
      else await owner("/api/admin/review",{body,status:409});
      for(const action of ["request","approve"]) await owner(correction,{body:{...body,action},status:409});
      assert.equal(await state(e1),delta?"pay":"paid");
      assert.deepEqual(await snapshot(e1),baseline);
    }
    const e2=await sample("B16-E2");
    const {event,body}=await deposit(e2,e2.payable_amount,e2.starts_at-1);
    assert.equal(event.status,"early");
    await reviewOnly(body);
    assert.equal(await state(e2),"pay");
    await owner(correction,{body:{...body,action:"approve"},status:409});
    await owner(correction,{body});
    assert.equal(await state(e2),"pay");
    assert.deepEqual(await snapshot(e2),baseline);
    await owner(correction,{body:{...body,action:"approve"}});
    await owner(correction,{body:{...body,action:"approve"},status:409});
    await owner(correction,{body,status:409});
    await scan(db,chain);
    // A normal payment wins while the earlier correction awaits approval.
    const e3=await sample("B16-E3");
    const earlier=await deposit(e3,e3.payable_amount,e3.starts_at-1);
    assert.equal(earlier.event.status,"early");
    await owner(correction,{body:earlier.body});
    const live=await deposit(e3,e3.payable_amount,e3.starts_at);
    assert.equal(live.event.status,"credited");
    await owner(correction,{body:{...earlier.body,action:"approve"},status:409});
    const stale=await db.prepare(`SELECT e.status,c.approved FROM payment_corrections c
      JOIN chain_events e USING(network,tx,event_index) WHERE c.target=?`).bind(e3.id).first();
    assert.deepEqual(stale,{status:"early",approved:null});
    const stalePage=await (await owner("/admin/payments?status=requested&q="+earlier.body.tx)).text();
    assert.match(stalePage,/已不符合补单条件/);
    assert.doesNotMatch(stalePage,/批准核销并开始交付/);
    for(const order of [e1,e2,e3]){
      assert.equal(await state(order),"paid");
      assert.deepEqual(await snapshot(order),baseline);
      assert.equal(await settlement(order.id),null);
      assert.equal(await db.prepare("SELECT count(*) n FROM chain_events WHERE order_id=? AND status='credited'").bind(order.id).first("n"),1);
      assert.equal(await db.prepare("SELECT count(*) n FROM order_mail WHERE event='delivery' AND source_id=?").bind(order.id).first("n"),1);
    }
    t.diagnostic("E1/E2/E3: seven transfers, four reviews, one approved and one stale correction, three credits, zero balance changes");
    const api="/api/admin/deposit";
    // A new early receipt exercises both competing manual paths.
    {
      const order=await sample("B16-E4");
      const before=await snapshot(order);
      const {body,event}=await deposit(order,order.payable_amount,order.starts_at-1);
      assert.equal(event.status,"early");
      await reviewOnly(body);
      const ref=String(await db.prepare("SELECT rowid ref FROM chain_events WHERE tx=?").bind(body.tx).first("ref"));
      const race=async action=>{
        const replies=await Promise.all([1,2].map(()=>owner(correction,{body:{...body,action},status:[200,409]})));
        assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
      };
      await race("request");
      assert.equal(await state(order),"pay");
      for(const kind of ["credit","refund"]) await reviewer(api,{body:{action:"request",kind,ref,tx:body.tx,
        index:"7",previous:"0",expectedAdmin:reviewUID,beneficiary:"U00145",reason:"isolated conflict",verified:"yes"},status:409});
      await race("approve");
      await scan(db,chain);
      assert.equal(await state(order),"paid");
      assert.deepEqual(await snapshot(order),before);
      assert.equal(await settlement(order.id),null);
      assert.equal(await db.prepare("SELECT count(*) n FROM payment_corrections WHERE target=? AND approved IS NOT NULL").bind(order.id).first("n"),1);
      assert.equal(await db.prepare("SELECT count(*) n FROM order_mail WHERE event='delivery' AND source_id=?").bind(order.id).first("n"),1);
      assert.equal(await db.prepare("SELECT count(*) n FROM deposit_actions WHERE tx=?").bind(body.tx).first("n"),0);
      t.diagnostic("E4: concurrent correction request and approval, one delivery notice, no deposit action or settlement");
    }
    {
      const order=await sample("B16-MANUAL");
      const before=await snapshot(order);
      const arm="/api/admin/staging-correction";
      assert.match(await (await oauth("/orders/"+order.id)).text(),/预发样本尚未启用/);
      const args={id:String(order.id),micros:String(order.payable_amount),confirm:"B16-MANUAL",expectedAdmin:ownerUID};
      const detail="/admin/orders?id="+order.id;
      assert.match(await (await owner(detail)).text(),/启用预发补单验收/);
      await reviewer(arm,{body:{...args,expectedAdmin:reviewUID},status:403});
      await owner(arm,{body:{...args,micros:"1"},status:409});
      await owner(arm,{body:args});
      await owner(arm,{body:args,status:409});
      assert.match(await (await oauth("/orders/"+order.id)).text(),/本单已启用预发补单验收/);
      const manual={...chain,manual:true};
      const hash=newTx();
      blockTime=await db.prepare("SELECT armed FROM staging_corrections WHERE order_id=?").bind(order.id).first("armed");
      logs=[{...recoveryLog(chain.address,order.payable_amount),blockNumber:"0x65",blockHash,transactionHash:hash}];
      logs[0].topics[1]=word(424242);
      const body={network:chain.network,tx:hash,index:"7",target:order.id,action:"request",proof:"fresh test payment"};
      solid=100;
      await scan(db,manual);
      await owner(correction,{body,status:409});
      solid=101;
      await scan(db,manual);
      await scan(db,manual);
      assert.equal(await state(order),"pay");
      const pending=await (await oauth("/orders/"+order.id)).text();
      assert.match(pending,/等待人工补单/);
      assert.doesNotMatch(pending,/data-copy=/);
      assert.match(await (await owner("/admin/payments?status=manual")).text(),/申请补单/);
      await owner(correction,{body});
      assert.equal(await state(order),"pay");
      await owner(correction,{body:{...body,action:"approve"}});
      await owner(correction,{body:{...body,action:"approve"},status:409});
      await scan(db,manual);
      assert.equal(await state(order),"paid");
      assert.deepEqual(await snapshot(order),before);
      assert.equal(await settlement(order.id),null);
      assert.equal(await db.prepare("SELECT count(*) n FROM order_mail WHERE event='delivery' AND source_id=?").bind(order.id).first("n"),1);
      const normal=await sample("B16-ORDINARY");
      await owner(arm,{body:{...args,id:String(normal.id),micros:String(normal.payable_amount)},status:409});
      blockTime=normal.starts_at;
      logs=[{...recoveryLog(chain.address,normal.payable_amount),blockNumber:"0x65",blockHash,transactionHash:newTx()}];
      await scan(db,manual);
      assert.equal(await state(normal),"paid");
      t.diagnostic("B16-MANUAL: staged payment held until approval, one notice, no settlement");
    }
    const {reconcileRefunds}=await import("../apps/finance/deposits.js");
    const beforeCredit=await funds();
    for(const [kind,amount] of [["credit",42123456],["refund",41234567]]){
      const hash=newTx();
      blockTime=Math.floor(Date.now()/1000);
      logs=[{...recoveryLog(chain.address,amount),blockNumber:"0x65",blockHash,transactionHash:hash}];
      logs[0].topics[1]=word(424242);
      await scan(db,chain);
      const ref=String(await db.prepare("SELECT rowid ref FROM chain_events WHERE tx=?").bind(hash).first("ref"));
      await reviewOnly({network:chain.network,tx:hash,index:"7",note:"isolated event review"});
      const req={action:"request",kind,ref,tx:hash,index:"7",previous:"0",expectedAdmin:reviewUID,
        beneficiary:"U00145",reason:"synthetic attribution",verified:"yes"};
      const pageFor=async client=>(await client("/admin/deposits?id="+ref)).text();
      const ready=await pageFor(reviewer);
      assert.match(ready,/name="beneficiary"/);
      assert.match(ready,/<button type="submit"><span data-zh="申请计入可提现余额"/);
      assert.match(ready,/name="previous" value="0"/);
      const ownerView=await pageFor(owner);
      assert.match(ownerView,/超级管理员负责审批/);
      assert.doesNotMatch(ownerView,/name="beneficiary"/);
      assert.match(await pageFor(sender),/当前角色无申请权限/);
      await sender(api,{body:{...req,expectedAdmin:senderUID},status:403});
      const race=async(client,body)=>assert.deepEqual((await Promise.all([1,2].map(()=>client(api,{body,status:[200,409]})))).map(r=>r.status).sort(),[200,409]);
      await race(reviewer,req);
      const item=()=>db.prepare("SELECT * FROM deposit_actions WHERE tx=?").bind(hash).first();
      const approval={...req,id:String((await item()).id),action:"approve",expectedAdmin:ownerUID};
      assert.match(await pageFor(owner),kind==="credit"?/批准并计入余额/:/批准原路退款/);
      assert.doesNotMatch(await pageFor(reviewer),/name="beneficiary"/);
      if(kind==="credit"){
        blockTx=hash;
        blockMode="archiveMissing";
        await owner(api,{body:approval,status:503});
        blockMode="duplicate";
        await owner(api,{body:approval,status:409});
        assert.equal((await item()).state,"pending");
        assert.deepEqual(await funds(),beforeCredit);
        blockMode="limited";
      }
      await race(owner,approval);
      blockMode="";
      await reviewer(api,{body:{...req,kind:kind==="credit"?"refund":"credit"},status:409});
      if(kind==="credit"){
        assert.equal((await item()).state,"credited");
      }else{
        const claim={...approval,action:"claim",expectedAdmin:senderUID};
        await race(sender,claim);
        await sender(api,{body:{...claim,action:"register",hash},status:409});
        const registration={...claim,action:"register",hash:newTx()};
        await race(sender,registration);
        blockTime=(await item()).started;
        logs=[recoveryLog("0x"+word(424242).slice(-40),amount)];
        logs[0].topics[1]=word(chain.address);
        await reconcileRefunds(payoutEnv);
        await reconcileRefunds(payoutEnv);
        assert.equal((await item()).state,"refunded");
        await sender(api,{body:claim,status:409});
        await sender(api,{body:registration,status:409});
        await sender(api,{body:{...registration,hash:newTx()},status:409});
        await owner(api,{body:approval,status:409});
        for(const next of ["refund","credit"])
          await reviewer(api,{body:{...req,kind:next,previous:approval.id},status:409});
        assert.equal((await item()).refund_tx,registration.hash);
        assert.equal(await db.prepare("SELECT count(*) n FROM deposit_history WHERE action_id=? AND state='refunded'")
          .bind(approval.id).first("n"),1);
      }
      assert.deepEqual(await funds(),{...beforeCredit,available:beforeCredit.available+42123456});
    }
    logs=[];
  }
  // Cross a page boundary with the same seller and category.
  for(let i=0;i<21;i++) await publishSale();
  const expectedIds=(await db.prepare(`SELECT id FROM orders WHERE seller=145
    AND json_extract(terms,'$.kind')='service' AND state='pay' ORDER BY created_at DESC,id DESC`).all()).results;
  assert.ok(expectedIds.length>20 && expectedIds.length<=40);
  for(const lang of ["zh","en"]){
    const ids=[];
    for(const page of [1,2]){
      const html=await (await owner("/admin/orders?kind=service&status=pay&q=U00145&lang="+lang+"&page="+page)).text();
      ids.push(...Array.from(html.matchAll(/<article><h2><a href="\?id=(\d+)"/g),m=>Number(m[1])));
      if(page===1) assert.match(html,/kind=service&amp;status=pay&amp;q=U00145&amp;lang=\w+&amp;page=2/);
    }
    assert.deepEqual(ids,expectedIds.map(row=>row.id));
  }
  // Keep the timestamp constant so the id tie-breaker is exercised on both pages.
  await db.prepare(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<21)
    INSERT INTO listings(owner_id,owner_email,owner_name,submission_key,kind,title,channel,contact,details,created_at,updated_at)
    SELECT owner_id,owner_email,owner_name,'b14-'||n,kind,'B14Market '||n,channel,contact,details,unixepoch(),unixepoch()
    FROM listings,seq WHERE listings.id=1`).run();
  const marketIds=(await db.prepare("SELECT id FROM listings WHERE title LIKE 'B14Market %' ORDER BY id DESC").all()).results;
  assert.equal(marketIds.length,21);
  for(const lang of ["zh","en"]){
    const ids=[];
    for(const page of [1,2]){
      const html=await (await anonymous("/market?q=B14Market&kind=sell-app&platform=apple&page="+page+"&lang="+lang)).text();
      ids.push(...Array.from(html.matchAll(/class="tile" href="\/listings\/(\d+)">/g),m=>Number(m[1])));
      if(page===1) assert.match(html,/page=2&amp;q=B14Market&amp;kind=sell-app&amp;platform=apple/);
    }
    assert.deepEqual(ids,marketIds.map(row=>row.id));
  }
  {
    // Delegating one sensitive capability must not grant the other.
    const setRights=permissions=>owner("/api/admin/role",{body:{id:roleId,name:"Read only",permissions}});
    const securePath="/api/admin/security", pricePath="/api/admin/reprice";
    for(const right of ["users.security","orders.reprice"]) {
      await owner("/api/admin/role",{body:{name:"Invalid",permissions:[right]},status:400});
    }
    await viewer(securePath,{body:{},status:403});
    await viewer(pricePath,{body:{},status:403});
    await setRights(["users.read","users.security"]);
    await viewer(pricePath,{body:{},status:403});
    const account=(await db.prepare("SELECT id FROM users WHERE email=?").bind(outsideEmail).first()).id;
    const changedEmail="new-owner@example.test";
    const accountEdit={id:account,version:"0",previousEmail:outsideEmail,email:changedEmail,password:randomToken()};
    await viewer(securePath,{body:{...accountEdit,email},status:409});
    await viewer(securePath,{body:{...accountEdit,password:"short"},status:400});
    await outsider("/my");
    await viewer(securePath,{body:accountEdit});
    await outsider("/my",{status:303});
    await viewer(securePath,{body:accountEdit,status:409});
    const relog={method:"password",email:changedEmail,password:accountEdit.password};
    await outsider("/api/user/login",{body:relog});
    const reset={...accountEdit,previousEmail:changedEmail,version:"1",password:randomToken()};
    await owner(securePath,{body:reset});
    await outsider("/my",{status:303});
    await outsider("/api/user/login",{body:relog,status:401});
    await outsider("/api/user/login",{body:{...relog,password:reset.password}});
    const auditText=await (await owner("/api/admin/audit?q=user.")).text();
    assert.ok(!auditText.includes(reset.password)&&!auditText.includes(changedEmail));
    await setRights(["orders.read","orders.reprice"]);
    await viewer(securePath,{body:reset,status:403});
    await viewer("/api/admin/correction",{body:{},status:403});
    await user("/api/listings",{body:{...common,...cases[1],submission:randomToken(16)},status:201});
    const editableListing=await db.prepare("SELECT max(id) id FROM listings").first();
    await oauth("/api/matches/start",{body:editableListing,status:400});
    await oauth("/api/matches/start",{body:{...editableListing,contactType:"Telegram",contact:"  required contact  "}});
    const priced=()=>db.prepare("SELECT o.*,m.matcher_contact FROM orders o JOIN listing_matches m ON m.id=o.match_id WHERE m.listing_id=?").bind(editableListing.id).first();
    const original=await priced();
    assert.equal(original.matcher_contact,"Telegram · required contact");
    const editPrice={id:String(original.id),version:"0",state:"ready",principal:"90.05",fee:"1.000001",reason:"fixture edit"};
    assert.match(await (await viewer("/admin/orders?id="+original.id)).text(),/data-sensitive/);
    for(const bad of [{reason:"  "},{principal:"0"},{fee:"-1"},{fee:"1.0000001"}]) {
      await viewer(pricePath,{body:{...editPrice,...bad},status:400});
    }
    await viewer(pricePath,{body:editPrice});
    assert.equal((await priced()).original_amount,91050001);
    assert.equal((await priced()).network,null);
    const reserveNew={id:editPrice.id,network:chain.network};
    await oauth("/api/orders/reserve",{body:reserveNew,status:409});
    await oauth("/api/orders/reserve",{body:{...reserveNew,version:"1"}});
    const beforePrice=await priced();
    const versionPath="/api/orders/version?id="+editPrice.id;
    await outsider(versionPath,{status:404});
    assert.equal((await (await oauth(versionPath)).json()).price_version,1);
    const adjust={...editPrice,state:"pay",fee:"2",version:"1"};
    const changes=await Promise.all([viewer,owner].map(admin=>admin(pricePath,{body:adjust,status:[200,409]})));
    assert.deepEqual(changes.map(r=>r.status).sort(),[200,409]);
    assert.equal((await (await user(versionPath)).json()).price_version,2);
    await viewer(pricePath,{body:adjust,status:409});
    const afterPrice=await priced();
    assert.equal(afterPrice.deadline,beforePrice.deadline);
    assert.equal(afterPrice.network,beforePrice.network);
    assert.equal(afterPrice.payer,original.payer);
    assert.notEqual(afterPrice.payable_amount,beforePrice.payable_amount);
    assert.equal(afterPrice.original_amount,92050000);
    assert.equal(afterPrice.original_amount-afterPrice.coupon_discount,afterPrice.payable_amount);
    assert.match(await (await oauth("/orders/"+editPrice.id)).text(),/原付款信息已作废/);
    assert.match(await (await viewer("/admin/orders?id="+original.id)).text(),/fixture edit/);
    assert.equal((await db.prepare("SELECT count(*) n FROM order_price_changes WHERE order_id=?").bind(original.id).first()).n,2);
    blockTime=afterPrice.starts_at;
    solid=101;
    logs=[{...transferTemplate,logIndex:"0x40",data:word(BigInt(beforePrice.payable_amount)*10n**12n)}];
    await scan(db,chain);
    assert.equal((await priced()).state,"pay");
    assert.equal((await db.prepare("SELECT status FROM chain_events WHERE network=? AND event_index=64").bind(chain.network).first()).status,"unassigned");
    logs=[{...transferTemplate,logIndex:"0x41",data:word(BigInt(afterPrice.payable_amount)*10n**12n)}];
    solid=100;
    await scan(db,chain);
    assert.equal((await priced()).state,"pending");
    await viewer(pricePath,{body:{...adjust,version:"2",fee:"3"},status:409});
    solid=101;
    await scan(db,chain);
    assert.equal((await priced()).state,"paid");
    await viewer(pricePath,{body:{...adjust,version:"2",fee:"3"},status:409});
    await user("/api/listings",{body:{...common,...cases[1],payer:"seller",submission:randomToken(16)},status:201});
    const more=await db.prepare("SELECT max(id) id FROM listings").first();
    await oauth("/api/matches/start",{body:{...more,contactType:"Telegram",contact:"contact"}});
    const merchant=await db.prepare("SELECT max(id) id FROM orders").first();
    const sellerPrice={...editPrice,id:String(merchant.id),principal:"20",fee:"21"};
    await viewer(pricePath,{body:sellerPrice,status:400});
    await viewer(pricePath,{body:{...sellerPrice,fee:"1.25"}});
    const withFee=await db.prepare("SELECT original_amount,net FROM fulfillment WHERE id=?").bind(merchant.id).first();
    assert.deepEqual(withFee,{original_amount:20000000,net:18750000});
    await setRights(["users.read"]);
  }
  {
    const endpoint="/api/admin/parameters";
    const defaults={market_rate:"10",escrow_rate:"3",market_min:"0.01",escrow_min:"0.01",escrow_fee:"30",withdraw_fee:"2.5",market_discount:"0",escrow_discount:"0",withdrawals:"1",revision:"0"};
    await viewer("/admin/parameters",{status:403});
    await viewer(endpoint,{body:defaults,status:403});
    assert.match(await (await owner("/admin/parameters")).text(),/挂单交易结算商家金额是否扣除平台优惠/);
    for(const invalid of [{market_rate:"100.01"},{escrow_rate:"0.001"},{market_min:"0"},{withdraw_fee:"-1"},{escrow_fee:"2.0000001"},{withdrawals:"true"}])
      await owner(endpoint,{body:{...defaults,...invalid},status:400});
    const policy={...defaults,market_rate:"8.25",escrow_rate:"4.75",market_min:"75",escrow_min:"35",escrow_fee:"41.25",withdraw_fee:"1.2",withdrawals:"0",escrow_discount:"1"};
    const grant=permissions=>owner("/api/admin/role",{body:{id:roleId,name:"Read only",permissions}});
    await grant(["parameters.manage"]);
    await viewer("/admin/parameters");
    await viewer("/admin/withdrawals",{status:403});
    await viewer(endpoint,{body:policy});
    await grant(["users.read"]);
    await viewer(endpoint,{body:policy,status:403});
    for(const item of [cases[1],cases[3]]) await user("/api/listings",{body:{...common,...item,submission:randomToken(16)},status:400});
    await user("/api/listings",{body:{...common,...cases[1],price:"75",submission:randomToken(16)},status:201});
    const listed=await db.prepare("SELECT max(id) id FROM listings").first();
    await oauth("/api/matches/start",{body:{...listed,revision:"1",contactType:"Wechat",contact:"demo"}});
    const rated=await db.prepare("SELECT * FROM orders ORDER BY id DESC LIMIT 1").first();
    assert.equal(rated.fee,6187500);
    assert.equal(rated.rate_percent,8.25);
    assert.equal(rated.discount_payer,"platform");
    await owner(endpoint,{body:defaults,status:409});
    await user(apply,{body:request7(),status:409});
    const inv={...invitation,payer:"seller",revision:"1",submission:randomToken(16)};
    await user("/api/orders/invite",{body:{...inv,payer:"buyer",amount:"34.99"},status:400});
    const same=await user("/api/orders/invite",{body:{...inv,seller:email.toUpperCase()},status:400});
    assert.equal((await same.json()).error,"invite_same");
    const low=await user("/api/orders/invite",{body:{...inv,amount:"41.24"},status:400});
    assert.equal((await low.json()).error,"invite_minimum");
    await user("/api/orders/invite",{body:{...inv,amount:"41.25"}});
    const inviteId=await db.prepare("SELECT max(id) n FROM invitations").first("n");
    await owner(endpoint,{body:{...defaults,revision:"1",withdraw_fee:"1.2",market_discount:"1"}});
    await oauth("/api/orders/accept",{body:{id:String(inviteId)}});
    const accepted=await db.prepare("SELECT * FROM orders WHERE invitation_id=?").bind(inviteId).first();
    assert.equal(accepted.rate_percent,4.75);
    assert.equal(accepted.fee,41250000);
    assert.equal(accepted.discount_payer,"seller");
    await user("/api/orders/reserve",{body:{id:String(accepted.id),network:chain.network}});
    const zero=await db.prepare("SELECT * FROM fulfillment WHERE id=?").bind(accepted.id).first();
    assert.equal(zero.net,0);
    assert.equal(await db.prepare("SELECT fee FROM orders WHERE id=?").bind(rated.id).first("fee"),6187500);
    const discounted=await publishSale("2");
    assert.equal(discounted.discount_payer,"seller");
    await user(apply,{body:request7("2"),status:409});
    await user(apply,{body:{...request7("1.2"),fee:"1200000"},status:400});
    await user(apply,{body:{...request7("2"),fee:"1200000"}});
    await owner(endpoint,{body:{...defaults,revision:"2"}});
    assert.equal((await last()).fee,1200000);
    await process7("reject",{note:"fixture"});
    await db.prepare("UPDATE orders SET state='paid',paid_at=unixepoch() WHERE id=?").bind(discounted.id).run();
    await user(delivered,{body:delivery(discounted.id)});
    await oauth(confirm,{body:{id:String(discounted.id)}});
    const final=await settlement(discounted.id);
    assert.equal(final.credit,discounted.principal-discounted.fee-discounted.coupon_discount);
    assert.equal(final.credit+final.revenue,discounted.payable_amount);
    assert.deepEqual(await settlement(sale.id),saleCredit);
    assert.equal(await db.prepare("SELECT count(*) n FROM admin_audit WHERE action='parameters.update'").first("n"),3);
    // Run both order paths under every independent discount policy.
    let revision=3;
    let reconciled=0;
    const policies=[[0,0],[0,1],[1,0],[1,1]];
    for(const [market,escrow] of policies) for(const bps of [0,1,825,10000]) {
      const rate=String(bps/100);
      const settings={...defaults,revision:String(revision),market_rate:rate,escrow_rate:rate,
        market_discount:String(market),escrow_discount:String(escrow),escrow_fee:"0"};
      await owner(endpoint,{body:settings});
      await user("/api/orders/invite",{body:{...inv,revision:String(revision),amount:"23.50",submission:randomToken(16)},status:409});
      const version=String(++revision);
      const listing=await publishSale(version);
      const offer={...inv,revision:version,amount:"23.50",submission:randomToken(16)};
      await user("/api/orders/invite",{body:offer});
      await user("/api/orders/invite",{body:offer});
      const id=await db.prepare("SELECT id FROM invitations WHERE submission=?").bind(offer.submission).first("id");
      await oauth("/api/orders/accept",{body:{id:String(id)}});
      const orderId=await db.prepare("SELECT id FROM orders WHERE invitation_id=?").bind(id).first("id");
      await user("/api/orders/reserve",{body:{id:String(orderId),network:chain.network}});
      const standalone=await db.prepare("SELECT * FROM orders WHERE id=?").bind(orderId).first();
      for(const [order,deduct,merchant,buyer] of [[listing,market,user,oauth],[standalone,escrow,oauth,user]]) {
        assert.equal(order.principal,23500000);
        assert.equal(order.fee,2350*bps);
        assert.equal(order.discount_payer,deduct?"seller":"platform");
        assert.equal(order.payable_amount,23500000-order.coupon_discount);
        // Scanner is tested separately. Only seed payment in the isolated D1 fixture.
        await db.prepare("UPDATE orders SET state='paid',paid_at=unixepoch() WHERE id=?").bind(order.id).run();
        await merchant(delivered,{body:delivery(order.id)});
        const releases=await Promise.all([1,2].map(()=>buyer(confirm,{body:{id:String(order.id)},status:[200,409]})));
        assert.deepEqual(releases.map(r=>r.status).sort(),[200,409]);
        const entry=await settlement(order.id);
        assert.equal(entry.beneficiary,order.seller);
        assert.equal(entry.credit,Math.max(0,23500000-2350*bps-deduct*order.coupon_discount));
        assert.equal(entry.credit+entry.revenue-order.payable_amount,0);
        reconciled++;
      }
    }
    assert.equal(reconciled,32);
    // A final unmatched transfer predates this invitation. The only cent slot is occupied.
    await db.prepare(`INSERT INTO chain_events(network,tx,event_index,block_height,block_time,token,address,amount,status,decimals,final_micros)
      VALUES(?,?,301,101,unixepoch()-3600,?,?,'10000000000000000','unassigned',18,10000)`)
      .bind(chain.network,tx,chain.token,chain.address).run();
    for(const precision of ["final","pending","unknown"]) {
      if(precision!=="final") await db.prepare("UPDATE chain_events SET final_micros=NULL,decimals=? WHERE tx=? AND event_index=301")
        .bind(precision==="pending"?18:null,tx).run();
      if(precision==="unknown"){
        const ref=await db.prepare("SELECT rowid ref FROM chain_events WHERE tx=? AND event_index=301").bind(tx).first("ref");
        const page=await (await owner("/admin/payments?id="+ref)).text();
        assert.match(page,/代币精度未知/);
        assert.doesNotMatch(page,/申请补单/);
      }
      const tiny={...inv,revision:String(revision),amount:"0.01",submission:randomToken(16)};
      await user("/api/orders/invite",{body:tiny});
      const tinyId=await db.prepare("SELECT id FROM invitations WHERE submission=?").bind(tiny.submission).first("id");
      await oauth("/api/orders/accept",{body:{id:String(tinyId)}});
      const target=await db.prepare("SELECT id FROM orders WHERE invitation_id=?").bind(tinyId).first("id");
      await user("/api/orders/reserve",{body:{id:String(target),network:chain.network}});
      const payable=await db.prepare("SELECT payable_amount FROM orders WHERE id=?").bind(target).first("payable_amount");
      assert.ok(payable>0 && payable<10000,"historical transfer must not become a new payment slot");
      await owner(correction,{body:{...body12,index:"301",target},status:409});
    }
    const edits=await Promise.all(["0.000001","0"].map(withdraw_fee=>owner(endpoint,{
      body:{...defaults,revision:String(revision),withdraw_fee},status:[200,409]})));
    assert.deepEqual(edits.map(r=>r.status).sort(),[200,409]);
    assert.equal(await db.prepare("SELECT count(*) n FROM admin_audit WHERE action='parameters.update'").first("n"),3+16+1);
    assert.deepEqual((await db.prepare("PRAGMA foreign_key_check").all()).results,[]);
  }
  await user("/api/listings",{body:{...common,...cases[1],title:"Paging sample",price:"75",submission:randomToken(16)},status:201});
  const sample=await db.prepare("SELECT max(id) id FROM listings").first("id");
  // Isolated participant lists with more than one page of closed records.
  for (let i=0;i<11;i++) {
    await db.prepare(`INSERT INTO invitations(creator,recipient,buyer,seller,submission,terms,principal,payer,created_at)
      SELECT creator,recipient,buyer,seller,?,terms,principal,payer,unixepoch()-7200 FROM invitations WHERE id=1`).bind(randomToken(16)).run();
    await db.prepare(`INSERT INTO listing_matches(listing_id,matcher_id,created_at,quote_deadline)
      SELECT ?,recipient,unixepoch()-7200,unixepoch()-4500 FROM invitations WHERE id=1`).bind(sample).run();
    await db.prepare("UPDATE listing_matches SET expired_at=unixepoch()-4500 WHERE listing_id=? AND expired_at IS NULL").bind(sample).run();
  }
  for (const [tab,key] of [["invites","invites"],["matches","before"]]) {
    const base="/my/orders?tab="+tab+"&status=closed";
    const first=await (await user(base)).text();
    const next=first.match(/href="([^"]+)"[^>]*><span data-zh="下一页"/)[1].replaceAll("&amp;","&");
    const params=new URL(next,origin).searchParams;
    assert.equal(params.get(key),"10");
    assert.equal(params.get("tab"),tab);
    assert.equal(params.get("status"),"closed");
    assert.equal(first.match(/<article class="trade/g).length,10);
    const second=await (await user(next)).text();
    assert.match(second,/class="trade-pager"><a href="[^"]+"><span data-zh="上一页"/);
    assert.match(second,/<span>2 \/ /);
    assert.match(await (await user(base+"&"+key+"=99990")).text(),/<span>1 \/ /);
    assert.match(await (await user(base+"&q=nonexistent")).text(),/共 0 条/);
  }
  const update = { id: 145, username: "locked", accountLabel: "test", frozen: true };
  await viewer("/api/admin/user", { body: update, status: 403 });
  await viewer("/api/admin/access?kind=roles", { status: 403 });
  await owner("/api/admin/user", { body: update });
  await user("/api/user/publish-eligibility", { status: 401 });
  await user(apply,{body:request7(),status:401});
  const audit = await (await owner("/api/admin/audit")).json();
  assert.equal(audit.records[0].action, "user.freeze");
  assert.equal(audit.records[0].admin_username, "owner");
  assert.ok(deliveriesByKey.size>0);
  for(const [key,count] of deliveriesByKey) {
    assert.match(key,/^jswb3-staging-(order|match)-[0-9]+$/);
    assert.equal(count,1,key);
  }
  t.diagnostic("Mock mail requests with distinct keys: "+deliveriesByKey.size);
  // Exercise irreversible stage changes only after the sandbox workflow finishes.
  {
    const path="/api/admin/launch/change";
    const snapshot=async()=> (await owner("/api/admin/launch")).json();
    const before=await snapshot();
    const body={action:"configure",stage:"S0",members:[],trc:false,reason:"isolated rollout",
      expectedAdmin:ownerUID,revision:before.revision,approved:true};
    await owner(path,{body:{...body,stage:"S1"},status:400});
    await reviewed(body);
    await reviewed({...body,stage:"S1",revision:++body.revision});
    assert.doesNotMatch(await (await anonymous("/")).text(),/href="\/escrow" class="art-card"/);
    const ids=Array.from({length:20},(_,i)=>70001+i);
    await db.batch(ids.map(id=>db.prepare("INSERT INTO users(id,registration_method,created_at) VALUES(?,'email',unixepoch())").bind(id)));
    const pilot={...body,stage:"S2",revision:++body.revision,members:ids.map(id=>"U"+id)};
    await owner(path,{body:{...pilot,members:[...pilot.members.slice(1),"U99999"]},status:409});
    await reviewed(pilot);
    assert.deepEqual((await snapshot()).members,pilot.members);
    const change={...pilot,trc:true,revision:pilot.revision+1};
    await owner(path,{body:change,status:400});
    await reviewed({...change,networkApproved:true});
    assert.equal((await snapshot()).trc,true);
    await owner(path,{body:{...body,stage:"sandbox",revision:change.revision+1},status:400});
  }
  await owner("/api/admin/account", { body: { id: 2, roleId, enabled: false } });
  await viewer("/api/admin/users", { status: 401 });
  const health = await (await owner("/api/health")).json();
  assert.deepEqual(health, { status: "ok", environment: "staging", schemaVersion: "1", accountsSchemaVersion: "2", listingsSchemaVersion: "3", matchingSchemaVersion: "4", ordersSchemaVersion: "5", fulfillmentSchemaVersion:"6", withdrawalsSchemaVersion:"7", windowSchemaVersion:"8",adminSchemaVersion:"11",editsSchemaVersion:"12",ownerPermissionsVersion:"13",deliveryCyclesVersion:"14",depositVersion:"20",paymentLookupVersion:"19",recoveryVersion:"18",payoutVersion:"17",quoteVersion:"16",parametersVersion:"15" });
});

test("scan diagnostics exclude private RPC URLs and response messages", async t => {
  const { scanAll } = await import("../apps/orders/chain.js");
  const logs = [];
  t.mock.method(console, "error", (...args) => logs.push(args.join(" ")));
  const env = {
    BEP20_RPC: "https://example.test/private-token ",
    BEP20_TOKEN: "0x" + "a".repeat(40),
    BEP20_ADDRESS: "0x" + "b".repeat(40),
    BEP20_START_BLOCK: "100",
  };
  const provider = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { code: -32005, message: "private-token" } }));
  await scanAll(env);
  provider.mock.mockImplementation(async () => new Response("private-token", { status: 429 }));
  await scanAll(env);
  provider.mock.mockImplementation(async (_, options) => {
    assert.equal(options.redirect, "manual");
    return Response.redirect("https://example.test/private-token", 307);
  });
  await scanAll(env);
  assert.deepEqual(logs, [
    "Staging scan paused BEP20 eth_chainId RPC -32005",
    "Staging scan paused BEP20 eth_chainId HTTP 429",
    "Staging scan paused BEP20 eth_chainId HTTP 307",
  ]);
});

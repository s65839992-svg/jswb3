import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { randomToken, totp } from "../apps/worker/auth/crypto.js";

const origin = "https://staging.example";
const password = "a test password only";

test("Worker accounts, D1, OAuth and admin permissions", async t => {
  let sent;
  const notices = new Map();
  let google = { sub: "google-test-subject", email: "google@example.test", email_verified: true };
  const fixture = {
    AUTH_CODE_KEY: randomToken(),
    AUTH_EMAIL_FROM: "staging@example.test",
    RESEND_API_KEY: "test-resend-key",
    GOOGLE_CLIENT_ID: "client-for-tests",
    GOOGLE_CLIENT_SECRET: "test-google-secret",
    GOOGLE_REDIRECT_URI: origin + "/auth/google/callback",
    ADMIN_TOTP_KEY: randomToken(),
    ADMIN_BOOTSTRAP_TOKEN: randomToken(),
  };
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    scriptPath: ".cloudflare/output/v1/workers/default/bundle/index.js",
    compatibilityDate: "2026-12-10",
    compatibilityFlags: ["nodejs_compat"],
    d1Databases: ["DB"],
    bindings: fixture,
    outboundService: async request => {
      const url = new URL(request.url);
      if (url.hostname === "api.resend.com") {
        const mail = await request.json();
        if (mail.subject.includes("验证码") || mail.subject.includes("verification code")) sent = mail;
        else notices.set(request.headers.get("Idempotency-Key"), mail);
        return Response.json({ id: "test-email" });
      }
      if (url.hostname === "oauth2.googleapis.com") {
        const fields = await request.formData();
        assert.ok(fields.get("code_verifier"));
        assert.equal(fields.get("redirect_uri"), fixture.GOOGLE_REDIRECT_URI);
        return Response.json({ access_token: "local-access-token" });
      }
      if (url.hostname === "openidconnect.googleapis.com") {
        assert.equal(request.headers.get("Authorization"), "Bearer local-access-token");
        return Response.json(google);
      }
      throw new Error("Unexpected outbound request");
    },
  }));
  t.after(() => runtime.dispose());
  const db = await runtime.getD1Database("DB");
  for (const filename of ["0001_staging_health.sql", "0002_accounts.sql", "0002_accounts.sql", "0003_listings.sql", "0004_listing_matches.sql"]) {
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
        method: body ? "POST" : "GET", headers, body: body ? JSON.stringify(body) : undefined, redirect: "manual",
      });
      for (const value of response.headers.getSetCookie()) {
        const pair = value.split(";")[0];
        cookies.set(pair.split("=")[0], pair);
      }
      assert.equal(response.status, status, path + ": " + (response.status === status ? "" : await response.text()));
      return response;
    };
  }

  const user = browser();
  const anonymous = browser();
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
  assert.match(profileHtml, /&lt;account&gt;/);
  await user("/api/user/password", { body: { password } });
  await user("/api/user/password", { body: { password: "some other password", current: "wrong long password" }, status: 401 });
  await user("/api/user/password", { body: { password: "some other password", current: password } });
  await user("/api/user/logout", { body: {} });
  await user("/api/user/login", { body: { email, method: "password", password }, status: 401 });
  await user("/api/user/login", { body: { email, method: "password", password: "some other password" } });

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
  const roleId = roles.records.find(role => role.name === "Support").id;
  const viewerData = { username: "viewer", password };
  const pending = await (await owner("/api/admin/enroll/start", { body: { ...viewerData, roleId } })).json();
  await owner("/api/admin/enroll/finish", { body: { code: await totp(pending.secret, currentStep) } });
  await viewer("/api/admin/login", { body: { ...viewerData, code: await totp(pending.secret, currentStep + 1) } });
  const query = await (await viewer("/api/admin/users?q=U00145")).json();
  assert.deepEqual(query.users.map(record => record.uid), ["U00145"]);
  const common = {
    title: "Staging <listing>", platform: "apple", warranty: "no", warrantyDays: "8",
    payer: "buyer", channel: "telegram", contact: "@listing_test",
  };
  const app = { regions: ["US","CN"], category: "tools", package: "white", features: ["h5"], tracking: "ad", days: "2" };
  const cases = [
    { kind: "sell-app", ...app, price: "100" },
    { kind: "service", mode: "white", regions: ["US"], custom: [], tracking: "none", days: "2", price: "23.50" },
    { kind: "sell-account", account: "new", hours: "4", price: "80" },
    { kind: "buy-app", ...app, min: "10", max: "12" },
    { kind: "buy-account", account: "old", registration: "business", hours: "6", min: "5.25", max: "9.50" },
  ];
  const first = { ...common, ...cases[0], submission: randomToken(16) };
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
  assert.match(await (await user("/")).text(), /Staging &lt;listing&gt;/);
  assert.match(await (await user("/demand?q=" + encodeURIComponent("buy-account" + " 1234567890".repeat(6)))).text(), /buy-account/);
  assert.doesNotMatch(await (await user("/demand")).text(), /Staging &lt;listing&gt;/);
  const detail = await (await user("/listings/1")).text();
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

  const demand = { ...common, ...cases[3], title: "Matching acceptance", submission: randomToken(16) };
  const otherDemand = { ...demand, title: "Expiring demand", submission: randomToken(16) };
  await user("/api/listings", { body: demand, status: 201 });
  await user("/api/listings", { body: otherDemand, status: 201 });
  const { id: demandId } = await db.prepare("SELECT id FROM listings WHERE title = ?").bind(demand.title).first();
  const { id: expiringId } = await db.prepare("SELECT id FROM listings WHERE title = ?").bind(otherDemand.title).first();
  await anonymous("/my/orders", { status: 303 });
  await anonymous("/api/matches/start", { body: { id: demandId }, status: 401 });
  await user("/api/matches/start", { body: { id: demandId }, status: 409 });
  assert.match(await (await oauth("/listings/" + demandId)).text(), /确认匹配/);
  await oauth("/api/matches/start", { body: { id: demandId } });
  await oauth("/api/matches/start", { body: { id: demandId }, status: 409 });
  await anonymous("/listings/" + demandId, { status: 404 });
  await user("/api/listings/cancel", { body: { id: String(demandId) }, status: 409 });
  await oauth("/api/matches/quote", { body: { id: 1, price: 21 }, status: 409 });
  await user("/api/matches/quote", { body: { id: 1, price: 21 } });
  await user("/api/matches/quote", { body: { id: 1, price: 22 } });
  await oauth("/api/matches/confirm", { body: { id: 1, revision: 1 }, status: 409 });
  await user("/api/matches/confirm", { body: { id: 1, revision: 2 }, status: 409 });
  await oauth("/api/matches/confirm", { body: { id: 1, revision: 2 } });
  assert.match(await (await oauth("/my/orders")).text(), /22 USDT/);
  await oauth("/api/matches/cancel", { body: { id: 1 }, status: 409 });
  for (const field of ["payment_evidence_at", "paid_at"]) {
    await db.prepare("UPDATE listing_matches SET " + field + " = 1 WHERE id = 1").run();
    await user("/api/matches/cancel", { body: { id: 1 }, status: 409 });
    await db.prepare("UPDATE listing_matches SET " + field + " = NULL WHERE id = 1").run();
  }
  await user("/api/matches/cancel", { body: { id: 1 } });
  assert.match(await (await user("/my/orders")).text(), /已取消/);
  await anonymous("/listings/" + demandId, { status: 404 });
  await oauth("/api/matches/start", { body: { id: expiringId } });
  await db.prepare("UPDATE listing_matches SET quote_deadline = 1 WHERE id = 2").run();
  await user("/api/matches/quote", { body: { id: 2, price: 21 }, status: 409 });
  assert.match(await (await anonymous("/demand")).text(), /Expiring demand/);
  await oauth("/api/matches/start", { body: { id: expiringId } });
  await t.waitFor(() => {
    assert.ok([...notices.values()].some(mail => mail.subject.includes("商家已确认报价") && mail.to[0] === email));
    assert.ok([...notices.values()].some(mail => mail.subject.includes("买家已取消求购") && mail.to[0] === "google@example.test"));
  });

  const update = { id: 145, username: "locked", accountLabel: "test", frozen: true };
  await viewer("/api/admin/user", { body: update, status: 403 });
  await viewer("/api/admin/access?kind=roles", { status: 403 });
  await owner("/api/admin/user", { body: update });
  await user("/api/user/publish-eligibility", { status: 401 });
  const audit = await (await owner("/api/admin/audit")).json();
  assert.equal(audit.records[0].action, "user.freeze");
  assert.equal(audit.records[0].admin_username, "owner");
  await owner("/api/admin/account", { body: { id: 2, roleId, enabled: false } });
  await viewer("/api/admin/users", { status: 401 });
  const health = await (await owner("/api/health")).json();
  assert.deepEqual(health, { status: "ok", environment: "staging", schemaVersion: "1", accountsSchemaVersion: "2", listingsSchemaVersion: "3", matchingSchemaVersion: "4" });
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { randomToken, totp } from "../apps/worker/auth/crypto.js";

const origin = "https://staging.example";
const password = "a test password only";

test("Worker accounts, D1, OAuth and admin permissions", async t => {
  let sent;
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
        sent = await request.json();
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
  for (const filename of ["0001_staging_health.sql", "0002_accounts.sql", "0002_accounts.sql"]) {
    const sql = await readFile("migrations/" + filename, "utf8");
    await db.batch(sql.split(";").map(statement => statement.trim()).filter(Boolean).map(statement => db.prepare(statement)));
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
  const publish = await oauth("/publish", { status: 303 });
  assert.equal(publish.headers.get("Location"), "/my?next=%2Fpublish");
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
  assert.deepEqual(health, { status: "ok", environment: "staging", schemaVersion: "1", accountsSchemaVersion: "2" });
});

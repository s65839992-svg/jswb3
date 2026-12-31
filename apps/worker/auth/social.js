import {finishSignIn} from "./registration.js";
import { appleSettings, appleSecret, appleMailbox, appleLinks } from "./apple.js";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { digest, randomToken } from "./crypto.js";
import { cookie, cookieValue, destination, limit, now, redirect, requireCondition } from "./http.js";

const providers = {
  apple: { name: "Apple ID", scope: "email", authorize: "https://appleid.apple.com/auth/authorize",
    token: "https://appleid.apple.com/auth/token", issuer: "https://appleid.apple.com",
    keys: createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys")) },
  telegram: { name: "Telegram", authorize: "https://oauth.telegram.org/auth",
    token: "https://oauth.telegram.org/token", scope: "openid", pkce: true, basic: true,
    issuer: "https://oauth.telegram.org", keys: createRemoteJWKSet(new URL("https://oauth.telegram.org/.well-known/jwks.json")) },
  github: { name: "GitHub", authorize: "https://github.com/login/oauth/authorize",
    token: "https://github.com/login/oauth/access_token", profile: "https://api.github.com/user", pkce: true },
  x: { name: "X", authorize: "https://x.com/i/oauth2/authorize", token: "https://api.x.com/2/oauth2/token",
    profile: "https://api.x.com/2/users/me", scope: "tweet.read users.read", pkce: true, basic: true },
};

function config({ env, url }, provider) {
  const prefix = provider.toUpperCase();
  if (["apple", "github", "telegram"].includes(provider)) {
    // Only the existing staging deployment predates the explicit switches.
    const staging = url.origin === "https://jswb3-staging.bitmorgan.workers.dev";
    if (!staging && url.origin !== "https://jswb3.dev") return;
    const flag = env[prefix + "_OAUTH_ENABLED"];
    if (flag !== "true" && !(staging && flag === undefined)) return;
    if (provider === "apple") {
      const productionClient = env.APPLE_CLIENT_ID === "dev.jswb3.production.web";
      if (staging === productionClient) return;
    }
  }
  const id = env[prefix + "_CLIENT_ID"], secret = provider==="apple" ? appleSettings(env) : env[prefix + "_CLIENT_SECRET"];
  const callback = "/auth/" + provider + "/callback";
  const uri = url.origin + callback;
  if (id && secret && url.protocol === "https:" && env[prefix + "_REDIRECT_URI"] === uri)
    return { id, secret, callback, uri, ...providers[provider] };
}

export function socialOptions(context) {
  return Object.entries(providers).map(([key, { name }]) => ({ key, name, enabled: !!config(context, key) }));
}

async function readJSON(url, options = {}) {
  const response = await fetch(url, { ...options, redirect: "manual", signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("provider unavailable");
  const result = await response.json();
  if (result.error || result.errcode || result.errors) throw new Error("provider denied");
  return result;
}

async function subjectFor(provider, cfg, code, verifier) {
  const { id, secret, token, uri } = cfg;
  const body = new URLSearchParams({ client_id: id, redirect_uri: uri, grant_type: "authorization_code", code });
  const headers = { Accept: "application/json", "User-Agent": "JSwb3" };
  if (cfg.basic) headers.Authorization = "Basic " + btoa(id + ":" + secret);
  else body.set("client_secret", provider==="apple" ? await appleSecret(secret,id) : secret);
  if (cfg.pkce) body.set("code_verifier", verifier);
  const data = await readJSON(token, { headers, method: "POST", body });
  if (cfg.issuer) {
    const { payload } = await jwtVerify(data.id_token, cfg.keys, {
      issuer: cfg.issuer, audience: id, requiredClaims: ["iat", "exp", "sub"], maxTokenAge: "10m",
      algorithms: provider === "apple" ? ["RS256"] : ["RS256", "ES256", "EdDSA"],
    });
    if (provider === "apple" && payload.nonce !== await digest(verifier)) return null;
    return provider==="apple" ? {subject:payload.sub,...appleMailbox(payload)} : payload.sub;
  }
  if (!data.access_token) return null;
  headers.Authorization = "Bearer " + data.access_token;
  const profile = await readJSON(cfg.profile, { headers });
  if (provider === "x") return profile.data?.id;
  return Number.isSafeInteger(profile.id) && profile.id > 0 ? String(profile.id) : null;
}

export async function socialLogin(context, provider, action) {
  const { db, url, request } = context;
  const cfg = config(context, provider);
  requireCondition(cfg, 503, "social_unavailable");
  const { id, uri, callback } = cfg;
  const key = "jswb3_" + provider;
  // Apple sends a cross-site POST. Only this short-lived callback cookie is cross-site.
  const flowCookie=(value,seconds)=>{
    const raw=cookie(url,key,value,seconds,callback);
    return provider==="apple"?raw.replace("SameSite=Lax","SameSite=None"):raw;
  };
  // Bind each one-use state to the browser, app and callback, even for non-PKCE providers.
  const stateKey = (state, browser) => digest(JSON.stringify([uri, id, state, browser]));
  if (action === "start") {
    await limit(context, "social-start", request.headers.get("CF-Connecting-IP") ?? "local", 30, 600);
    const state = randomToken(24).replaceAll("-", "A").replaceAll("_", "B"), browser = randomToken(), verifier = randomToken();
    const params = new URLSearchParams({ redirect_uri: uri, response_type: "code", state });
    params.set("client_id", id);
    if (cfg.scope) params.set("scope", cfg.scope);
    if (provider === "apple") {
      // Fail before sending the user away if the deployed signing key cannot sign.
      // Never expose or persist the probe. The exchange signs a fresh client secret.
      try { await appleSecret(cfg.secret,id); }
      catch { requireCondition(false,503,"social_unavailable"); }
      params.set("response_mode", "form_post");
      params.set("nonce", await digest(verifier));
    }
    if (cfg.pkce) {
      params.set("code_challenge_method", "S256");
      params.set("code_challenge", await digest(verifier));
    }
    await db.batch([
      db.prepare("DELETE FROM oauth_states WHERE expires_at <= ?").bind(now()),
      db.prepare("INSERT INTO oauth_states VALUES (?, ?, ?, ?)").bind(await stateKey(state, browser),
        verifier, destination(url.searchParams.get("next")), now() + 600),
    ]);
    return redirect(cfg.authorize + "?" + params,
      { "Set-Cookie": flowCookie(browser,600) });
  }
  let params=url.searchParams;
  if(provider==="apple"){
    requireCondition(request.method==="POST" && /^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get("Content-Type")||""),400,"oauth_state");
    requireCondition(Number(request.headers.get("Content-Length")||0)<=16384,400,"oauth_state");
    const text=await request.text();
    requireCondition(text.length<=16384,400,"oauth_state");
    params=new URLSearchParams(text);
    requireCondition(params.getAll("state").length===1 && params.getAll("code").length===1,400,"oauth_state");
  }
  const state = params.get("state"), browser = cookieValue(request, key);
  requireCondition(state && browser, 400, "oauth_state");
  const flow = await db.prepare("DELETE FROM oauth_states WHERE state = ? AND expires_at > ? RETURNING verifier, destination")
    .bind(await stateKey(state, browser), now()).first();
  const code = params.get("code");
  requireCondition(flow && code && !params.has("error"), 400, "oauth_state");
  let subject,verified=null,reason;
  try {
    const result=await subjectFor(provider,cfg,code,flow.verifier);
    if(provider==="apple" && result) ({subject,email:verified,reason}=result);
    else subject=result;
  } catch {
    requireCondition(false, 502, "oauth_failed");
  }
  requireCondition(typeof subject === "string" && subject.trim() && subject.length <= 255, 502, "oauth_failed");

  // Only verified Apple claims can link a mailbox in this flow.
  const writes=await db.batch([
    ...appleLinks(db,subject,verified),
    db.prepare(`INSERT INTO users(registration_method, created_at)
      SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM oauth_identities WHERE provider = ? AND subject = ?)
        AND NOT EXISTS (SELECT 1 FROM users WHERE email=?)`)
      .bind(provider, now(), provider, subject,verified),
    db.prepare("INSERT INTO oauth_identities SELECT ?, ?, last_insert_rowid() WHERE changes() = 1").bind(provider, subject),
  ]);
  const user = await db.prepare(`SELECT users.id, users.frozen FROM oauth_identities
    JOIN users ON users.id = oauth_identities.user_id WHERE provider = ? AND subject = ?`).bind(provider, subject).first();
  if(provider==="apple" && url.origin==="https://jswb3-staging.bitmorgan.workers.dev") {
    // Fixed categories only. Never log claims, identifiers, request URLs or payloads.
    let outcome=reason;
    if(verified){
      if(writes[0].meta.changes) outcome="moved";
      else if(writes[1].meta.changes) outcome="linked";
      else if(!user || user.frozen) outcome="blocked";
      else {
        const match=await db.prepare("SELECT id=?1 AS same FROM users WHERE email=?2")
          .bind(user.id,verified).first();
        outcome=!match?"no_match":match.same?"same":"protected";
      }
    }
    console.info("apple-link-status "+outcome);
  }
  requireCondition(user && !user.frozen, 403, "credentials");
  const {headers,target}=await finishSignIn(context,user.id,flow.destination);
  headers.set("Location",target);
  headers.append("Set-Cookie", flowCookie("",0));
  return new Response(null, { status: 303, headers });
}

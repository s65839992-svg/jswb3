import {actions,capabilities} from "./launch.js";
import {notice,launchPage} from "../admin/launch-page.js";
import {decideLaunch,waiting,launchAccess,readLaunch,changeLaunch} from "../admin/launch.js";
import { paymentBindings } from "../finance/bindings.js";
import { monitor } from "../orders/monitor.js";
import { recover } from "../finance/recovery.js";
import { manageWallet, reviewSender } from "../finance/wallets.js";
import { socialLogin, socialOptions } from "./auth/social.js";
import { security, reprice } from "../admin/edits.js";
import { parameters, parameterPage, saveParameters } from "../admin/parameters.js";
import { armCorrection, correct, settings, save, review, configured } from "../admin/operations.js";
import { homePage } from "../web/home.js";
import { depositAction,reconcileRefunds } from "../finance/deposits.js";
import { depositPage } from "../finance/deposit-page.js";
import {apply,handle,reconcile} from "../finance/service.js";
import {financePage} from "../finance/views.js";
import {deliver,confirmDelivery,dispute,decide,settleDue,upload,picture} from "../orders/fulfillment.js";
import {adminOrders,casesPage} from "../orders/views.js";
import { invite, accept, reserve, resume, paymentVersion } from "../orders/service.js";
import { accountCounts } from "../orders/account.js";
import { escrowPage, personalCases, invitationPage, invitations, orderPage, ledger } from "../orders/views.js";
import { expireUnreserved, scanAll } from "../orders/chain.js";
import { changeMatch } from "../matching/service.js";
import { orderFilters } from "../orders/filters.js";
import { matchControl, ordersPage, matchPage } from "../matching/views.js";
import { expireQuotes, participantMatches } from "../matching/store.js";
import { sendMatchNotifications } from "../matching/notifications.js";
import { workspace, dashboard, modules } from "../admin/home.js";
import { adminLoginPage, adminPage } from "../ui/admin.js";
import { layout, words } from "../ui/layout.js";
import {confirmRegistration,registrationKey} from "./auth/registration.js";
import {confirmationPage,legalPage} from "../ui/legal.js";
import { loginPage, profilePage } from "../ui/web.js";
import client from "../ui/account-client.js?raw";
import {
  adminLogin, adminLogout, currentAdmin, enrollFinish, enrollStart, listAccess, listAudit,
  listUsers, requireAdmin, saveRole, updateAdmin, updateUser,
} from "./auth/admin.js";
import { HttpError, clearSession, cookie, cookieValue, destination, json, now, readBody, redirect } from "./auth/http.js";
import {
  beginGoogle, linkSource, linkExisting, bindEmail, currentUser, finishGoogle, requirePublisher, saveProfile, sendCode, setPassword, userLogin,
} from "./auth/users.js";

import { adminListings, cancelListing, createListing, listListings, listingDetail, listingId, moderateListing } from "../listings/service.js";
import { kinds } from "../listings/schema.js";
import { supportPage, detailPage, listingIndex, publishPage } from "../listings/views.js";

const get = {
  "/api/admin/launch":readLaunch,
  "/api/orders/version": paymentVersion,
  "/api/admin/listings": adminListings,
  "/api/admin/access": listAccess,
  "/api/admin/audit": listAudit,
  "/api/admin/users": listUsers,
  "/api/user/publish-eligibility": async context => json(await requirePublisher(context)),
  "/api/language": ({ url }) => {
    const lang = url.searchParams.get("lang");
    if (lang !== "zh" && lang !== "en") return json({ error: "invalid" }, 400);
    return json({ ok: true }, 200, { "Set-Cookie": cookie(url, "jswb3_lang", lang, 31_536_000) });
  },
};

const paymentHandlers=new Set([apply,handle,manageWallet,depositAction,recover,reviewSender,armCorrection,correct,reserve]);

const post = {
  "/api/admin/launch/change":changeLaunch,
  "/api/admin/launch/review":decideLaunch,
  "/api/withdrawals":apply,
  "/api/admin/parameters":saveParameters,
  "/api/admin/settings":save,
  "/api/admin/review":review,
  "/api/admin/staging-correction":armCorrection,
  "/api/admin/correction":correct,
  "/api/admin/withdrawal":handle,
  "/api/admin/payout-wallet":manageWallet,
  "/api/admin/deposit":depositAction,
  "/api/admin/payout-case":recover,
  "/api/admin/payout-review":reviewSender,
  "/api/orders/deliver":deliver,
  "/api/orders/confirm":confirmDelivery,
  "/api/orders/dispute":dispute,
  "/api/admin/decide":decide,
  "/api/orders/invite": invite,
  "/api/orders/accept": accept,
  "/api/orders/reserve": reserve,
  "/api/orders/resume": resume,
  "/api/matches/start": (context, body) => changeMatch(context, body, "match"),
  "/api/matches/quote": (context, body) => changeMatch(context, body, "quote"),
  "/api/matches/confirm": (context, body) => changeMatch(context, body, "confirm"),
  "/api/matches/cancel": (context, body) => changeMatch(context, body, "cancel"),
  "/api/listings": createListing,
  "/api/listings/cancel": cancelListing,
  "/api/admin/listing": moderateListing,
  "/api/admin/account": updateAdmin,
  "/api/admin/bootstrap": (context, body) => enrollStart(context, body, true),
  "/api/admin/enroll/finish": enrollFinish,
  "/api/admin/enroll/start": enrollStart,
  "/api/admin/login": adminLogin,
  "/api/admin/logout": adminLogout,
  "/api/admin/role": saveRole,
  "/api/admin/user": updateUser,
  "/api/admin/security": security,
  "/api/admin/reprice": reprice,
  "/api/email/code": sendCode,
  "/api/user/bind": bindEmail,
  "/api/user/link-existing": linkExisting,
  "/api/user/confirm-registration":confirmRegistration,
  "/api/user/login": userLogin,
  "/api/user/logout": async context => json({ ok: true, destination: "/" }, 200,
    { "Set-Cookie": await clearSession(context, "user") }),
  "/api/user/password": setPassword,
  "/api/user/profile": saveProfile,
};

async function health(db) {
  const { results } = await db.prepare("SELECT key, value FROM app_metadata WHERE key IN ('schema_version', 'accounts_schema_version', 'listings_schema_version', 'matching_schema_version','orders_schema_version','fulfillment_schema_version','withdrawals_schema_version','window_schema_version','admin_schema_version','edits_schema_version','owner_permissions_version','delivery_cycles_version','parameters_version','quote_version','payout_version','recovery_version','payment_lookup_version','deposit_version')").all();
  const versions = Object.fromEntries(results.map(row => [row.key, row.value]));
  if (versions.schema_version === "1" && versions.accounts_schema_version === "2") {
    return json({ status: "ok", environment: "staging", schemaVersion: "1", accountsSchemaVersion: "2",
      ...(versions.listings_schema_version === "3" ? { listingsSchemaVersion: "3" } : {}),
      withdrawalsSchemaVersion:versions.withdrawals_schema_version, windowSchemaVersion:versions.window_schema_version,adminSchemaVersion:versions.admin_schema_version,editsSchemaVersion:versions.edits_schema_version,depositVersion:versions.deposit_version,paymentLookupVersion:versions.payment_lookup_version,recoveryVersion:versions.recovery_version,payoutVersion:versions.payout_version,quoteVersion:versions.quote_version,parametersVersion:versions.parameters_version,deliveryCyclesVersion:versions.delivery_cycles_version,ownerPermissionsVersion:versions.owner_permissions_version,
      fulfillmentSchemaVersion:versions.fulfillment_schema_version,
      ...(versions.orders_schema_version === "5" ? { ordersSchemaVersion: "5" } : {}),
      ...(versions.matching_schema_version === "4" ? { matchingSchemaVersion: "4" } : {}) });
  }
  return json({ status: "unavailable", environment: "staging" }, 503);
}

async function publicPolicy(context){
  if(!context.launch){
    const row=await context.db.prepare("SELECT stage,stopped,trc FROM launch_current").first();
    if(!row) throw new HttpError(503,"launch_paused");
    context.launch=capabilities(row);
  }
  return context.launch;
}

async function render(context, page, status = 200) {
  const { request, url } = context;
  const preference = url.searchParams.get("lang");
  const selected = preference === "zh" || preference === "en";
  const locale = selected ? preference : cookieValue(request, "jswb3_lang") === "en" ? "en" : "zh";
  const headers = new Headers({
    "Content-Type": "text/html; charset=UTF-8",
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; img-src data:; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  });
  if (selected) headers.set("Set-Cookie", cookie(url, "jswb3_lang", locale, 31_536_000));
  if (!context.manager && !page.admin) page.links=await configured(context.db,"link");
  if (!context.manager && !page.admin && url.origin==="https://jswb3-staging.bitmorgan.workers.dev"){
    page.launch=await publicPolicy(context);
    page.content=notice(page.launch)+page.content;
  }
  if (context.manager) page=workspace(context.manager,url.pathname==="/admin/settings" && url.searchParams.get("kind")==="word"?"/admin/words":url.pathname,page);
  return new Response(layout({ ...page, locale, path: url.pathname, signedIn: !page.admin && Boolean(await currentUser(context)) }), { status, headers });
}

function unavailable(path,status){
  if(path.startsWith("/admin/"))return [status===404?["后台页面不存在","Admin page not found"]:["没有访问权限","Access denied"],"/admin/",["返回管理后台","Back to administration"]];
  if(status!==404)return [["没有访问权限","Access denied"],"/",["返回首页","Return home"]];
  if(path.startsWith("/orders/")||path==="/my/orders")return [["交易记录不可用","Trade unavailable"],"/my/orders",["返回我的订单","Back to my orders"]];
  if(path.startsWith("/listings/"))return [["发布记录不可用","Listing unavailable"],"/market",["返回市场","Back to market"]];
  return [["页面不存在","Page not found"],"/",["返回首页","Return home"]];
}

async function page(context, pathname) {
  const { db, env, url } = context;
  if (pathname === "/sitemap.xml") {
    const links = ["/", "/market", "/demand", "/support", "/terms", "/privacy", "/sitemap"].map(path => "<url><loc>" + url.origin + path + "</loc></url>");
    return new Response('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + links.join("") + '</urlset>', { headers: { "Content-Type": "application/xml" } });
  }
  if(pathname==="/terms"||pathname==="/privacy")return render(context,legalPage(pathname.slice(1)));
  if(pathname==="/register/confirm"){
    const key=await registrationKey(context);
    const next=destination(url.searchParams.get("next"));
    if(!key||!await db.prepare("SELECT 1 FROM s1_registration WHERE challenge=? AND expires_at>unixepoch() AND confirmed_at IS NULL").bind(key).first())
      return redirect("/login?next="+encodeURIComponent(next));
    return render(context,confirmationPage(key,next));
  }
  if (pathname === "/support") {
    return render(context, supportPage(await configured(db,"support",env.PLATFORM_SUPPORT)));
  }
  if (pathname === "/sitemap") {
    const heading = ["网站地图", "Site map"];
    return render(context, { title: heading, heading, sitemap: true, content: "" });
  }
  if (["/", "/market", "/demand"].includes(pathname)) {
    const launch=await publicPolicy(context);
    await expireQuotes(db, now());
    const legacy = ["q", "kind", "page", "status", "platform"].some(key => url.searchParams.has(key));
    if (pathname === "/" && !legacy) return render(context, await homePage(db,launch));
    const scope = pathname !== "/demand" ? "market" : "demand";
    return render(context, listingIndex(scope, await listListings(context, scope),launch));
  }
  if (pathname.startsWith("/listings/")) {
    const launch=await publicPolicy(context);
    await expireQuotes(db, now());
    const item = await listingDetail(context, listingId(pathname.slice("/listings/".length)));
    const user = await currentUser(context);
    const policy=await parameters(db);
    return render(context, detailPage(item, await configured(db,"support",env.PLATFORM_SUPPORT), launch.matches?matchControl(item, user,policy):"", user?.id === item.owner_id,policy.market_rate/100,launch));
  }
  if(pathname==="/admin/launch"||pathname==="/admin/launch-review"){
    const {admin,row}=await launchAccess(context,pathname.endsWith("-review"));
    context.manager=admin;
    return render(context,launchPage(row,admin,await waiting(db)));
  }
  const key=pathname.match(/^\/admin\/([a-z]+)$/)?.[1];
  if (key && Object.hasOwn(modules,key)) {
    const manager=context.manager=await requireAdmin(context,modules[key][0]);
    if(key==="listings") return render(context,listingIndex("admin",await listListings(context,"admin")));
    if(key==="disputes") return render(context,await casesPage(context));
    if(key==="withdrawals") return render(context,await financePage(context,null,manager));
    if(key==="deposits") return render(context,await depositPage(context));
    if(key==="payments") return render(context,await ledger(context));
    if(key==="parameters") return render(context,await parameterPage(context));
    if(key==="settings"||key==="words") return render(context,await settings(context));
    if(key==="orders") return render(context,await adminOrders(context,manager));
    if (["admins","roles","users","audit"].includes(key))
      return render(context,{...adminPage(manager,key),heading:modules[key].slice(1)});
  }
  if (pathname === "/login") {
    const google = env.GOOGLE_OAUTH_ENABLED === "true" && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET &&
      env.GOOGLE_REDIRECT_URI === url.origin + "/auth/google/callback";
    return render(context, loginPage(destination(url.searchParams.get("next")), google, socialOptions(context)));
  }
  if (pathname === "/my/balance") {
    const user=await currentUser(context);
    if (!user) {
      const next=destination(pathname+url.search);
      return redirect("/login?next="+(next==="/my"?pathname:next.includes("?")?encodeURIComponent(next):pathname));
    }
    await publicPolicy(context);
    return render(context,await financePage(context,user,null));
  }
  if (["/escrow","/my/invitations","/my/cases"].includes(pathname)) {
    const user = await currentUser(context);
    if (!user) return redirect("/login?next="+pathname);
    if (pathname==="/my/cases") return render(context,await personalCases(context,user));
    if (pathname==="/escrow" && !user.email) return redirect("/my?next=/escrow");
    if (pathname==="/escrow" && url.searchParams.has("new")){
      if(!(await publicPolicy(context)).orders) return redirect("/escrow");
      return render(context,invitationPage(user,await parameters(db)));
    }
    await publicPolicy(context);
    return render(context,await escrowPage(context,user,pathname==="/escrow"));
  }
  if (pathname.startsWith("/orders/")) {
    const id = listingId(pathname.slice(8));
    if (!await currentUser(context)) return redirect("/login?next=/orders/"+id);
    await publicPolicy(context);
    return render(context,await orderPage(context,id));
  }
  if (pathname === "/my/orders") {
    const user = await currentUser(context);
    if (!user) {
      const next=destination(pathname+url.search);
      return redirect("/login?next="+(next==="/my"?pathname:next.includes("?")?encodeURIComponent(next):pathname));
    }
    await expireQuotes(db, now());
    const launch=await publicPolicy(context);
    if (url.searchParams.has("match")) {
      const id = listingId(url.searchParams.get("match"));
      const { results } = await participantMatches(db,user.id,null,{},id);
      if (!results.length) throw new HttpError(404,"not_found");
      return render(context,matchPage(results[0],user,launch));
    }
    const before = url.searchParams.get("before");
    const filters = orderFilters(url.searchParams);
    const inviteCursor = url.searchParams.get("invites");
    const tab = url.searchParams.get("tab");
    filters.invites = tab === "invites" || (!tab && !!inviteCursor);
    filters.offset = before ? listingId(before) : 0;
    let results = [];
    if (!filters.invites) {
      results = (await participantMatches(db,user.id,filters.offset,filters)).results;
      if (!results.length && filters.offset) {
        filters.offset = 0;
        results = (await participantMatches(db,user.id,0,filters)).results;
      }
    }
    const list = filters.invites || (!tab && !results.length)
      ? await invitations(db,user,inviteCursor ? listingId(inviteCursor) : null,filters,"/my/orders",launch) : "";
    if (list) filters.invites = true;
    return render(context, ordersPage(results, user, list, filters,launch));
  }
  if (pathname === "/my" || pathname === "/publish" || pathname === "/my/listings") {
    const requestedKind = url.searchParams.get("kind");
    const kind = Object.hasOwn(kinds, requestedKind) ? requestedKind : null;
    const requestedPage = pathname === "/publish" && kind ? pathname + "?kind=" + kind : pathname;
    const user = await currentUser(context, true);
    if (!user) return redirect("/login?next=" + encodeURIComponent(requestedPage));
    if (pathname === "/publish") {
      const launch=await publicPolicy(context);
      if(!launch.publish) return redirect("/my/listings");
      if(!launch.accounts && kind?.endsWith("-account")) return redirect("/publish");
      return user.email ? render(context, publishPage(kind,await parameters(db),launch)) : redirect("/my?next=" + encodeURIComponent(requestedPage));
    }
    if (pathname === "/my/listings") return render(context, listingIndex("mine", await listListings(context,"mine",user),await publicPolicy(context)));
    return render(context, profilePage(user, await accountCounts(db,user.id), destination(url.searchParams.get("next")),await linkSource(context,user)));
  }
  if (pathname === "/admin" || pathname === "/admin/") {
    const admin = await currentAdmin(context);
    const bootstrap = !admin && env.ADMIN_BOOTSTRAP_TOKEN && env.ADMIN_TOTP_KEY &&
      !(await db.prepare("SELECT 1 FROM admins LIMIT 1").first());
    context.manager=admin;
    return render(context, admin ? await dashboard(context,admin) : adminLoginPage(bootstrap));
  }
  if(pathname.startsWith("/api/")||pathname.startsWith("/assets/"))return new Response("Not found",{status:404});
  throw new HttpError(404,"not_found");
}

export default {
  async scheduled(_event, env, execution) {
    const payments=paymentBindings(env);
    try {
      await expireQuotes(env.DB, now());
      await settleDue(env.DB);
      await expireUnreserved(env.DB);
      await scanAll(payments);
    } finally {
      execution.waitUntil(monitor(payments, _event.scheduledTime));
    }
    await reconcile(payments);
    await reconcileRefunds(payments);
    execution.waitUntil(sendMatchNotifications({ db: env.DB, env }));
  },

  async fetch(request, env, execution) {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const context = { request, url, env, db: env.DB };
    try {
      if (pathname==="/auth/apple/callback" && request.method==="POST") return await socialLogin(context,"apple","callback");
      if (pathname==="/api/orders/evidence" && request.method==="POST") return await upload(context);
      const file=/^\/admin\/evidence\/(\d+)\/(\d)$/.exec(pathname);
      if (file && request.method==="GET") return await picture(context,listingId(file[1]),Number(file[2]));
      if (request.method === "POST" && Object.hasOwn(post, pathname)) {
        const handler=post[pathname];
        const input=paymentHandlers.has(handler)?{...context,env:paymentBindings(env)}:context;
        const body=await readBody(request,url);
        const action=actions.get(pathname);
        if(action){
          const policy=await publicPolicy(context);
          if(!policy[action]||(action==="publish"&&!policy.accounts&&String(body?.kind).endsWith("-account"))||
             (handler===reserve&&!policy.networks.includes(body?.network))||
             (handler===apply&&policy.stage==="S2"&&body?.network==="TRC20"&&!policy.trc))
            throw new HttpError(409,"launch_paused");
        }
        const response = await handler(input,body);
        if ((pathname.startsWith("/api/matches/") || pathname.startsWith("/api/orders/") || ["/api/admin/decide","/api/withdrawals","/api/admin/withdrawal"].includes(pathname)) && response.ok) {
          execution?.waitUntil(sendMatchNotifications(context));
        }
        return response;
      }
      if (request.method !== "GET" || Object.hasOwn(post, pathname)) {
        return new Response("Method not allowed", { status: 405, headers: { Allow: Object.hasOwn(post, pathname) ? "POST" : "GET" } });
      }
      if (pathname === "/api/health") return await health(env.DB);
      if (pathname === "/assets/account.js") return new Response(client, {
        headers: { "Content-Type": "text/javascript; charset=UTF-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" },
      });
      const social = /^\/auth\/(apple|github|telegram|x)\/(start|callback)$/.exec(pathname);
      if (social) return await socialLogin(context, social[1], social[2]);
      if (pathname === "/auth/google/start") return await beginGoogle(context);
      if (pathname === "/auth/google/callback") return await finishGoogle(context);
      if (Object.hasOwn(get, pathname)) return await get[pathname](context);
      return await page(context, pathname);
    } catch (error) {
      const gate=String(error?.message).match(/\blaunch_(paused|limit|changed)\b/);
      if (gate) error=new HttpError(409,gate[0]);
      if (error instanceof HttpError) {
        if (!pathname.startsWith("/api/") && (error.status === 401 || error.status === 403 || error.status === 404)) {
          if (error.status === 401 && pathname.startsWith("/admin/")) return redirect("/admin/");
          const [heading,back,label]=unavailable(pathname,error.status);
          return render(context,{title:heading,heading,content:`<p><a href="${back}">${words(...label)}</a></p>`},error.status);
        }
        if (pathname.startsWith("/auth/") && !pathname.startsWith("/auth/google/")) {
          const title = ["快捷登录", "Social sign-in"];
          const message = error.status === 503
            ? words("此方式暂不可用，请使用邮箱登录。", "This option is unavailable. Use email instead.")
            : words("授权未完成，请返回登录页重试。", "Sign-in was not completed. Please try again.");
          return render(context, { title, heading: title, content: `<p>${message}</p><a href="/login">${words("返回登录", "Return to sign-in")}</a>` }, error.status);
        }
        if (pathname.startsWith("/auth/google/")) {
          const message = error.message === "email_conflict"
            ? ["此邮箱已有归属，请联系平台客服核验。", "This email already belongs to an account. Contact support for verification."]
            : error.message === "google_unavailable"
              ? ["Google 登录暂不可用。", "Google sign-in is unavailable."]
              : ["Google 登录未完成，请重新发起登录。", "Google sign-in did not complete. Start again."];
          return render(context, {
            title: ["Google 登录", "Google sign-in"], heading: ["Google 登录", "Google sign-in"],
            content: `<p>${words(...message)}</p><a href="/login">${words("返回登录", "Return to sign-in")}</a>`,
          }, error.status);
        }
        return json({ error: error.message }, error.status);
      }
      console.error(JSON.stringify({ event: "request_failed", route: pathname, error: error.name }));
      if (pathname === "/api/health") return json({ status: "unavailable", environment: "staging" }, 503);
      return json({ error: "error" }, 500);
    }
  },
};

import { admin } from "../admin/home.js";
import { home } from "../web/home.js";

function render(page, locale) {
  const english = locale === "en";
  const { title, heading, description } = page[locale];
  return `<!doctype html>
<html lang="${english ? "en" : "zh-CN"}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${title}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; color: #15283e; background: #eef3f8; font: 1rem/1.6 system-ui, sans-serif; }
  header, main { width: min(90%, 62rem); margin: auto; }
  header { display: flex; justify-content: space-between; gap: 1rem; padding: 1.5rem 0; }
  main { margin-top: 3rem; padding: clamp(1.5rem, 6vw, 4rem); background: white; border: 1px solid #d6e0ea; border-radius: .75rem; }
  h1 { margin: 0; font-size: clamp(2rem, 6vw, 3.5rem); line-height: 1.2; }
  p { max-width: 34rem; margin-bottom: 0; }
  a { color: #24589b; }
</style>
<header><strong>JSwb3</strong>
<a href="?lang=${english ? "zh" : "en"}" lang="${english ? "zh-CN" : "en"}">${english ? "简体中文" : "English"}</a>
</header>
<main><h1>${heading}</h1><p>${description}</p></main>
</html>`;
}

async function health(env) {
  try {
    const version = await env.DB.prepare(
      "SELECT value FROM app_metadata WHERE key = 'schema_version'",
    ).first("value");
    if (version === "1") {
      return Response.json({ status: "ok", environment: "staging", schemaVersion: version },
        { headers: { "Cache-Control": "no-store" } });
    }
  } catch (error) {
    console.error(JSON.stringify({ event: "staging_d1_health_failed", message: error.message }));
  }
  return Response.json({ status: "unavailable", environment: "staging" },
    { status: 503, headers: { "Cache-Control": "no-store" } });
}

export default {
  async fetch(request, env) {
    if (request.method !== "GET") {
      return new Response("Method not allowed", { status: 405, headers: { Allow: "GET" } });
    }

    const url = new URL(request.url);
    if (url.pathname === "/api/health") return health(env);
    const page = url.pathname === "/" ? home : url.pathname.replace(/\/$/, "") === "/admin" ? admin : null;
    if (!page) return new Response("Not found", { status: 404 });

    const preference = url.searchParams.get("lang");
    const cookies = (request.headers.get("Cookie") ?? "").split(";").map(part => part.trim());
    const locale = preference === "zh" || preference === "en"
      ? preference
      : cookies.includes("jswb3_lang=en") ? "en" : "zh";
    const headers = new Headers({
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    });
    if (preference === "zh" || preference === "en") {
      const secure = url.protocol === "https:" ? "; Secure" : "";
      headers.set("Set-Cookie", `jswb3_lang=${locale}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`);
    }
    return new Response(render(page, locale), { headers });
  },
};

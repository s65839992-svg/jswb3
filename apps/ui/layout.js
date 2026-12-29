import { adminStyles, tradeStyles } from "./workspace-styles.js";
import { shell } from "./shell.js";
import { styles } from "./styles.js";
import { escape, words } from "./markup.js";
export * from "./markup.js";

export function layout({ title, heading, locale, content, admin = false, path, signedIn, home, customHeading, sitemap, launch, links, sidebar, toolbar }) {
  const english = locale === "en";
  const site = admin ? null : shell(path, signedIn, english, links, launch);
  const nav = '<a href="/admin/">' + words("管理工作台", "Admin workspace") + "</a>";
  if (sitemap) content = site.map;
  const headingText = words(...heading);
  // Translate before returning HTML so the selected language also works without JavaScript.
  const translate = markup => !english ? markup : markup.replace(
    /(<span data-zh="[^"]*" data-en="([^"]*)">)[^<]*<\/span>/g,
    (_, open, value) => open + value + "</span>",
  );
  const translateOptions = markup => !english ? markup : markup.replace(
    /(<option [^>]*data-en="([^"]*)"[^>]*>)[^<]*<\/option>/g,
    (_, open, value) => open + value + "</option>",
  );
  return `<!doctype html>
<html lang="${english ? "en" : "zh-CN"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>${escape(title[english ? 1 : 0])}</title>
<style>
  * { box-sizing: border-box; }
  main { overflow-wrap: anywhere; }
  body { margin: 0; color: #15283e; background: #eef3f8; font: 1rem/1.6 system-ui, sans-serif; }
  header, main { width: min(92%, 62rem); margin: auto; }
  header { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: 1.25rem 0; flex-wrap: wrap; }
  nav { display: flex; flex-wrap: wrap; align-items: center; gap: 1rem; }
  main { margin: 1.5rem auto 3rem; padding: clamp(1rem, 4vw, 2.5rem); background: white; border: 1px solid #d6e0ea; border-radius: .75rem; }
  h1 { margin: 0 0 1rem; font-size: clamp(1.8rem, 5vw, 2.8rem); line-height: 1.2; }
  h2 { margin: 0 0 .75rem; font-size: 1.2rem; }
  section { margin: 1.5rem 0; border-block-start: 1px solid #d6e0ea; padding-block-start: 1.25rem; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); gap: 1rem; }
  label, output { display: block; margin-block: .5rem; }
  input:not([type=checkbox]), select { display: block; width: 100%; max-width: 25rem; }
  input, button, select { font: inherit; padding: .35rem .6rem; border: 1px solid #8195aa; border-radius: .35rem; }
  button { color: white; background: #204d7f; cursor: pointer; }
  button:disabled { opacity: .65; cursor: wait; }
  a { color: #24589b; }
  output { color: #334b66; }
  output[data-error=true] { color: #a01b25; }
  .records article { padding: .75rem 0; border-block-end: 1px solid #d6e0ea; overflow-wrap: anywhere; }
  fieldset { margin: .85rem 0; border: 1px solid #b7c7d7; border-radius: .4rem; min-width: 0; }
  .listing-options { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,11rem),1fr)); gap: .15rem 1rem; max-height: 16rem; overflow: auto; }
  fieldset button { margin: .25rem 0; }
  dl { display: grid; grid-template-columns: minmax(7rem, 1fr) minmax(0,3fr); gap: .5rem; }
  dt { font-weight: 600; }
  dd { margin: 0; overflow-wrap: anywhere; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; }
${admin ? `
body{margin:0;background:#f6f8f5;color:#142f26}
header{flex-wrap:wrap;gap:10px;padding:15px 0}
header form{margin:0}header>*{min-width:0;overflow-wrap:anywhere}
main,header{width:min(94%,1120px)}main{background:none;border:0;padding:0}
a{color:#12523d}button{background:#143e30;border-radius:8px}
input,select,textarea,button{max-width:100%;min-width:0}
section,article,.metric{padding:18px;border:1px solid #dae4dc;background:white;border-radius:14px;margin:12px 0}
.rail{display:flex;overflow:auto;background:#12372b;padding:10px;gap:4px}
.rail strong,.rail a{color:white;flex:none;padding:11px;text-decoration:none;border-radius:8px}
.rail a[aria-current],.rail a:hover{background:#e0ff8c;color:#12372b}
.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,185px),1fr));gap:12px}
.metric,.task{display:block;text-decoration:none}.metric b{display:block;font-size:2rem}
@media(min-width:1000px){.desk{display:grid;grid-template-columns:1.65fr 1fr;align-items:start;gap:18px}}
.task{padding:16px 0;border-bottom:1px solid #e3ebe6}
@media(min-width:850px){body:has(.rail){padding-left:212px}.rail{position:fixed;inset:0 auto 0 0;width:212px;flex-direction:column}}
@media(max-width:500px){section,article{padding:10px}dl{grid-template-columns:1fr}.metrics{gap:4px}.metric{margin:0;padding:10px;display:flex;align-items:center;justify-content:space-between}.metric b{font-size:1.3rem}}
${adminStyles}
` : styles}
${tradeStyles}
</style>
<script src="/assets/account.js?v=46" defer></script>
</head>
<body data-locale="${locale}" data-title-zh="${escape(title[0])}" data-title-en="${escape(title[1])}">
${admin ? `${translate(sidebar||"")}<header>${translate(toolbar||nav)}<a href="/">${translate(words("返回前台","Back to site"))}</a>
<button type="button" id="language" lang="${english ? "zh-CN" : "en"}">${english ? "简体中文" : "English"}</button></header>` : translate(site.header)}
<main${home ? ' class="home"' : ""}>${home || customHeading ? "" : "<h1>" + translate(headingText) + "</h1>"}${translateOptions(translate(content))}</main>
${admin ? "" : translate(site.footer)}
</body></html>`;
}

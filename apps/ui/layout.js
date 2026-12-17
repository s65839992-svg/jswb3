export function escape(value = "") {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

export function words(zh, en) {
  return `<span data-zh="${escape(zh)}" data-en="${escape(en)}">${escape(zh)}</span>`;
}

export function input(name, label, type = "text", options = {}) {
  const required = options.optional ? "" : " required";
  const value = options.value == null ? "" : ' value="' + escape(options.value) + '"';
  const autocomplete = options.autocomplete ? ' autocomplete="' + options.autocomplete + '"' : "";
  return `<label>${words(...label)}<input name="${name}" type="${type}"${required}${value}${autocomplete}></label>`;
}

export function submit(zh, en) {
  return "<button type=\"submit\">" + words(zh, en) + "</button>";
}

export function hidden(name, value) {
  return '<input type="hidden" name="' + name + '" value="' + escape(value) + '">';
}

export function form(endpoint, controls, attributes = "") {
  return `<form method="post" action="${endpoint}" data-api="${endpoint}" ${attributes}>${controls}<output role="status"></output></form>`;
}

export function layout({ title, heading, locale, content, admin = false }) {
  const english = locale === "en";
  const nav = admin ? '<a href="/admin/">' + words("管理工作台", "Admin workspace") + "</a>"
    : '<a href="/">' + words("APP 应用市场", "App Marketplace") + '</a><a href="/demand">' + words("需求大厅", "Requests") + '</a><a href="/publish">' + words("发布中心", "Publish") + '</a><a href="/my">' + words("我的", "My account") + "</a>";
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
</style>
<script src="/assets/account.js" defer></script>
</head>
<body data-locale="${locale}" data-title-zh="${escape(title[0])}" data-title-en="${escape(title[1])}">
<header><strong>JSwb3</strong><nav aria-label="JSwb3">${translate(nav)}</nav>
<button type="button" id="language" lang="${english ? "zh-CN" : "en"}">${english ? "简体中文" : "English"}</button></header>
<main><h1>${translate(headingText)}</h1>${translateOptions(translate(content))}</main>
</body></html>`;
}

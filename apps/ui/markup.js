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

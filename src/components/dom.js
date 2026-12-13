// Tiny DOM builder. CSP rules: no HTML-string sinks (see tests/unit/pwa/frontend-source.test.mjs) anywhere in src/,
// no style attributes, no string on* attributes. Every string becomes a text node (textContent semantics).
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v === null || v === undefined) continue;
      if (k === "class") el.className = v;
      else if (k === "style") throw new Error("style attributes are blocked by the CSP");
      else if (k.startsWith("on")) {
        if (typeof v !== "function") throw new Error("event handlers must be functions");
        el.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (v === true) el.setAttribute(k, "");
      else el.setAttribute(k, String(v));
    }
  }
  append(el, kids);
  return el;
}

export function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
export function replace(el, ...kids) { clear(el); return append(el, kids); }
let uid = 0;
export function nextId(prefix = "id") { uid += 1; return `${prefix}-${uid}`; }

// Multi-line text without HTML: text nodes joined by <br>.
export function multiline(text) {
  const frag = document.createDocumentFragment();
  String(text ?? "").split(/\r?\n/).forEach((line, i) => { if (i) frag.append(document.createElement("br")); frag.append(document.createTextNode(line)); });
  return frag;
}

// Only http(s) links from news data; anything else renders as plain text.
export function safeExternalUrl(u) {
  try { const x = new URL(String(u)); return x.protocol === "https:" || x.protocol === "http:" ? x.href : null; } catch { return null; }
}
export function externalLink(href, label, attrs = {}) {
  const safe = safeExternalUrl(href);
  if (!safe) return document.createTextNode(label);
  return h("a", { href: safe, rel: "noopener noreferrer", ...attrs }, label);
}

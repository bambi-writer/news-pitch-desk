// Allow-list copy of the generated static page into live DOM (Ruby R3-6). The source is our own build output, but we
// still rebuild it node by node: only these elements survive, only <a href> keeps an attribute, and the href is
// re-checked with the same rules as the build-time renderer. Everything else (script, style, iframe, on* ...) is dropped.
import { safeHref } from "./markdown.js";

export const ALLOWED = new Set(["H2", "H3", "H4", "P", "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "CODE", "STRONG", "EM", "A", "BR"]);
const DROP_WITH_CONTENT = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "TEMPLATE", "NOSCRIPT", "SVG", "MATH", "FORM", "INPUT", "BUTTON", "TEXTAREA", "SELECT", "LINK", "META", "BASE"]);

export function sanitizeInto(target, source, doc = globalThis.document) {
  for (const n of Array.from(source.childNodes || [])) {
    if (n.nodeType === 3) { target.append(doc.createTextNode(n.nodeValue ?? n.textContent ?? "")); continue; }
    if (n.nodeType !== 1) continue; // comments, processing instructions
    const name = String(n.nodeName).toUpperCase();
    if (DROP_WITH_CONTENT.has(name)) continue;
    if (!ALLOWED.has(name)) { sanitizeInto(target, n, doc); continue; } // unknown wrapper: keep its text, lose the tag
    const el = doc.createElement(name.toLowerCase());
    if (name === "A") {
      const href = safeHref(n.getAttribute("href") ?? "");
      if (!href) { sanitizeInto(target, n, doc); continue; } // unsafe link becomes plain text
      el.setAttribute("href", href);
      if (/^https:/i.test(href)) el.setAttribute("rel", "noopener noreferrer");
    }
    sanitizeInto(el, n, doc);
    target.append(el);
  }
  return target;
}

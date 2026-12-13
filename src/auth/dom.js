// Tiny DOM helpers for the auth screens (Garnet). Text only through textContent / text nodes; never HTML strings.
// Event handlers are attached with addEventListener (no on*= attributes; strict CSP).

/** h("button", {class:"btn", type:"button", onClick: fn}, "Text", childEl) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") { el.addEventListener(k.slice(2).toLowerCase(), v); continue; }
    if (k === "class") { el.className = v; continue; }
    if (k === "text") { el.textContent = String(v); continue; }
    if (/^on/i.test(k) || k === "style" || k === "srcdoc") continue; // never inline handlers or styles
    el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** Standard auth page: <main><section.auth-card> h1 + single alert region. Returns parts. */
export function authPage(container, title, { lede } = {}) {
  container.replaceChildren();
  const heading = h("h1", { class: "page-title", tabindex: "-1" }, title);
  const alertRegion = h("div", { class: "field-error", role: "alert" });  // exactly one per page
  const status = h("div", { class: "visually-hidden", role: "status" });
  const card = h("section", { class: "auth-card", "aria-labelledby": "auth-title" });
  heading.id = "auth-title";
  card.append(h("p", { class: "app-name" }, "News Pitch Desk"), heading);
  if (lede) card.append(h("p", { class: "page-lede" }, lede));
  const main = h("main", { class: "app-main page", id: "main" }, card, alertRegion, status);
  container.append(main);
  queueMicrotask(() => heading.focus());
  // alert(text | [lines]): one or more lines into the page's single role=alert region (cleared first so a repeat is re-announced).
  const alert = (t) => {
    const lines = (Array.isArray(t) ? t : [t]).filter((x) => typeof x === "string" && x);
    alertRegion.replaceChildren();
    if (!lines.length) return;
    if (lines.length === 1) alertRegion.textContent = lines[0];
    else alertRegion.append(...lines.map((x) => h("p", {}, x)));
  };
  return { main, card, heading, alertRegion, alert, announce: (t) => { status.textContent = t ?? ""; } };
}

export function banner(kind, text, role = "status") {
  const cls = { info: "banner banner-info", success: "banner banner-info", warning: "banner banner-warning", error: "banner banner-error", offline: "banner banner-offline" }[kind] ?? "banner";
  return h("div", { class: cls, role }, h("p", {}, text));
}

/**
 * Offline banner that follows the connection (A-7): shown while navigator.onLine is false, hidden when back online.
 * Listeners remove themselves once the banner has left the page.
 */
export function offlineBanner(text) {
  const el = banner("offline", text);
  el.hidden = !isOffline();
  if (typeof addEventListener !== "function") return el;
  const stop = () => { removeEventListener("online", sync); removeEventListener("offline", sync); };
  function sync() { if (!el.isConnected) return stop(); el.hidden = !isOffline(); }
  addEventListener("online", sync); addEventListener("offline", sync);
  queueMicrotask(() => { if (!el.isConnected) stop(); }); // never mounted → no listeners left behind
  return el;
}

let uid = 0;
/** Labelled field with hint and error, wired with aria-describedby. */
export function field({ label, type = "text", name, hint, attrs = {} }) {
  const id = `f-${name}-${++uid}`;
  const hintEl = hint ? h("p", { class: "field-hint", id: `${id}-hint` }, hint) : null;
  const errEl = h("p", { class: "field-error", id: `${id}-err`, hidden: true });
  const input = h("input", { class: "input", id, name, type, "aria-describedby": [hintEl ? `${id}-hint` : "", `${id}-err`].filter(Boolean).join(" "), ...attrs });
  const wrap = h("div", { class: "field" }, h("label", { class: "field-label", for: id }, label), input, hintEl, errEl);
  return {
    wrap, input,
    setError(t) { errEl.textContent = t ?? ""; errEl.hidden = !t; if (t) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid"); },
  };
}

/** Password field with a Show/Hide toggle (aria-pressed), paste allowed. */
export function passwordField({ label = "Password", name = "password", autocomplete, hint }) {
  const f = field({ label, type: "password", name, hint, attrs: { autocomplete, autocapitalize: "none", spellcheck: "false" } });
  const toggle = h("button", { type: "button", class: "btn btn-plain", "aria-pressed": "false", "aria-label": "Show password" }, "Show");
  toggle.addEventListener("click", () => {
    const show = f.input.type === "password";
    f.input.type = show ? "text" : "password";
    toggle.setAttribute("aria-pressed", String(show));
    toggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
    toggle.textContent = show ? "Hide" : "Show";
  });
  f.input.after(toggle);
  return f;
}

export function codeField({ label = "6-digit code", hint = "Enter the 6-digit code from your authenticator app." } = {}) {
  return field({ label, name: "code", hint, attrs: { inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9]*", maxlength: "6", autocapitalize: "none", spellcheck: "false" } });
}

export function busy(button, on, busyText) {
  if (on) { button.dataset.label = button.textContent; button.textContent = busyText; button.disabled = true; button.setAttribute("aria-busy", "true"); }
  else { button.textContent = button.dataset.label ?? button.textContent; button.disabled = false; button.removeAttribute("aria-busy"); }
}

export const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

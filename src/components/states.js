import { h, replace, clear } from "./dom.js";

export function skeleton(n = 3, cls = "skeleton-card") {
  return h("div", { class: "card-list", "aria-hidden": "true" }, Array.from({ length: n }, () => h("div", { class: cls })));
}

const PREFIX = { info: "Note", warning: "Warning", error: "Error", offline: "Offline" };
// Banner anatomy: word prefix + text + optional actions. Colour is never the only signal.
export function banner(kind, text, ...actions) {
  return h("div", { class: `banner banner-${kind}` }, h("strong", null, `${PREFIX[kind] || "Note"}: `), h("span", null, text), actions.length ? h("div", { class: "card-actions" }, actions) : null);
}
export function button(label, onClick, cls = "btn", attrs = {}) {
  return h("button", { type: "button", class: cls, onclick: onClick, ...attrs }, label);
}
export function stateBlock(title, body, ...actions) {
  return h("div", { class: "state" }, h("h2", { class: "state-title" }, title), body ? h("p", { class: "state-body" }, body) : null, actions.length ? h("div", { class: "card-actions" }, actions) : null);
}
export function linkButton(href, label, cls = "btn") { return h("a", { class: cls, href }, label); }

// Duck-typed: the console bundle carries its own copy of this module, so instanceof would fail across bundles.
const isApiError = (e) => e?.name === "ApiError";
export function isOffline(err) { return isApiError(err) && err.status === 0; }

// Skeleton, then data, then render; error and offline banners with Try Again. 401/403 are handled by authFetch.
export async function loadInto(ctx, host, { skeletonView, fetch, render, copy, notFound }) {
  const run = async () => {
    host.setAttribute("aria-busy", "true");
    replace(host, skeletonView || skeleton());
    ctx.status("Loading…");
    const slow = setTimeout(() => ctx.status("Still loading. This is taking longer than usual."), 8000);
    try {
      const data = await fetch();
      clearTimeout(slow);
      if (ctx.signal.aborted) return;
      host.removeAttribute("aria-busy");
      clear(host);
      ctx.status("");
      render(data);
    } catch (err) {
      clearTimeout(slow);
      if (ctx.signal.aborted || err?.name === "AbortError") return;
      if (!(err?.name === "ApiError")) console.error("render failed", err?.message); // a bug, not a server error: never includes data
      host.removeAttribute("aria-busy");
      ctx.status("");
      if (isApiError(err) && err.handled) { clear(host); return; }
      if (isApiError(err) && err.status === 404 && notFound) { replace(host, notFound()); return; }
      const off = isOffline(err) || navigator.onLine === false;
      const msg = off ? copy.offline : copy.error;
      if (!off) ctx.alert(msg);
      replace(host, banner(off ? "offline" : "error", msg, button("Try Again", run, "btn btn-primary")));
    }
  };
  await run();
}

// Public demo entry: bundled by scripts/bundle.mjs into public/demo.js and loaded only by public/demo/index.html.
// Reuses the real Today, Story and Draft pitch screens, fed ONLY by src/demo/data.js through an in-memory API.
// Must never import src/auth/*, src/api.js or anything that reaches the network (unit test: demo-page.test.mjs).
import { h, replace } from "../components/dom.js";
import { matchRoute } from "../router.js";
import { renderToday } from "../pages/today.js";
import { renderStory } from "../pages/story.js";
import { renderDraft } from "../pages/draft.js";
import { createDemoApi } from "./api.js";
import { DEMO_BANNER } from "./data.js";
import { toDemoPath, isDemoPath } from "./paths.js";

// Belt and braces: the demo has no reason to use the network, so fetch and XHR are switched off on this page.
const blocked = () => Promise.reject(new TypeError("Network is off in the demo"));
window.fetch = blocked;
window.XMLHttpRequest = undefined;

const ROUTES = [
  { path: "/demo", title: "Today", render: renderToday },
  { path: "/demo/stories/:id/draft", title: "Draft pitch", render: renderDraft },
  { path: "/demo/stories/:id", title: "Story", render: renderStory },
];

const api = createDemoApi();
const root = document.getElementById("app");
const alertEl = h("div", { class: "visually-hidden", role: "alert", id: "page-alert" });
const statusEl = h("div", { class: "visually-hidden", role: "status", id: "page-status" });
const page = h("div", { class: "page-host" });
const notice = h("div", { class: "banner banner-info demo-banner", role: "note" }, h("strong", null, DEMO_BANNER));
const main = h("main", { id: "main", class: "app-main", tabindex: "-1" }, alertEl, statusEl, notice, page);
const shell = h("div", { class: "app app-demo" },
  h("a", { class: "skip-link", href: "#main" }, "Skip to main content"),
  h("header", { class: "app-header glass glass-bar glass-bar-top" },
    h("div", { class: "app-header-inner" },
      h("a", { class: "app-name", href: "/demo/", "aria-label": "News Pitch Desk demo, Today" }, "News Pitch Desk demo"),
      h("nav", { class: "app-nav", "aria-label": "Demo" },
        h("a", { class: "app-nav-link", href: "/demo/", "data-nav": "today" }, "Today"),
        h("a", { class: "app-nav-link", href: "/login" }, "Log in")))),
  main,
  h("footer", { class: "app-footer" },
    h("nav", { "aria-label": "Footer", class: "footer-links" },
      h("a", { href: "/guide/" }, "Guide"),
      h("a", { href: "/login" }, "Log in")),
    h("p", null, "Everything on this page is made up for a demo. No real people, stories or emails.")));
shell.querySelector(".skip-link").addEventListener("click", (e) => { e.preventDefault(); main.focus(); });
replace(root, shell);

// The real screens link to app paths (/, /stories/:id). Point them at the demo copies as they appear.
const fixLinks = (el) => {
  for (const a of el.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href");
    const to = toDemoPath(href);
    if (to !== href) a.setAttribute("href", to);
  }
};
new MutationObserver(() => fixLinks(page)).observe(page, { childList: true, subtree: true });

let ctl = null, seq = 0;
async function render() {
  const my = ++seq;
  ctl?.abort();
  ctl = new AbortController();
  const found = matchRoute(ROUTES, location.pathname) || { route: ROUTES[0], params: {} };
  const { route, params } = found;
  alertEl.textContent = ""; statusEl.textContent = "";
  replace(page);
  const ctx = {
    container: page, params, query: new URLSearchParams(location.search), signal: ctl.signal, path: location.pathname, route,
    api, navigate, alert: (m) => { alertEl.textContent = m || ""; }, status: (m) => { statusEl.textContent = m || ""; },
  };
  document.title = `${route.title} · News Pitch Desk demo`;
  window.scrollTo(0, 0);
  const done = route.render(ctx);
  queueMicrotask(() => { if (my === seq) (page.querySelector("h1") || main).focus({ preventScroll: true }); });
  try { await done; } catch { /* the screens show their own error states */ }
}

function navigate(to, { replace: rep = false } = {}) {
  const target = toDemoPath(to);
  if (!isDemoPath(target)) { location.assign(target); return; }
  const u = new URL(target, location.origin);
  history[rep ? "replaceState" : "pushState"]({}, "", u.pathname + u.search);
  return render();
}

document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest ? e.target.closest("a[href]") : null;
  if (!a || (a.target && a.target !== "_self")) return;
  const href = a.getAttribute("href");
  let u; try { u = new URL(href, location.origin); } catch { return; }
  if (u.origin !== location.origin || !isDemoPath(u.pathname)) return;
  e.preventDefault();
  navigate(u.pathname + u.search);
});
window.addEventListener("popstate", () => render());

render();

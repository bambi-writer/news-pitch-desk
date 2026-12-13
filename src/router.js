// Path router (History API). Pure matching is exported for unit tests; the DOM part is createRouter().
export function compile(pattern) {
  const keys = [];
  const src = pattern.split("/").map((seg) => {
    if (seg.startsWith(":")) { keys.push(seg.slice(1)); return "([^/]+)"; }
    return seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }).join("/");
  return { re: new RegExp(`^${src}/?$`), keys };
}

export function matchRoute(routes, pathname) {
  for (const r of routes) {
    const c = r.compiled || (r.compiled = compile(r.path));
    const m = c.re.exec(pathname);
    if (m) {
      const params = {};
      c.keys.forEach((k, i) => { try { params[k] = decodeURIComponent(m[i + 1]); } catch { params[k] = m[i + 1]; } });
      return { route: r, params };
    }
  }
  return null;
}

// Links the router must NOT take over (full page navigation).
export function isRouterLink(a, loc = location) {
  if (!a || !a.getAttribute) return false;
  const href = a.getAttribute("href");
  if (!href || href.startsWith("#") || a.target && a.target !== "_self" || a.hasAttribute("download")) return false;
  let u; try { u = new URL(href, loc.origin); } catch { return false; }
  if (u.origin !== loc.origin) return false;
  if (/^\/(guide|demo|api|\.netlify)(\/|$)/.test(u.pathname)) return false; // /demo is its own page (public/demo/index.html)
  if (/^\/(how-it-works|resources)\/?$/.test(u.pathname) && a.hasAttribute("data-full")) return false;
  return true;
}

// routes: [{path, load: () => Promise<renderFn>, title, kind: "app"|"auth"}]
// render(ctx) is called with {container, params, query, navigate, signal, ...extra from getCtx(route)} and may return a cleanup fn.
export function createRouter({ routes, notFound, getCtx, beforeRender, afterRender }) {
  let cleanup = null, ctl = null, seq = 0, current = { path: "/", search: "" };

  async function render(replaceState) {
    const my = ++seq;
    if (ctl) ctl.abort();
    ctl = new AbortController();
    if (typeof cleanup === "function") { try { cleanup(); } catch { /* ignore */ } }
    cleanup = null;
    const path = location.pathname;
    current = { path, search: location.search };
    const found = matchRoute(routes, path);
    const route = found ? found.route : notFound;
    const params = found ? found.params : {};
    const query = new URLSearchParams(location.search);
    const gate = beforeRender ? await beforeRender(route, path) : true;
    if (my !== seq) return;
    if (gate !== true) return; // beforeRender redirected
    const fn = await route.load();
    if (my !== seq) return;
    const base = { params, query, navigate, signal: ctl.signal, path, route };
    const ctx = getCtx(route, base);
    const result = fn(ctx);
    if (result && typeof result.then === "function") { result.then((c) => { if (my === seq) cleanup = c; else if (typeof c === "function") c(); }).catch(() => {}); }
    else cleanup = result;
    if (afterRender) afterRender(route, ctx, path);
  }

  function navigate(to, { replace = false } = {}) {
    const u = new URL(to, location.origin);
    if (u.origin !== location.origin) return;
    if (replace) history.replaceState({}, "", u.pathname + u.search + u.hash); else history.pushState({}, "", u.pathname + u.search + u.hash);
    return render();
  }

  function onClick(e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest ? e.target.closest("a") : null;
    if (!isRouterLink(a)) return;
    e.preventDefault();
    navigate(a.getAttribute("href"));
  }

  return {
    start() { document.addEventListener("click", onClick); window.addEventListener("popstate", () => render()); return render(); },
    navigate, rerender: () => render(),
    get current() { return current; },
  };
}

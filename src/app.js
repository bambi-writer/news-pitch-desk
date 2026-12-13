// Entry point. Bundled by scripts/bundle.mjs into public/app.js. One module script, no inline code (CSP).
import * as session from "./auth/session.js";
import * as stepupMod from "./auth/stepup.js";
import * as authScreens from "./auth/routes.js";
import { api } from "./api.js";
import { createRouter } from "./router.js";
import { buildShell } from "./components/shell.js";
import { registerSW } from "./pwa/register-sw.js";
import { initInstallHint, watchInstallPrompt } from "./pwa/install-hint.js";
import { watchOffline } from "./pages/offline-banner.js";
import { renderNotFound } from "./pages/not-found.js";

const AUTH = authScreens.authRoutes || session.authRoutes || {};
const NO_ACCESS = "/no-access", TWO_STEP = "/two-step", LOGIN = "/login";

const app = (p) => ({ path: p.path, title: p.title, kind: "app", load: p.load });
const lazy = (mod, name) => async () => (await mod())[name];
const consoleBundle = () => import("/console.js"); // separate file, never cached by the service worker

const APP_ROUTES = [
  app({ path: "/", title: "Today", load: async () => (await import("./pages/today.js")).renderToday }),
  app({ path: "/coming-up", title: "Coming up", load: async () => (await import("./pages/coming-up.js")).renderComingUp }),
  app({ path: "/stories/:id/draft", title: "Draft pitch", load: async () => (await import("./pages/draft.js")).renderDraft }),
  app({ path: "/stories/:id", title: "Story", load: async () => (await import("./pages/story.js")).renderStory }),
  { ...app({ path: "/agents/history", title: "History", load: lazy(consoleBundle, "renderHistory") }), agents: true },
  { ...app({ path: "/agents/proposals/:id", title: "Proposed change", load: lazy(consoleBundle, "renderProposal") }), agents: true },
  { ...app({ path: "/agents/:name", title: "Chat", load: lazy(consoleBundle, "renderChat") }), agents: true },
  { ...app({ path: "/agents", title: "Agents", load: lazy(consoleBundle, "renderAgents") }), agents: true },
  app({ path: "/how-it-works", title: "How it works", load: async () => (await import("./pages/how-it-works.js")).renderHowItWorks }),
  app({ path: "/resources", title: "Resources", load: async () => (await import("./pages/resources.js")).renderResources }),
  app({ path: "/more/experts", title: "Upload experts", load: async () => (await import("./pages/uploads.js")).renderUploadExperts }),
  app({ path: "/more/reporters", title: "Upload reporters", load: async () => (await import("./pages/uploads.js")).renderUploadReporters }),
  app({ path: "/more", title: "More", load: async () => (await import("./pages/more.js")).renderMore }),
];
const AUTH_ROUTES = Object.keys(AUTH).map((path) => ({ path, title: "", kind: "auth", load: async () => (ctx) => AUTH[path](ctx.container, ctx) }));
const NOT_FOUND = { path: "*", title: "Page not found", kind: "app", load: async () => renderNotFound };

const root = document.getElementById("app");
let shell = null, me = null, agentsOk = false, cleanups = [];
let offlineStop = null;

function bare() { if (shell) { offlineStop?.(); shell = null; me = null; agentsOk = false; } root.textContent = ""; }

function normalizeMe(r) { return r && typeof r === "object" ? r : r ? { role: r } : null; }
async function ensureSignedIn(path) {
  if (!me) { try { me = normalizeMe(await session.getRole()); } catch { me = null; } }
  if (!me || !me.role) { me = null; return { go: `${LOGIN}?next=${encodeURIComponent(path + location.search)}` }; }
  if (me.role !== "super_admin") return { go: NO_ACCESS };
  if (me.needsTotp) return { go: TWO_STEP };
  return { ok: true };
}

async function probeAgents() {
  try { await api.get("/api/console/agents"); agentsOk = true; } catch { agentsOk = false; }
  shell.setAgents(agentsOk, 0);
  if (agentsOk) api.get("/api/console/proposals").then((d) => { const l = Array.isArray(d) ? d : d?.proposals ?? []; shell.setAgents(true, l.filter((p) => p.status === "pending").length); }).catch(() => {});
}

const router = createRouter({
  routes: [...AUTH_ROUTES, ...APP_ROUTES], notFound: NOT_FOUND,
  async beforeRender(route, path) {
    for (const c of cleanups.splice(0)) { try { c(); } catch { /* ignore */ } }
    if (route.kind === "auth") { bare(); return true; }
    const s = await ensureSignedIn(path);
    if (!s.ok) { router.navigate(s.go, { replace: true }); return false; }
    if (!shell) {
      shell = buildShell(); root.textContent = ""; root.append(shell.root);
      offlineStop = watchOffline(shell.offlineSlot);
      await probeAgents();
    }
    if (route.agents && !agentsOk) { router.navigate(NO_ACCESS, { replace: true }); return false; }
    shell.reset();
    return true;
  },
  getCtx(route, base) {
    const common = { api, getRole: async () => { me = normalizeMe(await session.getRole()); return me; }, stepUp: stepupMod.stepUp, rerender: () => router.rerender() };
    if (route.kind === "auth") return { ...base, ...common, container: root };
    return {
      ...base, ...common, container: shell.page,
      alert: shell.alert, status: shell.status,
      setWaiting: (n) => shell.setAgents(agentsOk, n),
      mountInstall: (el, opts) => { cleanups.push(initInstallHint(el, window, opts)); },
      signOut: async (o) => { await session.signOut(o); me = null; router.navigate(LOGIN, { replace: true }); },
    };
  },
  afterRender(route, ctx, path) {
    document.title = route.title ? `${route.title} · News Pitch Desk` : "News Pitch Desk";
    if (route.kind === "app" && shell) shell.setCurrent(path);
    window.scrollTo(0, 0);
    queueMicrotask(() => {
      const el = (route.kind === "auth" ? root : shell?.page)?.querySelector("h1") || shell?.main;
      if (el) el.focus({ preventScroll: true });
    });
  },
});

watchInstallPrompt();
await session.initAuth();
await router.start();
registerSW().catch(() => {});

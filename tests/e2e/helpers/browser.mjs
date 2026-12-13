// Browser and context helpers. Always trace off.
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { CONTEXT_DEFAULTS, SUPABASE_URL, MOCK_BASE, APP_ORIGIN } from "../playwright.config.mjs";

const pw = createRequire(import.meta.url)("playwright");
export const { chromium, webkit, devices } = pw;

export function webkitAvailable() {
  try { return existsSync(webkit.executablePath()); } catch { return false; }
}

export async function launchChromium() {
  // headless, no tracing; uses the preinstalled browser
  return chromium.launch({ headless: true });
}

// profile: one entry of PROFILES. Returns a fresh isolated context.
export async function newContext(browser, profile = { device: "iPhone 15", colorScheme: "light" }, extra = {}) {
  const base = profile.device ? devices[profile.device] : { viewport: { width: 1280, height: 800 } };
  if (profile.device && !base) throw new Error(`unknown device ${profile.device}`);
  // Chromium cannot use isMobile+WebKit UA quirks identically, but the descriptor works for layout.
  return browser.newContext({ ...base, ...CONTEXT_DEFAULTS, colorScheme: profile.colorScheme, serviceWorkers: "allow", baseURL: APP_ORIGIN, ...extra });
}

// Forward browser calls to the real-looking SUPABASE_URL (matches the CSP) onto the mock "supabase" upstream.
// Safety net: ANY other *.supabase.co host (including the owner's real project host) is ABORTED, never contacted.
// Playwright runs the most recently registered matching route first, so the catch-all is registered first.
export const REAL_SUPABASE_HOST = "qdthkteregcxyclgqikl.supabase.co";
export const abortedSupabase = [];
export async function routeSupabase(pageOrContext, { mockBase = MOCK_BASE, supabaseUrl = SUPABASE_URL } = {}) {
  await pageOrContext.route(/^https:\/\/[a-z0-9-]+\.supabase\.co\//i, (route) => { abortedSupabase.push(new URL(route.request().url()).host); return route.abort("blockedbyclient"); });
  await pageOrContext.route(`${supabaseUrl}/**`, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const target = `${mockBase}/supabase${u.pathname}${u.search}`;
    if (req.method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers: corsHeaders(req) });
    }
    try {
      const resp = await route.fetch({ url: target, headers: stripHost(req.headers()) });
      await route.fulfill({ response: resp, headers: { ...resp.headers(), ...corsHeaders(req) } });
    } catch (err) {
      await route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "mock supabase unreachable" }) });
    }
  });
}
function stripHost(h) { const { host, origin, referer, ...rest } = h; return rest; }
function corsHeaders(req) {
  return {
    "access-control-allow-origin": req.headers().origin || "*",
    "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
    "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  };
}

export async function mockState(base = MOCK_BASE) { return (await fetch(`${base}/__state`)).json(); }
export async function resetMock(base = MOCK_BASE) { await fetch(`${base}/__reset`, { method: "POST" }); }

// Collect CSP violations and console errors so tests can assert none happened.
export function watchConsole(page) {
  const problems = [];
  page.on("console", (m) => { if (m.type() === "error" || /Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(String(e)));
  return problems;
}

// Shared e2e plumbing. Needs `npm run dev:mock` running (mock upstreams :9999 + netlify dev :8888).
// Run with --test-concurrency=1: all files share one mock server and its state.
import { describe, before, after, beforeEach } from "node:test";
import { rmSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { activeProfiles, APP_ORIGIN, MOCK_BASE } from "../playwright.config.mjs";
import { launchChromium, newContext, routeSupabase, signInAs, resetMock, mockState, watchConsole } from "./index.mjs";
import { STORIES, STORY_DETAIL, SENSITIVE_DETAIL, COMING_UP, DRAFT } from "./fixtures.mjs";

export { APP_ORIGIN, MOCK_BASE, mockState, resetMock };
export const MOCK_PASSWORD = "test-password-not-real";
export const TOTP = "123456";

// Local-dev Blobs (netlify functions:serve / netlify dev) persist between tests: sessions, AI-paused flag, monthly
// approve cap (10), proposals. Wipe the LOCAL emulation folder so every test starts clean. Guarded to that folder only.
const BLOBS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.netlify/blobs-serve/entries");
export function resetLocalBlobs() {
  if (!BLOBS.endsWith(path.join(".netlify", "blobs-serve", "entries"))) throw new Error("refusing to wipe unexpected path");
  if (existsSync(BLOBS)) rmSync(BLOBS, { recursive: true, force: true });
}

export async function requireApp() {
  for (const [name, url] of [["app", `${APP_ORIGIN}/`], ["mock", `${MOCK_BASE}/__state`]]) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(5000) }); if (!r.ok && name === "mock") throw new Error(String(r.status)); }
    catch (e) { throw new Error(`e2e needs ${name} at ${url}: start "npm run dev:mock" first (${e.message})`); }
  }
}
export async function post(path, body) { return fetch(`${MOCK_BASE}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }); }

// Opens a page. opts: {role, aal, signedIn=true, data=true (route fixtures for stories/coming-up/drafts)}
export async function openSession(browser, profile, opts = {}) {
  const { role = "super_admin", aal = "aal2", signedIn = true, data = true, extra = {} } = opts;
  const ctx = await newContext(browser, profile, extra);
  await routeSupabase(ctx);
  await ctx.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`)); });
  if (signedIn) await signInAs(ctx, { role, aal });
  const page = await ctx.newPage();
  const problems = watchConsole(page);
  const apiCalls = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.pathname.startsWith("/api/")) apiCalls.push(`${r.method()} ${u.pathname}`); });
  if (data) await routeData(ctx);
  return { ctx, page, problems, apiCalls, csp: () => page.evaluate(() => window.__csp ?? []) };
}

const j = (route, json, status = 200) => route.fulfill({ status, json, headers: { "cache-control": "no-store" } });
export async function routeData(ctx, { drafted = { n: 0 } } = {}) {
  await ctx.route("**/api/stories?*", (r) => j(r, STORIES));
  await ctx.route("**/api/stories/s-ports", (r) => j(r, STORY_DETAIL));
  await ctx.route("**/api/stories/s-fire", (r) => j(r, SENSITIVE_DETAIL));
  await ctx.route("**/api/coming-up", (r) => j(r, COMING_UP));
  await ctx.route("**/api/pitch-drafts", (r) => {
    drafted.n++;
    let body = {}; try { body = r.request().postDataJSON() ?? {}; } catch {}
    if (body.storyId === "s-fire") return j(r, { error: "Not for pitching" }, 409);
    return j(r, { jobId: "job-1" }, 202);
  });
  await ctx.route("**/api/jobs/job-1", (r) => j(r, { id: "job-1", status: "succeeded", result: DRAFT, error: null }));
  return drafted;
}

export async function signInWithForm(page, email = "super_admin@example.edu", password = MOCK_PASSWORD) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}

// describe once per active profile, sharing one browser; each test gets a clean mock.
export function forEachProfile(title, fn, { only } = {}) {
  for (const profile of activeProfiles().filter((p) => !only || only.includes(p.name))) {
    describe(`${title} [${profile.name}]`, () => {
      const holder = {};
      before(async () => { await requireApp(); holder.browser = await launchChromium(); });
      after(async () => { await holder.browser?.close(); });
      beforeEach(async () => { await resetMock(); resetLocalBlobs(); });
      fn({ profile, browser: () => holder.browser, open: (o) => openSession(holder.browser, profile, o) });
    });
  }
}

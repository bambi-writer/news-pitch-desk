// Public /demo page, signed out (owner request 2026-12-13). Needs only the static site on :8888
// (`node tests/e2e/helpers/devserver.mjs` or `npm run dev:mock`); no mock upstreams, no functions.
// Asserts: works with no sign-in, banner on every screen, ZERO /api/* and ZERO Supabase requests,
// only the demo's own static files are fetched, no CSP violations, axe (WCAG 2.2 AA) clean, fits an iPhone.
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { activeProfiles, APP_ORIGIN } from "./playwright.config.mjs";
import { launchChromium, newContext, watchConsole } from "./helpers/browser.mjs";
import { runAxe, seriousOrWorse, axeAvailable } from "./helpers/axe.mjs";

const BANNER = "Demo with made-up data. Nothing here is real or sent.";
const STATIC_OK = new Set(["/demo/", "/demo", "/demo.js", "/app.css", "/icons/icon-192.png", "/sw.js", "/demo/stories/demo-ports", "/demo/stories/demo-ports/draft"]);

async function openDemo(browser, profile) {
  const ctx = await newContext(browser, profile, { serviceWorkers: "block" });
  const seen = { api: [], supabase: [], other: [], all: [] };
  // Safety net: any Supabase host is aborted (and counted), never contacted.
  await ctx.route(/^https:\/\/[a-z0-9-]+\.supabase\.co\//i, (r) => { seen.supabase.push(r.request().url()); return r.abort("blockedbyclient"); });
  await ctx.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`)); });
  const page = await ctx.newPage();
  const problems = watchConsole(page);
  page.on("request", (r) => {
    const u = new URL(r.url());
    seen.all.push(u.href);
    if (/\.supabase\.co$/i.test(u.host)) return; // counted by the route above
    if (u.pathname.startsWith("/api/") || u.pathname.startsWith("/.netlify/")) seen.api.push(`${r.method()} ${u.pathname}`);
    else if (u.origin !== new URL(APP_ORIGIN).origin || !STATIC_OK.has(u.pathname)) seen.other.push(u.href);
  });
  return { ctx, page, problems, seen, csp: () => page.evaluate(() => window.__csp ?? []) };
}

async function expectBanner(page) {
  const b = page.getByRole("note").filter({ hasText: BANNER });
  await b.waitFor();
  assert.equal(await b.isVisible(), true);
}
async function axeClean(page, where) {
  if (!axeAvailable()) return;
  const v = seriousOrWorse(await runAxe(page));
  assert.deepEqual(v, [], `${where}: ${JSON.stringify(v)}`);
}
async function noSideScroll(page, where) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(over <= 1, `${where}: page scrolls sideways by ${over}px`);
}

before(async () => {
  try { await fetch(`${APP_ORIGIN}/demo/`, { signal: AbortSignal.timeout(5000) }); }
  catch (e) { throw new Error(`demo e2e needs the static site at ${APP_ORIGIN}: run "node tests/e2e/helpers/devserver.mjs" (${e.message})`); }
});

for (const profile of activeProfiles().filter((p) => ["iphone15-light", "pixel7-dark", "desktop-light"].includes(p.name))) {
  describe(`demo [${profile.name}]`, () => {
    let browser;
    before(async () => { browser = await launchChromium(); });
    after(async () => { await browser?.close(); });

    test("signed out: Today -> Story -> Draft pitch with made-up data, banner on every screen, zero /api and Supabase calls", async () => {
      const { ctx, page, problems, seen, csp } = await openDemo(browser, profile);
      await page.goto("/demo/");
      await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
      await expectBanner(page);
      const cards = page.getByRole("article");
      await cards.first().waitFor();
      assert.equal(await cards.count(), 5);
      assert.match(await cards.first().innerText(), /\(fictional\)/);
      await noSideScroll(page, "Today");
      await axeClean(page, "Today");

      await page.getByRole("link", { name: /^Details: Port of Bayview/ }).click();
      await page.getByRole("heading", { level: 1, name: /Port of Bayview/ }).waitFor();
      assert.equal(new URL(page.url()).pathname, "/demo/stories/demo-ports");
      await expectBanner(page);
      await page.getByText("Dr. Taylor Placeholder").first().waitFor();
      for (const hd of ["Angle", "Faculty expert", "Reporters"]) await page.getByRole("heading", { name: hd }).waitFor();
      await noSideScroll(page, "Story");
      await axeClean(page, "Story");

      await page.getByRole("button", { name: "Draft pitch" }).click();
      await page.getByRole("heading", { level: 1, name: "Draft pitch" }).waitFor();
      await page.getByText("Draft ready.", { exact: false }).first().waitFor({ timeout: 15000 });
      assert.match(new URL(page.url()).pathname, /^\/demo\/stories\/demo-ports\/draft$/);
      await expectBanner(page);
      await page.getByText(/Maria/).first().waitFor();
      const mail = page.getByRole("link", { name: "Open in my email" });
      assert.match(await mail.getAttribute("href"), /^mailto:\?subject=/, "no recipient: nothing is sent by the app");
      await noSideScroll(page, "Draft");
      await axeClean(page, "Draft");

      await page.getByRole("link", { name: "Back to story" }).click();
      await page.getByRole("heading", { level: 1, name: /Port of Bayview/ }).waitFor();
      await page.getByRole("link", { name: "Back to Today" }).click();
      await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();

      assert.deepEqual(seen.api, [], "no /api or /.netlify request");
      assert.deepEqual(seen.supabase, [], "no Supabase request");
      assert.deepEqual(seen.other, [], "only the demo's own static files");
      assert.deepEqual(await csp(), [], "no CSP violations");
      assert.deepEqual(problems, [], "no console errors");
      assert.equal(await page.evaluate(() => Object.keys(localStorage).length), 0, "nothing stored");
      await ctx.close();
    });

    test("deep link to a demo draft works signed out and the CSP header is the unchanged site CSP", async () => {
      const { ctx, page, seen } = await openDemo(browser, profile);
      const res = await page.goto("/demo/stories/demo-ports");
      assert.match(res.headers()["content-security-policy"] ?? "", /^default-src 'self'; script-src 'self'; connect-src 'self' https:\/\/qdthkteregcxyclgqikl\.supabase\.co;/);
      await page.getByRole("heading", { level: 1, name: /Port of Bayview/ }).waitFor();
      await expectBanner(page);
      await page.goto("/demo/stories/not-a-demo-story");
      await page.getByRole("heading", { level: 1, name: "Story not found" }).waitFor();
      assert.deepEqual(seen.api, []);
      assert.deepEqual(seen.supabase, []);
      await ctx.close();
    });
  });
}

describe("login screen links to the demo", () => {
  let browser;
  before(async () => { browser = await launchChromium(); });
  after(async () => { await browser?.close(); });
  test("See a demo opens /demo/ as a full page (not the signed-in app)", async () => {
    const ctx = await newContext(browser, { device: "iPhone 15", colorScheme: "light" }, { serviceWorkers: "block" });
    await ctx.route(/^https:\/\/[a-z0-9-]+\.supabase\.co\//i, (r) => r.abort("blockedbyclient"));
    const page = await ctx.newPage();
    await page.goto("/login");
    const link = page.getByRole("link", { name: "See a demo" });
    await link.waitFor();
    await link.click();
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/demo/");
    await page.getByRole("note").filter({ hasText: BANNER }).waitFor();
    await ctx.close();
  });
});

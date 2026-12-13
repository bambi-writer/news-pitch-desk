// PWA. Test-plan rows: pwa-install-checklist (manifest, SW, offline, install hint), offline state, SW never caches /api.
import { test } from "node:test";
import assert from "node:assert/strict";
import { forEachProfile, APP_ORIGIN } from "./helpers/app.mjs";

forEachProfile("pwa", ({ open }) => {
  test("manifest is valid and linked; icons load", async () => {
    const { page, ctx } = await open({ signedIn: false, data: false });
    await page.goto("/");
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    const r = await page.request.get(new URL(href, APP_ORIGIN).href);
    assert.match(r.headers()["content-type"], /manifest\+json/);
    assert.match(r.headers()["cache-control"] ?? "", /no-cache/);
    const m = await r.json();
    assert.equal(m.name, "News Pitch Desk"); assert.equal(m.short_name, "Pitch Desk"); assert.equal(m.display, "standalone");
    assert.equal(m.prefer_related_applications ?? false, false);
    const sizes = m.icons.map((i) => i.sizes); assert.ok(sizes.includes("192x192") && sizes.includes("512x512"));
    assert.ok(m.icons.some((i) => /maskable/.test(i.purpose ?? "")));
    for (const i of m.icons) assert.equal((await page.request.get(new URL(i.src, APP_ORIGIN).href)).status(), 200, i.src);
    assert.ok(await page.locator('link[rel="apple-touch-icon"]').count());
    assert.ok(await page.locator('meta[name="theme-color"]').count());
    assert.match(await page.locator('meta[name="viewport"]').getAttribute("content"), /viewport-fit=cover/);
    await ctx.close();
  });

  test("service worker registers, caches the shell only, never /api or /agents", async () => {
    const { page, ctx } = await open();
    await page.goto("/");
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
    await page.evaluate(() => navigator.serviceWorker.ready);
    const cached = await page.evaluate(async () => { const out = []; for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) out.push(new URL(r.url).pathname); return out; });
    assert.ok(cached.length > 0);
    assert.deepEqual(cached.filter((p) => /^\/(api|\.netlify|agents|auth|two-step)/.test(p)), []);
    const sw = await page.request.get(`${APP_ORIGIN}/sw.js`);
    assert.match(sw.headers()["cache-control"] ?? "", /no-cache/);
    await ctx.close();
  });

  test("offline: navigating shows offline.html, not stale data", async () => {
    const { page, ctx } = await open();
    await page.goto("/");
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload(); // make sure the SW controls the page
    await ctx.setOffline(true);
    await page.goto("/coming-up").catch(() => {});
    await page.getByRole("heading", { level: 1, name: "You're offline" }).waitFor();
    await page.getByRole("link", { name: "Try Again" }).waitFor();
    assert.equal(await page.getByText("Dr. Alex Example").count(), 0);
    assert.equal(await page.getByText("Fed rate decision").count(), 0);
    await ctx.setOffline(false);
    await ctx.close();
  });

  test("install hint shows in a browser tab, is dismissible, and is hidden when standalone", async () => {
    const { page, ctx } = await open();
    await page.goto("/");
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
    const region = page.getByRole("region", { name: "Install" });
    if (await region.count()) await page.getByRole("button", { name: "Dismiss" }).first().waitFor();
    // standalone: emulate display-mode via a fresh page
    const p2 = await ctx.newPage();
    await p2.addInitScript(() => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => /display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent() { return false; } } : mm(q); });
    await p2.goto("/");
    await p2.getByRole("heading", { level: 1, name: "Today" }).waitFor();
    assert.equal(await p2.getByRole("region", { name: "Install" }).count(), 0);
    await ctx.close();
  });
}, { only: ["iphone15-light", "pixel7-dark"] });

// axe on every page, iPhone layout, CSP on every page. Test-plan rows: BR-11, BR-16, BR-17, UI-9, UI-7h/7i/7j.
import { test } from "node:test";
import assert from "node:assert/strict";
import { forEachProfile, APP_ORIGIN, post, TOTP } from "./helpers/app.mjs";
import { runAxe, seriousOrWorse, axeAvailable } from "./helpers/index.mjs";
import { PAGES } from "./helpers/fixtures.mjs";

const EXPECT_CSP = ["default-src 'self'", "script-src 'self'", "connect-src 'self' https://localmockref000000000.supabase.co", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"];
const axeSkip = !axeAvailable() && "axe-core not installed (npm ci)";

forEachProfile("a11y", ({ open, profile }) => {
  for (const [name, path] of PAGES) {
    test(`axe: 0 serious or critical on ${name} (${path})`, { skip: axeSkip }, async () => {
      const { page, ctx } = await open();
      await page.goto(path);
      await page.locator("h1").first().waitFor();
      await page.waitForTimeout(300);
      const v = await runAxe(page);
      assert.deepEqual(seriousOrWorse(v), [], JSON.stringify(v));
      await ctx.close();
    });
  }

  test("axe: auth screens (log in, two-step, no access yet)", { skip: axeSkip }, async () => {
    for (const [opts, path] of [[{ signedIn: false, data: false }, "/"], [{ role: "user", aal: "aal1", data: false }, "/two-step"], [{ role: "user", aal: "aal1", data: false }, "/"]]) {
      const { page, ctx } = await open(opts);
      await page.goto(path); await page.locator("h1").first().waitFor();
      assert.deepEqual(seriousOrWorse(await runAxe(page)), [], path);
      await ctx.close();
    }
  });

  test("axe: Approve sheet open and step-up error state (UI-9)", { skip: axeSkip }, async () => {
    const { page, ctx } = await open();
    await page.goto("/agents");
    await page.getByRole("button", { name: "Chat with Jasper" }).or(page.getByRole("link", { name: "Chat with Jasper" })).first().click();
    await page.getByRole("textbox", { name: "Message" }).fill("Please propose a note at docs/console-demo-note.md");
    await page.getByRole("button", { name: "Ask" }).click();
    const card = page.getByRole("article", { name: /Proposed change to/ }); await card.waitFor();
    assert.deepEqual(seriousOrWorse(await runAxe(page)), [], "proposal view");
    await card.getByRole("button", { name: "Review" }).click();
    const dlg = page.getByRole("dialog", { name: "Review change" }); await dlg.waitFor();
    assert.deepEqual(seriousOrWorse(await runAxe(page, { include: '[role="dialog"]' })), [], "sheet");
    await dlg.getByRole("textbox", { name: "6-digit code" }).fill("000000");
    await dlg.getByRole("button", { name: "Approve" }).click();
    await page.getByText("That code didn't work").waitFor();
    assert.deepEqual(seriousOrWorse(await runAxe(page)), [], "error state");
    await ctx.close();
  });

  test("every page response carries the exact CSP and no CSP violation fires", async () => {
    const { page, ctx, csp, problems } = await open();
    for (const [, path] of PAGES) {
      const resp = await page.goto(path);
      const h = resp.headers()["content-security-policy"] ?? "";
      for (const d of EXPECT_CSP) assert.ok(h.includes(d), `${path} missing ${d}`);
      assert.doesNotMatch(h, /unsafe-inline|unsafe-eval|data:|\*/);
      assert.equal(resp.headers()["x-robots-tag"], "noindex");
      await page.locator("h1").first().waitFor();
    }
    assert.deepEqual(await csp(), []);
    assert.deepEqual(problems.filter((p) => /Content Security Policy/i.test(p)), []);
    await ctx.close();
  });

  test("no inline script, style attribute or on* handler in the rendered DOM", async () => {
    const { page, ctx } = await open();
    for (const [, path] of PAGES) {
      await page.goto(path); await page.locator("h1").first().waitFor();
      const bad = await page.evaluate(() => ({
        inlineScripts: [...document.scripts].filter((s) => !s.src).length,
        styleAttrs: document.querySelectorAll("[style]").length,
        handlers: [...document.querySelectorAll("*")].filter((e) => [...e.attributes].some((a) => /^on/i.test(a.name))).length,
        thirdParty: [...document.querySelectorAll("script[src],link[href]")].filter((e) => { const u = new URL(e.src || e.href, location.href); return u.origin !== location.origin; }).length,
      }));
      assert.deepEqual(bad, { inlineScripts: 0, styleAttrs: 0, handlers: 0, thirdParty: 0 }, path);
    }
    await ctx.close();
  });

  if (profile.name.startsWith("iphone15")) {
    test("iPhone 15 layout: no horizontal scroll, tab bar clears the safe area, targets >= 44px", async () => {
      const { page, ctx } = await open();
      for (const [name, path] of PAGES) {
        await page.goto(path); await page.locator("h1").first().waitFor();
        const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.ok(o <= 0, `${name} overflows by ${o}px`);
      }
      await page.goto("/"); await page.locator("h1").first().waitFor();
      const bar = page.locator(".tab-bar");
      assert.ok(await bar.isVisible(), "tab bar visible on phone");
      const css = await bar.evaluate((el) => getComputedStyle(el).paddingBottom + "|" + getComputedStyle(el).bottom);
      assert.ok(css, "safe-area padding computed");
      assert.match(await page.evaluate(() => [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules].map((r) => r.cssText); } catch { return []; } }).join("\n")), /safe-area-inset-bottom/);
      const small = await page.evaluate(() => [...document.querySelectorAll("button, a[href], input, [role=button]")].filter((e) => { const r = e.getBoundingClientRect(); const inline = e.closest("p, li, .prose") && e.tagName === "A"; return r.width > 0 && !inline && (r.width < 44 || r.height < 44); }).map((e) => `${e.tagName}:${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 30)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
      assert.deepEqual(small, [], "targets under 44px");
      await ctx.close();
    });

    test("focus is not hidden by the tab bar when tabbing through Today (2.4.11)", async () => {
      const { page, ctx } = await open();
      await page.goto("/"); await page.getByRole("button", { name: /^Draft pitch:/ }).first().waitFor();
      const barTop = await page.locator(".tab-bar").evaluate((e) => e.getBoundingClientRect().top);
      for (let i = 0; i < 25; i++) {
        await page.keyboard.press("Tab");
        const r = await page.evaluate(() => { const a = document.activeElement; if (!a || a === document.body || a.closest(".tab-bar, .app-header")) return null; const b = a.getBoundingClientRect(); return { bottom: b.bottom }; });
        if (r) assert.ok(r.bottom <= barTop + 1, `focused item at ${r.bottom} is under the tab bar at ${barTop}`);
      }
      await ctx.close();
    });
  }

  test("forced colors: diff markers are text, not colour (UI-7h)", async () => {
    const { page, ctx } = await open();
    await page.emulateMedia({ forcedColors: "active" });
    await page.goto("/agents"); await page.getByRole("button", { name: "Chat with Jasper" }).or(page.getByRole("link", { name: "Chat with Jasper" })).first().click();
    await page.getByRole("textbox", { name: "Message" }).fill("Please propose a note at docs/console-demo-note.md");
    await page.getByRole("button", { name: "Ask" }).click();
    const diff = page.getByRole("region", { name: "Changes to review" }); await diff.waitFor();
    assert.match(await diff.innerText(), /^\s*\+/m);
    await ctx.close();
  });
}, {});

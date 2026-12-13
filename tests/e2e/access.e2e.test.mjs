// Roles. Test-plan rows: BR-6, BR-7, BR-8, BR-18, BR-20; LOG (no tokens in URL).
import { test } from "node:test";
import assert from "node:assert/strict";
import { forEachProfile, APP_ORIGIN } from "./helpers/app.mjs";

const DATA = /^(GET|POST) \/api\/(stories|coming-up|console|experts|reporters|pitch-drafts|jobs)/;

forEachProfile("access", ({ open }) => {
  test("role user sees No access yet, no Agents item, and makes zero data requests (BR-6)", async () => {
    const { page, ctx, apiCalls } = await open({ role: "user", aal: "aal1", data: false });
    await page.goto("/");
    await page.getByRole("heading", { level: 1, name: "No access yet" }).waitFor();
    assert.equal(await page.getByRole("link", { name: /^Agents/ }).count(), 0);
    assert.equal(await page.getByRole("navigation", { name: "Main" }).count(), 0);
    assert.deepEqual(apiCalls.filter((c) => DATA.test(c)), []);
    await ctx.close();
  });

  test("role user typing /agents or /more still sees No access yet, no flash of owner content (BR-7)", async () => {
    for (const path of ["/agents", "/more", "/coming-up"]) {
      const { page, ctx, apiCalls } = await open({ role: "user", aal: "aal1", data: false });
      await page.goto(path);
      await page.getByRole("heading", { level: 1, name: "No access yet" }).waitFor();
      assert.equal(await page.getByRole("heading", { level: 1, name: "Agents" }).count(), 0);
      assert.deepEqual(apiCalls.filter((c) => DATA.test(c)), []);
      await ctx.close();
    }
  });

  test("the API itself refuses a user token on every data endpoint with no data (403)", async () => {
    const { page, ctx } = await open({ role: "user", aal: "aal1", data: false });
    await page.goto("/");
    const token = await page.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.endsWith("-auth-token")); return JSON.parse(localStorage.getItem(k)).access_token; });
    for (const [m, p] of [["GET", "/api/stories?view=today"], ["GET", "/api/coming-up"], ["GET", "/api/console/agents"], ["GET", "/api/console/proposals"], ["GET", "/api/console/history"], ["POST", "/api/pitch-drafts"], ["POST", "/api/experts/import"], ["POST", "/api/reporters/import"]]) {
      const r = await fetch(`${APP_ORIGIN}${p}`, { method: m, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", origin: APP_ORIGIN, "sec-fetch-site": "same-origin" }, body: m === "POST" ? "{}" : undefined });
      assert.equal(r.status, 403, `${m} ${p}`);
      assert.doesNotMatch(await r.text(), /title|expert|proposal|"id"/i);
    }
    await ctx.close();
  });

  test("no token at all gives 401 on every endpoint", async () => {
    for (const p of ["/api/me", "/api/stories?view=today", "/api/console/agents"]) {
      const r = await fetch(`${APP_ORIGIN}${p}`);
      assert.equal(r.status, 401, p);
    }
  });

  test("super_admin at aal1 is sent to the two-step screens and makes no data request (BR-20)", async () => {
    const { page, ctx, apiCalls } = await open({ role: "super_admin", aal: "aal1", data: false });
    await page.goto("/");
    await page.getByText(/two-step login|6-digit code/i).first().waitFor();
    assert.deepEqual(apiCalls.filter((c) => DATA.test(c)), []);
    await ctx.close();
  });

  test("role dropped to 403 mid-session returns the app to No access yet, no retry loop (BR-8)", async () => {
    const { page, ctx, apiCalls } = await open();
    await page.goto("/");
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
    await ctx.route("**/api/**", (r) => r.fulfill({ status: 403, json: { error: "No access", code: "no_access" } }));
    await page.reload();
    // /api/me itself is refused too, so the spec's fail-closed state "Can't check your access" is also acceptable
    await page.getByRole("heading", { level: 1, name: /No access yet|Can't check your access/ }).waitFor();
    assert.equal(await page.getByRole("heading", { level: 1, name: "Today" }).count(), 0, "no owner content");
    const n = apiCalls.length; await page.waitForTimeout(1500);
    assert.ok(apiCalls.length - n <= 2, "no retry loop");
    await ctx.close();
  });

  test("the console bundle is not requested for a user role (BR-18)", async () => {
    const { page, ctx } = await open({ role: "user", aal: "aal1", data: false });
    const files = []; page.on("request", (r) => files.push(new URL(r.url()).pathname));
    await page.goto("/");
    await page.getByRole("heading", { level: 1, name: "No access yet" }).waitFor();
    assert.deepEqual(files.filter((f) => /console|agents/i.test(f) && !f.startsWith("/api/")), []);
    await ctx.close();
  });
});

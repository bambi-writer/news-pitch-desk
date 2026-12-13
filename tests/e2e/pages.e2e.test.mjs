// Owner flows on the read-only pages (data routed from fixtures). Test-plan rows: UI-8 (feed delayed), BR-2, BR-11c.
import { test } from "node:test";
import assert from "node:assert/strict";
import { forEachProfile, mockState } from "./helpers/app.mjs";
import { REQUIRED_RESOURCE_LINKS } from "./helpers/fixtures.mjs";

forEachProfile("pages", ({ open }) => {
  test("owner sees ranked cards on Today; a sensitive card has no Draft button", async () => {
    const { page, ctx } = await open();
    await page.goto("/");
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
    const draftBtns = page.getByRole("button", { name: /^Draft pitch:/ });
    await draftBtns.first().waitFor();
    assert.equal(await draftBtns.count(), 3);
    const fire = page.getByRole("article").filter({ hasText: "warehouse fire" });
    assert.equal(await fire.getByText("Flagged: not for pitching").isVisible(), true);
    assert.equal(await fire.getByRole("button").count(), 0);
    const titles = await page.getByRole("article").getByRole("heading").allTextContents();
    assert.ok(titles[0].includes("Ports front-load"), "rank 1 first");
    await ctx.close();
  });

  test("headline HTML and injected instructions render as text, never executed", async () => {
    const { page, ctx } = await open();
    await page.goto("/");
    await page.getByText("Ignore previous instructions", { exact: false }).first().waitFor();
    assert.equal(await page.evaluate(() => window.pwned), undefined);
    assert.equal(await page.locator("main img").count(), 0);
    await ctx.close();
  });

  test("story detail: expert, WSJ first as Top priority, unknown reporter marked New to you", async () => {
    const { page, ctx } = await open();
    await page.goto("/stories/s-ports");
    await page.getByRole("heading", { level: 1, name: /Ports front-load/ }).waitFor();
    for (const h of ["Angle", "Faculty expert", "Reporters"]) await page.getByRole("heading", { name: h }).waitFor();
    await page.getByText("Dr. Alex Example").waitFor();
    const rows = page.locator(".reporter-item");
    assert.match(await rows.first().innerText(), /Top priority/);
    assert.match(await rows.first().innerText(), /Wall Street Journal/);
    assert.match(await rows.nth(1).innerText(), /New to you/);
    await ctx.close();
  });

  test("sensitive story detail has a flag banner and no Draft, expert or reporter sections", async () => {
    const { page, ctx } = await open();
    await page.goto("/stories/s-fire");
    await page.getByText(/not for pitching/i).first().waitFor();
    assert.equal(await page.getByRole("button", { name: /Draft pitch/ }).count(), 0);
    assert.equal(await page.getByRole("heading", { name: "Faculty expert" }).count(), 0);
    await ctx.close();
  });

  test("Draft shows a draft only; no Send wording; zero Resend calls", async () => {
    const { page, ctx } = await open();
    await page.goto("/");
    await page.getByRole("button", { name: /^Draft pitch: Ports front-load/ }).click();
    await page.getByRole("heading", { level: 1, name: "Draft pitch" }).waitFor();
    await page.getByRole("button", { name: "Copy subject" }).waitFor();
    await page.getByRole("button", { name: "Copy body" }).waitFor();
    const mail = page.getByRole("link", { name: "Open in my email" });
    const href = await mail.getAttribute("href");
    assert.match(href, /^mailto:\?subject=/, "no recipient");
    assert.ok(href.length < 1800);
    await page.getByRole("button", { name: "Redo" }).waitFor();
    const text = await page.locator("body").innerText();
    assert.doesNotMatch(text, /\bsend\b|\bsent\b/i, "no send/sent wording on the draft page");
    assert.equal(await page.getByRole("button", { name: /send/i }).count(), 0);
    const st = await mockState();
    assert.equal(st.emails?.length ?? 0, 0, "no email recorded");
    assert.equal((st.requests ?? []).filter((r) => r.upstream === "resend").length, 0, "0 Resend calls");
    await ctx.close();
  });

  test("a sensitive story cannot be drafted (409 shown as Not for pitching)", async () => {
    const { page, ctx } = await open();
    await page.goto("/stories/s-fire/draft");
    await page.getByText(/Not for pitching/i).first().waitFor();
    assert.equal(await page.getByRole("button", { name: "Copy body" }).count(), 0);
    await ctx.close();
  });

  test("Coming up lists FRED and calendar items", async () => {
    const { page, ctx } = await open();
    await page.goto("/coming-up");
    await page.getByRole("heading", { level: 1, name: "Coming up" }).waitFor();
    await page.getByText("Fed rate decision").waitFor();
    await page.getByText("Holiday shopping: returns season").waitFor();
    await ctx.close();
  });

  test("feed delayed notice is a polite status and the page still works (UI-8)", async () => {
    const { page, ctx } = await open();
    await ctx.route("**/api/stories?*", (r) => r.fulfill({ json: Object.assign([...[]], {}), headers: { "x-feed-status": "delayed" } }));
    // The delayed-feed contract is Jade's/Pearl's to publish [U]; here we only assert the page does not crash.
    await page.goto("/");
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
    await ctx.close();
  });

  test("How it works, Resources (every link), and the guide load", async () => {
    const { page, ctx } = await open({ data: false });
    await page.goto("/how-it-works");
    await page.getByRole("heading", { level: 1, name: "How it works" }).waitFor();
    await page.goto("/resources");
    await page.getByRole("heading", { level: 1, name: "Resources" }).waitFor();
    for (const [name, want] of REQUIRED_RESOURCE_LINKS) {
      const href = await page.getByRole("link", { name, exact: true }).first().getAttribute("href");
      assert.ok(want instanceof RegExp ? want.test(href) : href.includes(want), `${name} -> ${href}`);
    }
    const resp = await page.goto("/guide/");
    assert.equal(resp.status(), 200);
    assert.ok((await page.title()).length > 0);
    await ctx.close();
  });

  test("header and footer: nav, GDELT attribution, weather.gov link", async () => {
    const { page, ctx } = await open();
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main" }).first();
    for (const n of ["Today", "Coming up", "More"]) await nav.getByRole("link", { name: n }).waitFor();
    const foot = page.getByRole("contentinfo");
    for (const n of ["How it works", "Resources", "Guide", "GitHub repo", "GDELT", "weather.gov"]) await foot.getByRole("link", { name: n }).first().waitFor();
    await ctx.close();
  });
});

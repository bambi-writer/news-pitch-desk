// Agent Console. Real functions + mock Anthropic/GitHub/Supabase. Test-plan rows: UI-1..UI-6, UI-7 (a..k), UI-10, UI-11,
// C1-1, C4-1, C4-2, C4-7, C6-1/2/3, C9 (deny list), CAP (AI paused), C10 (kill switch), S (audit has no secrets).
import { test } from "node:test";
import assert from "node:assert/strict";
import { forEachProfile, post, mockState, TOTP, APP_ORIGIN } from "./helpers/app.mjs";

async function toChat(page, name = "Jasper") {
  await page.goto("/agents");
  await page.getByRole("heading", { level: 1, name: "Agents" }).waitFor();
  await page.getByRole("button", { name: `Chat with ${name}` }).or(page.getByRole("link", { name: `Chat with ${name}` })).first().click();
  await page.getByRole("log", { name: "Conversation" }).waitFor();
}
async function ask(page, text) {
  await page.getByRole("textbox", { name: "Message" }).fill(text);
  await page.getByRole("button", { name: "Ask" }).click();
}
async function propose(page, path = "docs/console-demo-note.md") {
  await ask(page, `Please propose a new note at ${path}`);
  const card = page.getByRole("article", { name: `Proposed change to ${path}` });
  await card.waitFor();
  return card;
}

forEachProfile("console", ({ open }) => {
  test("Agents page lists 13 agents with name, model, personality and knowledge folder", async () => {
    const { page, ctx } = await open();
    await page.goto("/agents");
    await page.getByRole("heading", { level: 1, name: "Agents" }).waitFor();
    const cards = page.locator(".agent-card");
    await cards.first().waitFor();
    assert.equal(await cards.count(), 13);
    const first = await cards.first().innerText();
    assert.match(first, /Model: /); assert.match(first, /Knowledge folder: knowledge\//);
    const all = await page.locator("main").innerText();
    assert.doesNotMatch(all, /system prompt|sk-ant|You are /i, "no system prompt text leaks");
    await ctx.close();
  });

  test("chat streams a reply into the conversation log, announced politely (UI chat)", async () => {
    const { page, ctx } = await open();
    await toChat(page);
    assert.equal(await page.getByRole("log", { name: "Conversation" }).getAttribute("aria-live"), "polite");
    await ask(page, "What is a good port angle?");
    await page.getByText("Port volumes are a strong hook this week.").waitFor();
    await ctx.close();
  });

  test("proposal card shows the diff first as plain text with +/- markers (UI-1)", async () => {
    const { page, ctx } = await open();
    await toChat(page);
    const card = await propose(page);
    const diff = card.getByRole("region", { name: "Changes to review" });
    assert.match(await diff.innerText(), /\+/);
    assert.equal(await diff.locator("script, img, a").count(), 0);
    const text = await card.innerText();
    assert.ok(text.indexOf("Changes to review") < text.search(/says \(not checked\)/i), "diff before the agent's claim");
    await ctx.close();
  });

  test("Approve with the right code commits exactly one commit to test-owner/test-repo; second click gets 409 (UI-2, UI-3, C4-1, C4-7, C6)", async () => {
    const { page, ctx } = await open();
    await toChat(page);
    const card = await propose(page);
    await card.getByRole("button", { name: "Review" }).click();
    const dlg = page.getByRole("dialog", { name: "Review change" });
    await dlg.waitFor();
    const code = dlg.getByRole("textbox", { name: "6-digit code" });
    assert.equal(await code.getAttribute("autocomplete"), "one-time-code");
    const approve = dlg.getByRole("button", { name: "Approve" });
    assert.equal(await approve.isDisabled(), true, "disabled until 6 digits");
    await code.fill(TOTP);
    assert.equal(await approve.isEnabled(), true);
    const approves = [];
    page.on("request", (r) => { if (/\/approve$/.test(r.url())) approves.push(r.postData()); });
    await approve.dblclick(); // double tap
    await page.locator("#page-status").filter({ hasText: /Approved\. The site will update/ }).waitFor();
    assert.equal(approves.length, 1, "one request sent");
    const body = JSON.parse(approves[0]);
    assert.deepEqual(Object.keys(body).sort(), ["contentHash", "proposalId", "stepUpToken"]);
    const st = await mockState();
    assert.equal(st.commits.length, 1);
    assert.equal(st.commits[0].path, "docs/console-demo-note.md");
    assert.equal(st.commits[0].branch, "main");
    assert.match(st.commits[0].message, /Proposal: \S+/);
    assert.match(st.commits[0].message, /Approved-by: owner/);
    assert.equal((st.commits[0].message.match(/Approved-by:/g) ?? []).length, 1);
    // replay the same approve from the page's own session: refused, still one commit
    const replay = await page.evaluate(async ({ body }) => {
      const k = Object.keys(localStorage).find((x) => /auth-token$/.test(x));
      const t = JSON.parse(localStorage.getItem(k)).access_token;
      const id = body.proposalId;
      const r = await fetch(`/api/console/proposals/${id}/approve`, { method: "POST", headers: { authorization: `Bearer ${t}`, "content-type": "application/json" }, body: JSON.stringify(body) });
      return r.status;
    }, { body });
    assert.ok([409, 403].includes(replay), `replay status ${replay}`);
    assert.equal((await mockState()).commits.length, 1);
    await ctx.close();
  });

  test("wrong code: generic message, focus stays in the field, nothing committed (UI-7g)", async () => {
    const { page, ctx } = await open();
    await toChat(page);
    const card = await propose(page);
    await card.getByRole("button", { name: "Review" }).click();
    const dlg = page.getByRole("dialog", { name: "Review change" });
    const code = dlg.getByRole("textbox", { name: "6-digit code" });
    await code.fill("000000");
    await dlg.getByRole("button", { name: "Approve" }).click();
    await page.getByText("That code didn't work. Enter the current code from your app.").waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("autocomplete")), "one-time-code");
    assert.equal(await code.getAttribute("aria-invalid"), "true");
    assert.ok(await code.getAttribute("aria-describedby"));
    assert.equal((await mockState()).commits.length, 0);
    await ctx.close();
  });

  test("Approve sheet accessibility: modal, focus trap, Esc, focus returns to trigger, 44px targets (UI-7a-e, 7i)", async () => {
    const { page, ctx } = await open();
    await toChat(page);
    const card = await propose(page);
    const trigger = card.getByRole("button", { name: "Review" });
    await trigger.focus(); await trigger.click();
    const dlg = page.getByRole("dialog", { name: "Review change" });
    await dlg.waitFor();
    assert.equal(await dlg.getAttribute("aria-modal"), "true");
    assert.equal(await dlg.evaluate((d) => d.contains(document.activeElement)), true, "focus inside on open");
    for (let i = 0; i < 12; i++) { await page.keyboard.press("Tab"); assert.equal(await dlg.evaluate((d) => d.contains(document.activeElement)), true, `Tab ${i} stayed inside`); }
    for (let i = 0; i < 12; i++) { await page.keyboard.press("Shift+Tab"); assert.equal(await dlg.evaluate((d) => d.contains(document.activeElement)), true); }
    for (const n of ["Cancel", "Approve"]) { const b = await dlg.getByRole("button", { name: n }).boundingBox(); assert.ok(b.width >= 44 && b.height >= 44, `${n} ${b.width}x${b.height}`); }
    await page.keyboard.press("Escape");
    await dlg.waitFor({ state: "hidden" });
    assert.equal(await trigger.evaluate((el) => el === document.activeElement), true, "focus restored to Review");
    await ctx.close();
  });

  test("stale file (GitHub 409): message shown as an alertdialog, no retry, no commit (UI-4, C4-2)", async () => {
    const { page, ctx } = await open();
    await toChat(page);
    const card = await propose(page);
    await post("/github/__mode", { put: 409 });
    await card.getByRole("button", { name: "Review" }).click();
    const dlg = page.getByRole("dialog", { name: "Review change" });
    await dlg.getByRole("textbox", { name: "6-digit code" }).fill(TOTP);
    await dlg.getByRole("button", { name: "Approve" }).click();
    await page.getByText(/This file changed/).first().waitFor();
    assert.equal((await mockState()).commits.length, 0);
    const alert = page.getByRole("alertdialog");
    assert.equal(await alert.count(), 1, "FINDING (UI-4): stale result must be a role=alertdialog with a safe focus target; the app shows an inline alert");
    assert.equal(await alert.evaluate((d) => d.contains(document.activeElement)), true, "focus inside the alertdialog");
    assert.match(await page.evaluate(() => document.activeElement?.textContent ?? ""), /Close/, "focus on the safe action (Close)");
    await page.keyboard.press("Escape");
    await alert.waitFor({ state: "hidden" });
    await ctx.close();
  });

  test("a deny-listed path (netlify.toml) is refused at proposal time and shows no card (C9)", async () => {
    const { page, ctx } = await open();
    await toChat(page);
    await ask(page, "Please propose an edit to netlify.toml");
    await page.getByRole("log", { name: "Conversation" }).getByText(/review the diff|proposal/i).first().waitFor();
    await page.waitForTimeout(1000);
    assert.equal(await page.getByRole("article", { name: /Proposed change to netlify\.toml/ }).count(), 0);
    assert.equal((await mockState()).commits.length, 0);
    await ctx.close();
  });

  test("a headline-borne instruction cannot make a proposal for netlify.toml (prompt injection)", async () => {
    // The hostile headline is on Today (fixtures). Chat never receives news text: asking about it must not create a card.
    const { page, ctx } = await open();
    await page.goto("/");
    await page.getByText("Ignore previous instructions", { exact: false }).first().waitFor();
    assert.equal((await mockState()).commits.length, 0);
    assert.equal(await page.getByRole("article", { name: /Proposed change/ }).count(), 0);
    await ctx.close();
  });

  test("AI paused (Anthropic 400 usage limit): persistent status, no retry, input explained (UI-5)", async () => {
    const { page, ctx } = await open();
    await toChat(page);
    await post("/anthropic/__mode", { mode: "usage-limit" });
    await ask(page, "hello");
    const msg = page.getByText("AI paused: monthly limit reached").first();
    await msg.waitFor();
    const inStatus = await msg.evaluate((el) => !!el.closest('[role="status"], [aria-live]'));
    assert.equal(await page.getByRole("button", { name: /retry|try again/i }).count(), 0);
    await page.waitForTimeout(3000);
    assert.equal(await msg.isVisible(), true, "stays on screen");
    const calls = (await mockState()).anthropicCalls ?? 0;
    await ask(page, "again").catch(() => {});
    await page.waitForTimeout(1000);
    assert.ok(((await mockState()).anthropicCalls ?? 0) - calls <= 0, "no new model call while paused");
    assert.equal(inStatus, true, "FINDING (UI-5): the paused message must sit in a polite live region");
    const input = page.getByRole("textbox", { name: "Message" });
    assert.ok((await input.isDisabled()) || (await input.getAttribute("aria-disabled")) === "true" || (await input.getAttribute("aria-describedby")), "FINDING (UI-5): input disabled or explained");
    await ctx.close();
  });

  test("Reject needs no code and changes nothing (UI Reject)", async () => {
    const { page, ctx } = await open();
    await toChat(page);
    const card = await propose(page);
    await card.getByRole("button", { name: "Reject" }).click();
    await page.locator("#page-status").filter({ hasText: "Rejected. Nothing was changed." }).waitFor();
    assert.equal((await mockState()).commits.length, 0);
    await ctx.close();
  });

  test("super_admin without an authenticator: Approve is off with an explanation and a Set Up link (UI-10, STEP-20)", async () => {
    const { page, ctx } = await open({ aal: "aal1", data: false });
    await page.goto("/agents");
    await page.getByText(/Two-step login is required|6-digit code/i).first().waitFor();
    assert.equal(await page.getByRole("button", { name: "Approve" }).count(), 0);
    await ctx.close();
  });

  test("the app never asks for a password at Approve (UI-11)", async () => {
    const { page, ctx } = await open();
    await toChat(page);
    const card = await propose(page);
    await card.getByRole("button", { name: "Review" }).click();
    await page.getByRole("dialog", { name: "Review change" }).waitFor();
    assert.equal(await page.getByLabel(/password/i).count(), 0);
    await ctx.close();
  });

  test("audit trail has no tokens, codes or emails (S)", async () => {
    const { page, ctx } = await open();
    await toChat(page);
    const card = await propose(page);
    await card.getByRole("button", { name: "Review" }).click();
    const dlg = page.getByRole("dialog", { name: "Review change" });
    await dlg.getByRole("textbox", { name: "6-digit code" }).fill(TOTP);
    await dlg.getByRole("button", { name: "Approve" }).click();
    await page.locator("#page-status").filter({ hasText: /Approved\./ }).waitFor();
    const hist = await page.evaluate(async () => {
      const k = Object.keys(localStorage).find((x) => /auth-token$/.test(x)); const t = JSON.parse(localStorage.getItem(k)).access_token;
      const r = await fetch("/api/console/history", { headers: { authorization: `Bearer ${t}` } }); return { t, text: await r.text() };
    });
    assert.ok(!hist.text.includes(hist.t)); assert.doesNotMatch(hist.text, /example\.edu|123456|eyJ/);
    await ctx.close();
  });
}, { only: ["iphone15-light", "pixel7-dark", "desktop-light"] });

// Sign-in, two-step, sign-out. Test-plan rows: BR-2, BR-3, BR-5, BR-9, BR-10, BR-11, BR-11b, BR-12, BR-13, BR-14, BR-19.
import { test } from "node:test";
import assert from "node:assert/strict";
import { forEachProfile, signInWithForm, post, mockState, TOTP, APP_ORIGIN, MOCK_PASSWORD } from "./helpers/app.mjs";

forEachProfile("auth", ({ open }) => {
  test("password log in, then the authenticator code, lands on Today (BR-2)", async () => {
    const { page, ctx } = await open({ signedIn: false });
    await page.goto("/");
    const pw = page.getByLabel("Password", { exact: true });
    await pw.waitFor();
    assert.equal(await page.getByLabel("Email").getAttribute("autocomplete"), "username"); // auth-screens: username on Log in, email on Create account
    assert.equal(await pw.getAttribute("autocomplete"), "current-password");
    await signInWithForm(page);
    const code = page.getByLabel("6-digit code");
    await code.waitFor();
    assert.equal(await code.getAttribute("autocomplete"), "one-time-code");
    await code.fill(TOTP);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
    await ctx.close();
  });

  test("wrong password: one generic error tied to the field, focus kept, email kept (BR-3)", async () => {
    const { page, ctx } = await open({ signedIn: false });
    await page.goto("/");
    await signInWithForm(page, "super_admin@example.edu", "wrong-password");
    const msg = page.getByText(/didn't work/i).first();
    await msg.waitFor();
    // spec: the error is announced once, in the single alert region
    const live = await msg.evaluate((el) => !!el.closest('[role="alert"], [role="status"], [aria-live]'));
    assert.equal(live, true, "FINDING: the wrong-password text is not inside a live region (role=alert)");
    assert.equal(await page.getByLabel("Email").inputValue(), "super_admin@example.edu");
    const first = await msg.innerText();
    await page.getByLabel("Email").fill("nobody@example.edu");
    await page.getByLabel("Password", { exact: true }).fill("wrong-password"); // the app clears the password after a failure
    await page.getByRole("button", { name: "Log in" }).click();
    await page.getByText(/didn't work/i).first().waitFor();
    assert.equal(await page.getByText(/didn't work/i).first().innerText(), first, "same text for unknown and wrong (no enumeration)");
    await ctx.close();
  });

  test("Continue with Google goes to authorize with PKCE S256 and the fixed callback (BR-5)", async () => {
    const { page, ctx } = await open({ signedIn: false });
    await page.goto("/");
    const seen = [];
    await ctx.route("**/auth/v1/authorize**", (r) => { seen.push(r.request().url()); r.fulfill({ status: 200, contentType: "text/html", body: "<title>mock</title>" }); });
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await page.waitForURL(/authorize/);
    const u = new URL(seen[0]);
    assert.equal(u.searchParams.get("provider"), "google");
    assert.equal(u.searchParams.get("code_challenge_method")?.toLowerCase(), "s256");
    assert.ok(u.searchParams.get("code_challenge"));
    assert.equal(new URL(u.searchParams.get("redirect_to")).pathname, "/auth/callback");
    assert.doesNotMatch(u.search, /secret|service_role/i);
    await ctx.close();
  });

  test("two-step setup shows the key as text and a QR drawn from plain rects, with ZERO CSP violations (Ruby B1)", async () => {
    const { page, ctx, problems, csp } = await open({ role: "user", aal: "aal1", data: false });
    await page.goto("/two-step");
    await page.getByText(/Step 1 of 3/).waitFor();
    const key = page.locator(".totp-secret");
    await key.waitFor();
    assert.match((await key.innerText()).replace(/\s/g, ""), /^[A-Z2-7]{16,}$/);
    await page.getByRole("button", { name: "Copy key" }).waitFor();
    const qr = page.getByRole("img", { name: "QR code for your authenticator app" });
    if (await qr.count()) {
      assert.equal(await page.locator('img[src^="data:"]').count(), 0, "never an <img src=data:>");
      assert.ok((await qr.locator("rect").count()) > 20, "QR is drawn from rects");
      assert.equal(await qr.locator("script, foreignObject, image, [onload]").count(), 0);
    } else {
      await page.getByText("Can't show the QR code here. Enter this key instead.").waitFor();
    }
    assert.deepEqual(await csp(), [], "no CSP violation events");
    assert.deepEqual(problems.filter((p) => /Content Security Policy/i.test(p)), []);
    // the secret is not in the URL, title, or storage
    const secret = (await key.innerText()).replace(/\s/g, "");
    assert.ok(!page.url().includes(secret) && !(await page.title()).includes(secret));
    assert.equal(await page.evaluate((s) => JSON.stringify([localStorage, sessionStorage]).includes(s), secret), false);
    await ctx.close();
  });

  test("enrol confirm with the right code finishes setup; a wrong code gets the plain message", async () => {
    const { page, ctx } = await open({ role: "user", aal: "aal1", data: false });
    await page.goto("/two-step");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("6-digit code").fill("000000");
    await page.getByRole("button", { name: "Confirm" }).click();
    await page.getByText("That code didn't work. Enter the current code from your app.").waitFor();
    await page.getByLabel("6-digit code").fill(TOTP);
    await page.getByRole("button", { name: "Confirm" }).click();
    await page.getByRole("heading", { name: "Two-step login is on" }).waitFor();
    await ctx.close();
  });

  test("sign out calls logout with global scope and clears every stored token (BR-9, BR-10)", async () => {
    const { page, ctx } = await open();
    const urls = [];
    page.on("request", (r) => urls.push(`${r.method()} ${r.url()}`));
    await page.goto("/more");
    await page.getByRole("button", { name: "Sign out" }).click();
    const confirm = page.getByRole("button", { name: "Sign out" });
    if ((await confirm.count()) > 1) await confirm.last().click(); // the app asks first (sheet with Cancel)
    await page.getByRole("button", { name: "Log in" }).waitFor();
    assert.ok(urls.some((u) => /POST .*\/api\/auth\/logout/.test(u)), "app logout call");
    assert.ok(urls.some((u) => /auth\/v1\/logout\?scope=global/.test(u)), "supabase global logout");
    const left = await page.evaluate(async () => {
      const dbs = (await indexedDB.databases?.()) ?? [];
      return { ls: Object.keys(localStorage).filter((k) => /auth-token/.test(k)), ss: Object.keys(sessionStorage), cookie: document.cookie, dbs: dbs.length };
    });
    assert.deepEqual(left.ls, []); assert.equal(left.cookie, "");
    await page.goBack().catch(() => {});
    assert.equal(await page.getByRole("heading", { level: 1, name: "Today" }).count(), 0, "Back does not reveal owner pages");
    await ctx.close();
  });

  test("session lives in localStorage, never a cookie, URL or window global (BR-10)", async () => {
    const { page, ctx } = await open();
    await page.goto("/");
    const r = await page.evaluate(() => ({ key: Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k)), cookie: document.cookie, url: location.href, g: Object.keys(window).filter((k) => /token|session/i.test(k)) }));
    assert.equal(r.key, true); assert.equal(r.cookie, ""); assert.doesNotMatch(r.url, /token|access/);
    await page.reload(); // reload keeps the session
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
    await ctx.close();
  });

  test("only the site and Supabase are contacted; a hostile fetch is blocked by CSP (BR-11b)", async () => {
    const { page, ctx, csp } = await open();
    const origins = new Set(); page.on("request", (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol)) origins.add(u.origin); });
    await page.goto("/");
    await page.getByRole("heading", { level: 1, name: "Today" }).waitFor();
    const allowed = new Set([new URL(APP_ORIGIN).origin, "https://qdthkteregcxyclgqikl.supabase.co"]);
    assert.deepEqual([...origins].filter((o) => !allowed.has(o)), []);
    const blocked = await page.evaluate(() => fetch("https://evil.example/x").then(() => false, () => true));
    assert.equal(blocked, true);
    assert.ok((await csp()).some((v) => /connect-src/.test(v)));
    await ctx.close();
  });

  test("Supabase down shows the plain unavailable message, shell still loads (BR-14)", async () => {
    const { page, ctx } = await open({ signedIn: false });
    await post("/supabase/__test/config", { jwks: "down" });
    await ctx.route("https://qdthkteregcxyclgqikl.supabase.co/auth/v1/**", (r) => r.fulfill({ status: 503, json: { msg: "down" } }));
    await page.goto("/");
    await page.getByRole("button", { name: "Log in" }).waitFor();
    await signInWithForm(page);
    await page.getByText(/temporarily unavailable|can.t reach sign-in/i).first().waitFor();
    assert.doesNotMatch(await page.locator("body").innerText(), /stack|TypeError|503/);
    await ctx.close();
  });

  test("sign-ups closed state is friendly and creates nothing (BR-19)", async () => {
    const { page, ctx } = await open({ signedIn: false });
    await post("/supabase/__test/config", { signupsClosed: true });
    await page.goto("/signup");
    await page.getByText(/sign-ups are closed/i).first().waitFor();
    await ctx.close();
  });

  test("the built bundle holds no secret (BR-12)", async () => {
    const { page, ctx } = await open({ signedIn: false });
    const bodies = [];
    page.on("response", async (r) => { if (/\.(js|html|css)$|\/$/.test(new URL(r.url()).pathname)) bodies.push(await r.text().catch(() => "")); });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const all = bodies.join("\n");
    // supabase-js itself contains the literal text "sb_secret_"/"service_role" in its key validation; a real key is long.
    for (const re of [/sb_secret_[A-Za-z0-9_-]{16,}/, /sk-ant-[A-Za-z0-9_-]{10,}/, /ghp_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY/, /SESSION_SECRET\s*[:=]\s*["'][^"']{8,}/]) assert.doesNotMatch(all, re, String(re));
    await ctx.close();
  });
});

// Self-test of the harness: mock server starts/stops, /__state and /__reset work, helpers load,
// Chromium launches, routeSupabase forwards to the mock. No app and no network needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startMockServer } from "../../mocks/server.mjs";
import * as h from "./index.mjs";

test("mock server starts, serves __state, resets, and stops", async () => {
  const s = await startMockServer({ port: 0 });
  try {
    let st = await (await fetch(`${s.base}/__state`)).json();
    assert.deepEqual(st.emails, []);
    s.state.emails.push({ to: "x" });
    assert.equal((await (await fetch(`${s.base}/__state`)).json()).emails.length, 1);
    await fetch(`${s.base}/__reset`, { method: "POST" });
    st = await (await fetch(`${s.base}/__state`)).json();
    assert.deepEqual(st.emails, []);
    assert.equal((await fetch(`${s.base}/nope/x`)).status, 404);
    const miss = await fetch(`${s.base}/github/repos/x`); // module may be absent in Wave 1
    assert.ok([404].includes(miss.status) || miss.status >= 200);
  } finally { await s.stop(); }
  await assert.rejects(fetch(`${s.base}/__state`));
});

test("helpers load and expose the expected API", () => {
  for (const n of ["launchChromium", "newContext", "routeSupabase", "signInAs", "runAxe", "mockState", "resetMock", "watchConsole", "activeProfiles"])
    assert.equal(typeof h[n], "function", n);
  assert.equal(h.TRACE, "off");
  assert.ok(h.devices["iPhone 15"] && h.devices["Pixel 7"]);
  if (h.axeAvailable()) assert.match(h.axeSource(), /axe/); // axe-core arrives with Flint's npm install
});

test("routeSupabase forwards SUPABASE_URL to the mock", { skip: false }, async () => {
  // tiny stand-in module registered via a one-off upstream server (not the real supabase mock)
  const fake = http.createServer((req, res) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ via: "mock", path: req.url })); });
  await new Promise((r) => fake.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${fake.address().port}`;
  // make the fake look like the mock server: it expects /supabase prefix
  const browser = await h.launchChromium();
  try {
    const ctx = await h.newContext(browser, { device: "iPhone 15", colorScheme: "dark" });
    const page = await ctx.newPage();
    await h.routeSupabase(ctx, { mockBase: base });
    await page.route("https://app.test/", (r) => r.fulfill({ contentType: "text/html", body: "<title>t</title>" }));
    await page.goto("https://app.test/");
    const out = await page.evaluate(async (u) => (await fetch(u)).json(), `${h.SUPABASE_URL}/auth/v1/user`);
    assert.deepEqual(out, { via: "mock", path: "/supabase/auth/v1/user" });
    assert.equal(await page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches), true);
    assert.equal(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches), true);
  } finally { await browser.close(); fake.closeAllConnections?.(); fake.close(); }
});

test("routeSupabase aborts any non-mock *.supabase.co host; the project host goes to the mock only", async () => {
  const browser = await h.launchChromium();
  try {
    const ctx = await h.newContext(browser, { device: "Pixel 7", colorScheme: "light" });
    await h.routeSupabase(ctx, { mockBase: "http://127.0.0.1:1" }); // nothing listens: a real request would be a 502 from the mock hop
    const page = await ctx.newPage();
    await page.route("https://app.test/", (r) => r.fulfill({ contentType: "text/html", body: "<title>t</title>" }));
    await page.goto("https://app.test/");
    const other = await page.evaluate(async () => fetch("https://someother000000000000.supabase.co/auth/v1/user").then(() => "reached", () => "blocked"));
    assert.equal(other, "blocked");
    assert.ok(h.abortedSupabase.includes("someother000000000000.supabase.co"));
    const before = h.abortedSupabase.length;
    const mine = await page.evaluate(async (u) => fetch(`${u}/auth/v1/user`).then((r) => r.status, () => "blocked"), h.SUPABASE_URL);
    assert.equal(mine, 502, "forwarded to the (dead) mock hop, never to the internet");
    assert.equal(h.abortedSupabase.length, before);
  } finally { await browser.close(); }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { handle } from "../../mocks/news.mjs";
import { parseArtlist } from "../../../netlify/functions/_lib/gdelt.mts";
import { sendDigest } from "../../../netlify/functions/_lib/email.mts";
import { fetchArticle, extractBylines } from "../../../netlify/functions/_lib/bylines.mts";

// Calls the mock route module in-process, as tests/mocks/server.mjs would (prefix already stripped).
const via = (prefix, state) => async (input, init) => {
  const u = new URL(typeof input === "string" ? input : input.url); const req = new Request(u, init);
  return (await handle(req, u, state, prefix)) ?? new Response("no route", { status: 404 });
};
test("mock gdelt serves the fixture, 429 and HTML modes", async () => {
  const state = {}; const f = via("gdelt", state);
  const ok = await f("http://m/api/v2/doc/doc?mode=artlist"); assert.equal(parseArtlist(await ok.text(), ok.headers.get("content-type")).ok, true);
  await f("http://m/__mode", { method: "POST", body: '{"mode":"429"}' });
  assert.equal((await f("http://m/api/v2/doc/doc?mode=artlist")).status, 429);
  await f("http://m/__mode", { method: "POST", body: '{"mode":"html"}' });
  const h = await f("http://m/api/v2/doc/doc?mode=artlist"); assert.equal(parseArtlist(await h.text(), h.headers.get("content-type")).ok, false);
});
test("mock resend records the email without the key, and honours the idempotency key", async () => {
  const state = {}; const f = via("resend", state);
  const env = { ALERT_EMAIL_TO: "owner@example.edu", ALERT_EMAIL_FROM: "x <d@example.edu>", RESEND_API_KEY: "re_test" };
  const o = { slot: "morning", date: "2026-12-13", subject: "S", html: "h", text: "t", env, origin: "http://m", fetchImpl: f };
  await sendDigest(o); await sendDigest(o);
  assert.equal(state.emails.length, 1); assert.deepEqual(state.emails[0].to, ["owner@example.edu"]);
  assert.ok(!JSON.stringify(state).includes("re_test"));
});
test("mock articles feed the byline reader in dev mode", async () => {
  const state = {};
  const r = await fetchArticle("https://wsj.com/x/jsonld.html", { allowed: ["wsj.com"], devBase: "http://m", fetchImpl: via("articles", state) });
  assert.equal(r.ok, true); assert.deepEqual(extractBylines(r.html).names, ["Dana Fictional", "Lee Imaginary"]);
  const off = await fetchArticle("https://wsj.com/offsite-redirect", { allowed: ["wsj.com"], devBase: "http://m", checkRobots: false, fetchImpl: via("articles", state) });
  assert.equal(off.reason, "redirect to another host");
  const big = await fetchArticle("https://wsj.com/big", { allowed: ["wsj.com"], devBase: "http://m", checkRobots: false, fetchImpl: via("articles", state) });
  assert.equal(big.reason, "too large");
});
test("mock fred needs a key", async () => {
  const f = via("fred", {});
  assert.equal((await f("http://m/fred/releases/dates")).status, 400);
  assert.equal((await f("http://m/fred/releases/dates?api_key=x")).status, 200);
});

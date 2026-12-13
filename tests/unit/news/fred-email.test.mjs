import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { releaseDatesUrl, upcomingHooks, fetchUpcoming } from "../../../netlify/functions/_lib/fred.mts";
import { buildDigestRequest, sendDigest, renderDigest, subjectFor, esc, EmailConfigError } from "../../../netlify/functions/_lib/email.mts";

const fred = JSON.parse(readFileSync(new URL("../../../knowledge/api-integration-expert/examples/fixtures/fred-release-dates.json", import.meta.url), "utf8"));
const KEY = "k".repeat(32);

test("FRED url asks for future dates", () => {
  const u = new URL(releaseDatesUrl("https://api.stlouisfed.org", KEY, "2026-12-10", "2026-12-31"));
  assert.equal(u.searchParams.get("include_release_dates_with_no_data"), "true");
  assert.throws(() => releaseDatesUrl("https://a.b", "short", "2026-12-10"));
});
test("FRED hooks: watched releases in window, mapped to beats", () => {
  const h = upcomingHooks(fred, "2026-12-10");
  assert.deepEqual(h.map((x) => x.name), ["Consumer Price Index", "New Residential Construction", "Gross Domestic Product"]);
  assert.equal(h[0].beat, "inflation"); assert.equal(h[0].source, "FRED");
});
test("FRED failure never leaks the key", async () => {
  const r = await fetchUpcoming({ apiKey: KEY, today: "2026-12-10", fetchImpl: async () => { throw new Error("x " + KEY); } });
  assert.equal(r.ok, false); assert.ok(!JSON.stringify(r).includes(KEY));
  const ok = await fetchUpcoming({ apiKey: KEY, today: "2026-12-10", fetchImpl: async () => new Response(JSON.stringify(fred), { headers: { "content-type": "application/json" } }) });
  assert.equal(ok.hooks.length, 3);
});

const env = { ALERT_EMAIL_TO: "owner@example.edu", ALERT_EMAIL_FROM: "NPD <digest@example.edu>", RESEND_API_KEY: "re_test" };
const base = { slot: "morning", date: "2026-12-13", subject: "s", html: "<p>h</p>", text: "t", env };

test("digest `to` is always ALERT_EMAIL_TO, even if data tries to override", () => {
  const { init } = buildDigestRequest({ ...base, to: "attacker@evil.com" });
  assert.deepEqual(JSON.parse(init.body).to, ["owner@example.edu"]);
  assert.equal(init.headers["Idempotency-Key"], "digest:morning:2026-12-13");
});
test("missing env or a list in ALERT_EMAIL_TO is refused", () => {
  assert.throws(() => buildDigestRequest({ ...base, env: { ...env, RESEND_API_KEY: "" } }), EmailConfigError);
  assert.throws(() => buildDigestRequest({ ...base, env: { ...env, ALERT_EMAIL_TO: "a@x.edu,b@y.com" } }), EmailConfigError);
});
test("send retries 429 then 500 then succeeds; gives up with a key-free error", async () => {
  const seq = [429, 500, 200]; const sleeps = [];
  const id = await sendDigest({ ...base, sleep: async (m) => sleeps.push(m), fetchImpl: async () => { const s = seq.shift(); return new Response(JSON.stringify({ id: "abc" }), { status: s }); } });
  assert.equal(id.id, "abc"); assert.deepEqual(sleeps, [1000, 2000]);
  await assert.rejects(sendDigest({ ...base, sleep: async () => {}, fetchImpl: async () => new Response("{}", { status: 500 }) }), (e) => e.message === "Resend 500");
  let n = 0; await assert.rejects(sendDigest({ ...base, fetchImpl: async () => { n++; return new Response("{}", { status: 422 }); } })); assert.equal(n, 1);
});
test("renderDigest escapes hostile news text, blocks javascript: links, credits GDELT, has a text part", () => {
  const { html, text } = renderDigest({ title: "T", appUrl: "https://news-pitch-desk.netlify.app", items: [{ headline: '<img src=x onerror=alert(1)>', link: "javascript:alert(1)", beat: "Housing", outlet: "A&B" }] });
  assert.ok(!html.includes("<img")); assert.ok(!html.includes("javascript:")); assert.match(html, /A&amp;B/);
  assert.match(html, /GDELT Project/); assert.match(text, /GDELT Project/);
  assert.equal(esc(`"<&>'`), "&quot;&lt;&amp;&gt;&#39;");
});
test("empty digest says quiet; subject names count and beats", () => {
  assert.match(renderDigest({ title: "T", items: [], appUrl: "https://x.y" }).text, /Quiet so far/);
  assert.equal(subjectFor("afternoon", "d", [{ beat: "ports" }, { beat: "housing" }], { ports: "Ports", housing: "Housing" }), "News Pitch Desk · Afternoon · 2 opportunities (Ports, Housing)");
  assert.match(subjectFor("sunday-wrapup", "2026-12-13"), /Wrap-up/);
});

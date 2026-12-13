import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildQuery, buildUrl, buildGroupQueries, parseArtlist, parseTimelineVol, scan, detectSpike, nextBackoffMinutes } from "../../../netlify/functions/_lib/gdelt.mts";

const FIX = new URL("../../../knowledge/api-integration-expert/examples/fixtures/", import.meta.url);
const art = readFileSync(new URL("gdelt-artlist.json", FIX), "utf8");
const r429 = readFileSync(new URL("gdelt-timelinevol-429-2026-12-13.txt", FIX), "utf8");
const live = readFileSync(new URL("gdelt-artlist-live-2026-12-13.json", FIX), "utf8");
const J = { "content-type": "application/json" };

test("query quotes phrases, pins English/US, shared excludes only", () => {
  assert.equal(buildQuery(["port congestion", "freight rates"]), '("port congestion" OR "freight rates") sourcelang:english sourcecountry:US');
  const g = buildGroupQueries([{ id: "a", group: "A", terms: ['"x y"'], exclude: ["-Ukraine", "-a"] }, { id: "b", group: "A", terms: ['"z w"'], exclude: ["-Ukraine"] }]);
  assert.match(g[0].query, /-Ukraine/); assert.doesNotMatch(g[0].query, /-a\b/);
});
test("url: artlist vs timelinevol, maxrecords cap", () => {
  const u = new URL(buildUrl("https://api.gdeltproject.org", "x", {}));
  assert.equal(u.searchParams.get("mode"), "artlist"); assert.equal(u.searchParams.get("sort"), "datedesc"); assert.equal(u.searchParams.get("timespan"), "45min");
  assert.equal(new URL(buildUrl("https://api.gdeltproject.org", "x", { mode: "timelinevol" })).searchParams.get("maxrecords"), null);
  assert.throws(() => buildUrl("https://a.b", "x", { maxrecords: 300 }), RangeError);
});
test("parses fixture, dedupes tracking params, converts seendate", () => {
  const r = parseArtlist(art, "application/json");
  assert.equal(r.ok, true); assert.equal(r.articles.length, 2); assert.equal(r.articles[0].seenAt, "2026-12-10T13:15:00Z");
});
test("live fixture parses", () => { assert.equal(parseArtlist(live, "application/json").ok, true); });
test("HTML-200 and text 429 bodies are errors, not throws", () => {
  assert.equal(parseArtlist("<html>too short</html>", "text/html").ok, false);
  assert.equal(parseArtlist(r429, "text/plain").ok, false);
  assert.equal(parseArtlist("{not json", "application/json").ok, false);
  assert.deepEqual(parseArtlist("{}", "application/json"), { ok: true, articles: [] });
});
test("javascript: and bad URLs are dropped", () => {
  const body = JSON.stringify({ articles: [{ url: "javascript:alert(1)", title: "x" }, { url: "https://ok.com/a", title: "ok" }, { url: "nope", title: "y" }] });
  assert.equal(parseArtlist(body, "application/json").articles.length, 1);
});
test("timelinevol parse + spike math", () => {
  const body = JSON.stringify({ timeline: [{ data: Array.from({ length: 24 }, (_, i) => ({ date: "20261212T000000Z", value: i === 23 ? 0.09 : 0.02 + (i % 3) * 0.001 })) }] });
  const p = parseTimelineVol(body, "application/json"); assert.equal(p.ok, true);
  assert.equal(detectSpike(p.points.map((x) => x.value)), true);
  assert.equal(detectSpike([1, 1, 1]), false);
  assert.equal(detectSpike(Array.from({ length: 24 }, () => 0.02)), false);
});
test("backoff 30 -> 60 -> 120, capped", () => {
  assert.deepEqual([1, 2, 3, 9].map(nextBackoffMinutes), [30, 60, 120, 120]);
});

const plan = (fetchImpl, sleeps) => ({
  groupQueries: [{ group: "A", query: "a" }, { group: "B", query: "b" }], nationalQuery: "n",
  timelineBeats: [{ id: "x", query: "x" }, { id: "y", query: "y" }, { id: "z", query: "z" }], // 6th would exceed the cap
  fetchImpl, sleep: async (ms) => sleeps.push(ms),
});
test("scan makes at most 5 requests, paced at >= 6 s, no live calls", async () => {
  const calls = []; const sleeps = [];
  const fetchImpl = async (url) => { calls.push(url); return new Response(url.includes("timelinevol") ? '{"timeline":[{"data":[]}]}' : art, { headers: J }); };
  const r = await scan(plan(fetchImpl, sleeps));
  assert.equal(r.ok, true); assert.equal(calls.length, 5); assert.equal(r.requests, 5);
  assert.equal(sleeps.length, 4); assert.ok(sleeps.every((s) => s >= 6000));
  assert.ok(calls.every((c) => c.startsWith("https://api.gdeltproject.org/")));
});
test("429 stops the scan immediately and reports delayed", async () => {
  let n = 0; const fetchImpl = async () => (++n === 2 ? new Response(r429, { status: 429 }) : new Response(art, { headers: J }));
  const r = await scan(plan(fetchImpl, []));
  assert.equal(n, 2); assert.equal(r.ok, false); assert.equal(r.delayed, true); assert.match(r.reason, /429/);
});
test("HTML with status 200 stops the scan", async () => {
  let n = 0; const r = await scan(plan(async () => { n++; return new Response("<html>err</html>", { headers: { "content-type": "text/html" } }); }, []));
  assert.equal(n, 1); assert.equal(r.delayed, true);
});
test("network error is a delayed feed, not a crash", async () => {
  const r = await scan(plan(async () => { throw new Error("boom"); }, []));
  assert.equal(r.delayed, true);
});

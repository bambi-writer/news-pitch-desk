import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildQuery, buildUrl, parseArtlist, fetchBeat } from "./gdelt.mjs";

const fixture = readFileSync(new URL("./fixtures/gdelt-artlist.json", import.meta.url), "utf8");

test("query quotes phrases, ORs them and pins English", () => {
  assert.equal(buildQuery(["port congestion", "freight rates"]), '("port congestion" OR "freight rates") sourcelang:english');
});
test("url uses artlist/json/datedesc and rejects maxrecords > 250", () => {
  const u = new URL(buildUrl("tariffs"));
  assert.equal(u.searchParams.get("mode"), "artlist");
  assert.equal(u.searchParams.get("format"), "json");
  assert.equal(u.searchParams.get("sort"), "datedesc");
  assert.throws(() => buildUrl("x", { maxrecords: 300 }), RangeError);
});
test("parses fixture, converts seendate, drops tracking-param duplicates", () => {
  const r = parseArtlist(fixture);
  assert.equal(r.ok, true);
  assert.equal(r.articles.length, 2);
  assert.equal(r.articles[0].seenAt, "2026-12-10T13:15:00Z");
});
test("HTML-200 error body is reported, not thrown", () => {
  const r = parseArtlist("<html>Your search contained a phrase that was too short.</html>");
  assert.equal(r.ok, false);
  assert.match(r.error, /too short/);
});
test("429 then success: retries once with backoff", async () => {
  const calls = [];
  const fetchImpl = async (url) => { calls.push(url); return calls.length === 1 ? new Response("", { status: 429 }) : new Response(fixture); };
  const r = await fetchBeat(["port congestion"], { fetchImpl, sleep: async () => {} });
  assert.equal(calls.length, 2);
  assert.equal(r.articles.length, 2);
});
test("two failures mark the beat stale instead of crashing the scan", async () => {
  const r = await fetchBeat(["x y"], { fetchImpl: async () => new Response("", { status: 503 }), sleep: async () => {} });
  assert.deepEqual(r, { ok: false, error: "stale: GDELT unavailable" });
});

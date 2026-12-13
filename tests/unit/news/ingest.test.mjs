import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import { runIngest, storyId, assignBeat, outletOf } from "../../../netlify/functions/_lib/ingest.mts";

const FIX = new URL("../../../knowledge/api-integration-expert/examples/fixtures/", import.meta.url);
const art = JSON.parse(readFileSync(new URL("gdelt-artlist.json", FIX), "utf8"));
art.articles.push({ url: "https://www.example-news.com/crash", title: "Five dead in highway crash near port", seendate: "20261210T130000Z", domain: "example-news.com" });
art.articles.push({ url: "https://www.wsj.com/articles/housing-costs", title: "Mortgage rates ease as housing market thaws", seendate: "20261210T130500Z", domain: "wsj.com" });
const J = { "content-type": "application/json" };
const beats = [
  { id: "ports", group: "A", terms: ['"port volumes"', '"port congestion"'], exclude: ["-killed"] },
  { id: "housing", group: "A", terms: ['"housing market"', '"mortgage rates"'], exclude: ["-killed"] },
  { id: "marketing", group: "B", terms: ['"holiday shopping"', '"holiday returns"'], exclude: ["-killed"] },
];
const outlets = { priority: ["wsj.com"], national: ["wsj.com", "cnbc.com"], trade: ["freightwaves.com"], florida: [] };
const isSensitive = ({ title }) => (/dead|killed/i.test(title) ? { sensitive: true, reason: "Death" } : { sensitive: false });
const score = (log) => async (items) => { log.push(items.length); return items.map((i) => ({ id: i.id, beat: /housing|mortgage/i.test(i.title) ? "housing" : undefined, score: /mortgage/i.test(i.title) ? 80 : 60, angle: "a" })); };
const mk = (over = {}) => {
  const calls = []; const scoreLog = [];
  return { calls, scoreLog, deps: { store: fakeStore(), beats, outlets, isSensitive, score: score(scoreLog), now: () => new Date("2026-12-13T14:00:00Z"), sleep: async () => {}, gdeltOrigin: "http://mock",
    fetchImpl: async (u) => { calls.push(u); return new Response(u.includes("timelinevol") ? '{"timeline":[{"data":[]}]}' : JSON.stringify(art), { headers: J }); }, ...over } };
};

test("pipeline: dedupe, sensitive never scored, ranked, WSJ boosted, stored", async () => {
  const { deps, calls, scoreLog } = mk();
  const r = await runIngest(deps);
  assert.equal(r.status, "done"); assert.ok(calls.length <= 5);
  assert.equal(scoreLog.reduce((a, b) => a + b, 0), 3); // 4 unique minus the sensitive one
  const idx = (await deps.store.getWithMetadata("stories/_index")).data.ids;
  const stories = []; for (const id of idx) stories.push((await deps.store.getWithMetadata(`stories/${id}`)).data);
  const crash = stories.find((s) => /dead/.test(s.title));
  assert.equal(crash.sensitive, true); assert.equal(crash.score, 0); assert.equal(crash.rank, stories.length);
  assert.equal(stories[0].outlet, "wsj.com"); assert.equal(stories[0].rank, 1);
  assert.ok(!JSON.stringify(stories).includes("body"));
});
test("second run in the same slot does nothing; next slot does not re-score known articles", async () => {
  const { deps, scoreLog } = mk();
  await runIngest(deps);
  assert.equal((await runIngest(deps)).reason, "already ran");
  const n = scoreLog.length;
  const r = await runIngest({ ...deps, now: () => new Date("2026-12-13T14:30:00Z") });
  assert.equal(r.newArticles, 0); assert.equal(scoreLog.length, n);
});
test("429 records backoff 30 then 60 min, skips while backing off, resets on success", async () => {
  const { deps } = mk({ fetchImpl: async () => new Response("slow down", { status: 429 }) });
  const r1 = await runIngest(deps);
  assert.equal(r1.status, "delayed"); assert.equal(r1.banner, "News feed delayed"); assert.equal(r1.until, "2026-12-13T14:30:00.000Z");
  const skip = await runIngest({ ...deps, now: () => new Date("2026-12-13T14:10:00Z") }); assert.equal(skip.reason, "backing off");
  const r2 = await runIngest({ ...deps, now: () => new Date("2026-12-13T14:30:00Z") }); assert.equal(r2.until, "2026-12-13T15:30:00.000Z");
  const ok = mk().deps.fetchImpl;
  const r3 = await runIngest({ ...deps, fetchImpl: ok, now: () => new Date("2026-12-13T15:30:00Z") }); assert.equal(r3.status, "done");
  assert.equal((await deps.store.getWithMetadata("runs/gdelt-backoff")).data.failures, 0);
});
test("model-side avoid flag fails safe; AiPausedError leaves stories unscored and keeps going", async () => {
  const avoid = mk({ score: async (items) => items.map((i) => ({ id: i.id, score: 99, sensitivity: "avoid" })) });
  await runIngest(avoid.deps);
  const ids = (await avoid.deps.store.getWithMetadata("stories/_index")).data.ids;
  for (const id of ids) assert.equal((await avoid.deps.store.getWithMetadata(`stories/${id}`)).data.sensitive, true);
  const paused = mk({ score: async () => { const e = new Error("AI paused"); e.name = "AiPausedError"; throw e; } });
  const r = await runIngest(paused.deps);
  assert.equal(r.aiPaused, true); assert.equal(r.status, "done");
});
test("score calls are capped at 2 per run", async () => {
  const big = { articles: Array.from({ length: 80 }, (_, i) => ({ url: `https://cnbc.com/${i}`, title: `Mortgage rates item ${i}`, seendate: "20261210T130000Z", domain: "cnbc.com" })) };
  const { deps, scoreLog } = mk({ fetchImpl: async (u) => new Response(u.includes("timelinevol") ? '{"timeline":[{"data":[]}]}' : JSON.stringify(big), { headers: J }) });
  await runIngest(deps);
  assert.equal(scoreLog.length, 2); assert.ok(scoreLog.every((n) => n <= 25));
});
test("helpers", () => {
  assert.equal(storyId("https://a.com/x?utm=1"), storyId("https://a.com/x"));
  assert.equal(assignBeat("Mortgage rates fall", beats), "housing");
  assert.equal(assignBeat("Mortgage rates killed", beats), null);
  assert.equal(outletOf("www.wsj.com", outlets).tier, "priority"); assert.equal(outletOf("blog.cnbc.com", outlets).tier, "national"); assert.equal(outletOf("x.com", outlets).tier, "other");
});

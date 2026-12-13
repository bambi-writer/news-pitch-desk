import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import { runIngest, storyId, assignBeat, outletOf, ingestSlotId, etDate, MAX_SCORED_PER_RUN } from "../../../netlify/functions/_lib/ingest.mts";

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
const score = (log) => async (items) => { log.push(items.length); return items.map((i) => ({ id: i.id, beat: /housing|mortgage/i.test(i.title) ? "housing" : undefined, score: /mortgage/i.test(i.title) ? 80 : 60, angle: "an angle", whyNow: "scheduled" })); };
const stores = () => ({ articles: fakeStore(), stories: fakeStore(), runs: fakeStore(), reporters: fakeStore() });
const T = "2026-12-13T14:00:00Z"; // even 30-minute tick -> national ArtList on the rotating step
const mk = (over = {}) => {
  const calls = []; const scoreLog = [];
  return { calls, scoreLog, deps: { stores: stores(), beats, outlets, isSensitive, score: score(scoreLog), now: () => new Date(T), sleep: async () => {}, gdeltOrigin: "http://mock",
    fetchImpl: async (u) => { calls.push(u); return new Response(u.includes("timelinevol") ? '{"timeline":[{"data":[]}]}' : JSON.stringify(art), { headers: J }); }, ...over } };
};
const day = (d) => etDate(new Date(d));
const readIndex = async (deps, key) => (await deps.stores.stories.getWithMetadata(key)).data;

test("pipeline: <= 3 GDELT requests, dedupe, sensitive never scored, ranked, WSJ first, index keys, durationMs", async () => {
  const { deps, calls, scoreLog } = mk();
  const r = await runIngest(deps);
  assert.equal(r.status, "done"); assert.equal(calls.length, 3); assert.equal(typeof r.durationMs, "number");
  assert.equal(scoreLog.reduce((a, b) => a + b, 0), 3); // 4 unique minus the sensitive one
  const today = await readIndex(deps, "index/today"); const dated = await readIndex(deps, `index/${day(T)}`);
  assert.deepEqual(today.entries, dated.entries);
  const stories = []; for (const e of today.entries) stories.push((await deps.stores.stories.getWithMetadata(e.id)).data);
  assert.equal(stories[0].outlet, "wsj.com"); assert.equal(stories[0].whyNowLabel, "Scheduled release");
  const crash = stories.find((s) => /dead/.test(s.title));
  assert.equal(crash.sensitive, true); assert.equal(crash.score, 0); assert.equal(crash.scored, false);
  assert.equal(stories.at(-1).id, crash.id);
  assert.ok(!JSON.stringify(stories).includes("body"));
});
test("rotation: odd ticks run one TimelineVol instead of the national query", async () => {
  const { deps, calls } = mk({ now: () => new Date("2026-12-13T14:30:00Z") });
  await runIngest(deps);
  assert.equal(calls.length, 3); assert.equal(calls.filter((c) => c.includes("timelinevol")).length, 1);
});
test("a second run does not re-score known articles", async () => {
  const { deps, scoreLog } = mk();
  await runIngest(deps); const n = scoreLog.length;
  const r = await runIngest({ ...deps, now: () => new Date("2026-12-13T14:30:00Z") });
  assert.equal(r.newArticles, 0); assert.equal(scoreLog.length, n);
});
test("non-pause scoring errors leave stories unscored but stored", async () => {
  const { deps } = mk(); let boom = true;
  const badScore = async () => { if (boom) throw new Error("x"); return []; };
  const r1 = await runIngest({ ...deps, score: badScore });
  assert.equal(r1.status, "done"); // scoring errors keep stories unscored but stored
  const ids = (await readIndex(deps, "index/today")).entries.length; assert.ok(ids > 0);
});
test("429 records backoff 30 then 60 min, skips while backing off, resets on success", async () => {
  const { deps } = mk({ fetchImpl: async () => new Response("slow down", { status: 429 }) });
  const r1 = await runIngest(deps);
  assert.equal(r1.status, "delayed"); assert.equal(r1.banner, "News feed delayed"); assert.equal(r1.until, "2026-12-13T14:30:00.000Z");
  assert.equal((await deps.stores.runs.getWithMetadata("gdelt-backoff")).data.failures, 1);
  assert.equal((await runIngest({ ...deps, now: () => new Date("2026-12-13T14:10:00Z") })).reason, "backing off");
  const r2 = await runIngest({ ...deps, now: () => new Date("2026-12-13T14:30:00Z") }); assert.equal(r2.until, "2026-12-13T15:30:00.000Z");
  const r3 = await runIngest({ ...deps, fetchImpl: mk().deps.fetchImpl, now: () => new Date("2026-12-13T15:30:00Z") }); assert.equal(r3.status, "done");
  assert.equal((await deps.stores.runs.getWithMetadata("gdelt-backoff")).data.failures, 0);
});
test("model-side avoid flag fails safe; AiPausedError leaves stories unscored and the run alive", async () => {
  const avoid = mk({ score: async (items) => items.map((i) => ({ id: i.id, score: 99, sensitivity: "avoid" })) });
  await runIngest(avoid.deps);
  for (const e of (await readIndex(avoid.deps, "index/today")).entries) assert.equal((await avoid.deps.stores.stories.getWithMetadata(e.id)).data.sensitive, true);
  const paused = mk({ score: async () => { const e = new Error("AI paused"); e.name = "AiPausedError"; throw e; } });
  const r = await runIngest(paused.deps);
  assert.equal(r.aiPaused, true); assert.equal(r.status, "done");
});
test("score batch is capped; the rest are left unseen for the next run", async () => {
  const big = { articles: Array.from({ length: 40 }, (_, i) => ({ url: `https://cnbc.com/${i}`, title: `Mortgage rates item ${i}`, seendate: "20261210T130000Z", domain: "cnbc.com" })) };
  const { deps, scoreLog } = mk({ fetchImpl: async (u) => new Response(u.includes("timelinevol") ? '{"timeline":[{"data":[]}]}' : JSON.stringify(big), { headers: J }) });
  const r1 = await runIngest(deps);
  assert.deepEqual(scoreLog, [MAX_SCORED_PER_RUN]); assert.equal(r1.stored, MAX_SCORED_PER_RUN);
  const r2 = await runIngest({ ...deps, now: () => new Date("2026-12-13T14:30:00Z") });
  assert.equal(r2.stored, MAX_SCORED_PER_RUN); assert.equal(r2.newArticles, 28);
});
test("bylines: <= 5 fetches, only high-scoring non-sensitive stories, names recorded as 'seen' reporters", async () => {
  const arts = { articles: Array.from({ length: 9 }, (_, i) => ({ url: `https://www.wsj.com/a${i}`, title: `Mortgage rates story ${i}`, seendate: "20261210T130000Z", domain: "wsj.com" })) };
  let pageFetches = 0;
  const articleFetch = async (u) => {
    if (u.endsWith("/robots.txt")) return new Response("", { status: 404 });
    pageFetches++; return new Response('<meta name="author" content="Dana Fictional">', { headers: { "content-type": "text/html" } });
  };
  const { deps } = mk({ articleFetch, fetchImpl: async (u) => new Response(u.includes("timelinevol") ? '{"timeline":[{"data":[]}]}' : JSON.stringify(arts), { headers: J }) });
  const r = await runIngest(deps);
  assert.equal(r.bylineFetches, 5); assert.equal(pageFetches, 5);
  const seen = (await deps.stores.reporters.getWithMetadata("seen/dana-fictional@wsj.com")).data;
  assert.equal(seen.name, "Dana Fictional"); assert.equal(seen.beats.housing, 5);
  assert.ok(!JSON.stringify(seen).match(/@[a-z]+\.(com|edu)\b.*@/)); // no contact fields exist
  const robots = await deps.stores.runs.getWithMetadata(`robots/www.wsj.com/${day(T)}`); assert.ok(robots);
});
test("helpers", () => {
  assert.equal(storyId("https://a.com/x?utm=1"), storyId("https://a.com/x"));
  assert.equal(assignBeat("Mortgage rates fall", beats), "housing");
  assert.equal(assignBeat("Mortgage rates killed", beats), null);
  assert.equal(outletOf("www.wsj.com", outlets).tier, "priority"); assert.equal(outletOf("blog.cnbc.com", outlets).tier, "national"); assert.equal(outletOf("x.com", outlets).tier, "other");
  assert.equal(ingestSlotId(new Date("2026-12-13T14:07:00Z")), "ingest-20261213T1400"); assert.equal(ingestSlotId(new Date("2026-12-13T14:31:00Z")), "ingest-20261213T1430");
});

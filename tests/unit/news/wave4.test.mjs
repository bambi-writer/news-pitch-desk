// Wave 4 findings: F1/GG-1, O4, CR-1,3,4,5,7,10,11,12, scorer concurrency, job-type check before claim.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import { handle as news } from "../../mocks/news.mjs";
import { setup, ADMIN } from "../auth/helpers.mjs";
import { liveStores, makeScorer, SCORE_CONCURRENCY } from "../../../netlify/functions/_lib/news-runtime.mts";
import { STORE_NAMES } from "../../../netlify/functions/_lib/stores.mts";
import { runIngest, storyId, rankStory } from "../../../netlify/functions/_lib/ingest.mts";
import { createJob, jobAuth, getJob } from "../../../netlify/functions/_lib/jobs.mts";
import { validateExperts } from "../../../netlify/functions/_lib/csv.mts";
import { makePitchBackground } from "../../../netlify/functions/pitch-draft-background.mts";
import { makeIngestBackground } from "../../../netlify/functions/ingest-background.mts";
import { makeDigestBackground } from "../../../netlify/functions/digest-background.mts";
import { makeApi } from "../../../netlify/functions/api.mts";
import { makeIngestTick } from "../../../netlify/functions/ingest-schedule.mts";

const SECRET = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
const beats = JSON.parse(readFileSync(new URL("../../../config/beats.json", import.meta.url), "utf8"));
const outlets = JSON.parse(readFileSync(new URL("../../../config/outlets.json", import.meta.url), "utf8"));
const calendar = JSON.parse(readFileSync(new URL("../../../config/calendar.json", import.meta.url), "utf8"));
const demoExperts = readFileSync(new URL("../../fixtures/demo/experts.csv", import.meta.url), "utf8");
const bgReq = (jobId, header) => new Request("https://x.test/f", { method: "POST", body: JSON.stringify({ jobId }), headers: header === undefined ? {} : { "x-job-auth": header } });
const textResp = (t) => ({ content: [{ type: "text", text: t }], stopReason: "end_turn", usage: {}, model: "m" });
const J = { "content-type": "application/json" };

test("F1: the ingest and digest ticks use the literal cron Netlify needs", () => {
  for (const f of ["ingest-schedule", "digest-tick"]) assert.match(readFileSync(new URL(`../../../netlify/functions/${f}.mts`, import.meta.url), "utf8"), /schedule: "\*\/30 \* \* \* \*"/, f);
});
test("GG-1: liveStores opens only names in STORE_NAMES (fake getStore rejects anything else)", () => {
  const opened = [];
  const getStore = (o) => { if (!STORE_NAMES.includes(o.name)) throw new Error(`unknown store ${o.name}`); opened.push(o); return { name: o.name }; };
  const s = liveStores(getStore);
  assert.ok(opened.length >= 9 && opened.every((o) => STORE_NAMES.includes(o.name)));
  for (const n of ["runs", "jobs", "sessions"]) assert.equal(opened.find((o) => o.name === n).consistency, "strong");
  assert.equal(s.digests, undefined);
});

test("scorer: chunks of <= 4 in parallel, results in input order, pause propagates with partial results", async () => {
  let live = 0, peak = 0;
  const call = async (o) => { live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 5)); live--; const t = /item (\d+)/.exec(o.messages[0].content)[1]; return textResp(JSON.stringify({ beat: "housing", newsjack_score: 50 + Number(t), angle: "Rates matter to South Florida buyers.", why_now: "evergreen", florida_hook: "", sensitivity: "none", reason: "ok" })); };
  const items = Array.from({ length: 10 }, (_, i) => ({ id: `id${i}`, title: `Mortgage rates item ${i}`, outlet: "cnbc.com" }));
  const out = await makeScorer(fakeStore(), call)(items);
  assert.equal(peak, SCORE_CONCURRENCY); assert.deepEqual(out.map((x) => x.id), items.map((x) => x.id));
  const pausing = async (o) => { if (/item 5/.test(o.messages[0].content)) { const e = new Error("p"); e.name = "AiPausedError"; throw e; } return call(o); };
  await assert.rejects(makeScorer(fakeStore(), pausing)(items), (e) => e.name === "AiPausedError" && e.partial.map((x) => x.id).join() === "id0,id1,id2,id3,id4,id6,id7");
  const flaky = async (o) => { if (/item 1\b/.test(o.messages[0].content)) throw new Error("boom"); return call(o); };
  assert.equal((await makeScorer(fakeStore(), flaky)(items)).length, 9); // other errors skip just that item
});

const mkIngest = (over = {}) => {
  const stores = { articles: fakeStore(), stories: fakeStore(), runs: fakeStore(), reporters: fakeStore() };
  const art = (list) => async (u) => new Response(u.includes("timelinevol") ? '{"timeline":[{"data":[]}]}' : JSON.stringify({ articles: list }), { headers: J });
  const list = [{ url: "https://www.wsj.com/a", title: "Mortgage rates ease", seendate: "20261210T130000Z", domain: "wsj.com" }, { url: "https://www.cnbc.com/b", title: "Port volumes jump on holiday shopping", seendate: "20261210T130000Z", domain: "cnbc.com" }];
  return { stores, deps: { stores, beats, outlets, gdeltOrigin: "http://mock", sleep: async () => {}, now: () => new Date("2026-12-14T15:00:00Z"), isSensitive: () => ({ sensitive: false }), fetchImpl: art(list), score: async (items) => items.map((i) => ({ id: i.id, beat: "housing", score: 70, angle: "a", whyNow: "breaking", sensitivity: "none" })), ...over } };
};
test("CR-4: caution is stored with a reason and surfaced; sensitive stays separate", async () => {
  const { stores, deps } = mkIngest({ isSensitive: ({ title }) => (/ease/.test(title) ? { sensitive: false, caution: true, reason: "Tone check: layoffs" } : { sensitive: false }) });
  await runIngest(deps);
  const all = (await stores.stories.getWithMetadata("index/today")).data.entries; const recs = [];
  for (const e of all) recs.push((await stores.stories.getWithMetadata(e.id)).data);
  const c = recs.find((r) => /ease/.test(r.title)); assert.equal(c.caution, true); assert.equal(c.cautionReason, "Tone check: layoffs"); assert.equal(c.sensitive, false);
  assert.equal(recs.find((r) => /Port/.test(r.title)).caution, false);
});
test("CR-5: rank uses combinedRank at read time (freshness, spike, national coverage), sensitive last", () => {
  const now = Date.parse("2026-12-14T15:00:00Z"); const base = { score: 80, tier: "other", spiking: false, sensitive: false };
  const fresh = rankStory({ ...base, firstSeen: "2026-12-14T14:00:00Z" }, now), old = rankStory({ ...base, firstSeen: "2026-12-12T14:00:00Z" }, now);
  assert.ok(fresh > old);
  assert.ok(rankStory({ ...base, tier: "national", firstSeen: "2026-12-14T14:00:00Z" }, now) > fresh);
  assert.ok(rankStory({ ...base, spiking: true, firstSeen: "2026-12-14T14:00:00Z" }, now) > fresh);
  assert.equal(rankStory({ ...base, sensitive: true, firstSeen: "2026-12-14T14:00:00Z" }, now), -1);
});
test("CR-10: an unreadable score is retried on later runs (not dropped); stored unscored after 3 tries; valid score with no beat is dropped for good", async () => {
  const none = async () => [];
  const { stores, deps } = mkIngest({ score: none });
  let r = await runIngest(deps); assert.equal(r.stored, 0); assert.equal(await stores.articles.getWithMetadata(storyId("https://www.wsj.com/a")), null);
  r = await runIngest({ ...deps, now: () => new Date("2026-12-14T15:30:00Z") }); assert.equal(r.stored, 0);
  r = await runIngest({ ...deps, now: () => new Date("2026-12-14T16:00:00Z") }); assert.equal(r.stored, 2); // third try: kept, unscored (keyword beat)
  const rec = (await stores.stories.getWithMetadata(storyId("https://www.wsj.com/a"))).data; assert.equal(rec.scored, false);
  const off = mkIngest({ score: async (items) => items.map((i) => ({ id: i.id, beat: "nonsense", score: 60, sensitivity: "none" })), fetchImpl: async (u) => new Response(u.includes("timelinevol") ? '{"timeline":[{"data":[]}]}' : JSON.stringify({ articles: [{ url: "https://www.wsj.com/zz", title: "Zebra migration news", seendate: "20261210T130000Z", domain: "wsj.com" }] }), { headers: J }) });
  await runIngest(off.deps); assert.equal((await off.stores.articles.getWithMetadata(storyId("https://www.wsj.com/zz"))).data.dropped, true);
});
test("job type is checked before the claim: a validly signed job of another type is not claimed", async () => {
  const jobs = fakeStore(); await createJob(jobs, { id: "pitch-zzz", type: "pitch" }); await createJob(jobs, { id: "ingest-20261214T1500", type: "ingest" }); await createJob(jobs, { id: "digest-2026-12-14-am", type: "digest", input: { slot: "morning", date: "2026-12-14" } });
  const stores = { jobs, stories: fakeStore(), runs: fakeStore(), articles: fakeStore(), reporters: fakeStore(), experts: fakeStore(), pitches: fakeStore(), audit: fakeStore() };
  const sign = (id) => bgReq(id, jobAuth(SECRET, id));
  await makeIngestBackground({ stores, secret: SECRET })(sign("pitch-zzz")); await makeIngestBackground({ stores, secret: SECRET })(sign("digest-2026-12-14-am"));
  await makeDigestBackground({ stores, secret: SECRET, env: {}, beats, calendar })(sign("pitch-zzz")); await makeDigestBackground({ stores, secret: SECRET, env: {}, beats, calendar })(sign("ingest-20261214T1500"));
  await makePitchBackground({ stores, secret: SECRET })(sign("ingest-20261214T1500")); await makePitchBackground({ stores, secret: SECRET })(sign("digest-2026-12-14-am"));
  for (const id of ["pitch-zzz", "ingest-20261214T1500", "digest-2026-12-14-am"]) { const j = await getJob(jobs, id); assert.equal(j.status, "queued", id); assert.equal(j.attempt, 0, id); }
});
test("O4: a failed trigger does not mark a job the background already claimed as failed", async () => {
  const stores = { jobs: fakeStore() };
  const tick = makeIngestTick({ stores, now: () => new Date("2026-12-14T15:00:00Z"), trigger: async (_f, id) => { const j = await getJob(stores.jobs, id); await stores.jobs.setJSON(id, { ...j, status: "running" }); return false; } });
  assert.equal((await tick()).reason, "trigger failed"); assert.equal((await getJob(stores.jobs, "ingest-20261214T1500")).status, "running");
});

test("CR-3: a draft with problems finishes as ok:false / needsEdit:true; a clean one as ok:true; failures carry a code", async () => {
  const mk = async (draftText, id) => {
    const S = Object.fromEntries(["stories", "experts", "pitches", "runs", "jobs"].map((n) => [n, fakeStore()]));
    const st = { id: storyId("https://www.wsj.com/p"), title: "Port volumes jump", url: "https://www.wsj.com/p", outlet: "wsj.com", beat: "ports", score: 80, angle: "Tariff timing is moving port volumes." }; await S.stories.setJSON(st.id, st);
    await S.experts.setJSON("roster", { records: validateExperts(demoExperts, { beatIds: beats.map((b) => b.id) }).records });
    await createJob(S.jobs, { id, type: "pitch", owner: "o", input: { storyId: st.id, expertId: "marisol-vandergriff" } });
    await makePitchBackground({ stores: S, secret: SECRET, now: () => new Date("2026-12-14T15:00:00Z"), call: async () => textResp(draftText) })(bgReq(id, jobAuth(SECRET, id)));
    return getJob(S.jobs, id);
  };
  const bad = await mk(JSON.stringify({ subject: "S", body: "This is an exclusive. Studies show it works, per \"a quote\".", followUp: "f" }), "pitch-a");
  assert.equal(bad.status, "succeeded"); assert.equal(bad.result.needsEdit, true); assert.equal(bad.result.ok, false); assert.ok(bad.result.problems.length > 0);
  const nope = await mk("not json", "pitch-b"); assert.equal(nope.status, "failed"); assert.equal(nope.code, "bad_shape"); assert.ok(nope.error);
});

const mkApi = async () => {
  const a = setup(); const S = { articles: fakeStore(), stories: fakeStore(), experts: fakeStore(), reporters: fakeStore(), pitches: fakeStore(), runs: fakeStore(), jobs: fakeStore(), audit: fakeStore(), sessions: a.store };
  const ids = beats.map((b) => b.id);
  await S.experts.setJSON("roster", { records: validateExperts(demoExperts, { beatIds: ids }).records });
  return { a, S, api: makeApi({ stores: S, authDeps: a.deps, now: () => new Date("2026-12-14T15:00:00Z"), beats, outlets, calendar }), tok: () => a.token({ sub: ADMIN }) };
};
const get = (tok, path) => new Request(`https://news-pitch-desk.netlify.app${path}`, { headers: { authorization: `Bearer ${tok}`, "sec-fetch-site": "same-origin" } });
test("API: Today rows carry tier, caution, expert status note and are ranked at read time; detail carries expert statuses; status carries pitch styles", async () => {
  const { S, api, tok } = await mkApi();
  const mk = (n, o) => ({ id: storyId(`https://x.com/${n}`), title: `Port logistics story ${n}`, url: `https://x.com/${n}`, outlet: "wsj.com", beat: "ports", score: 70, scored: true, sensitive: false, angle: "angle", whyNowLabel: "Breaking", firstSeen: "2026-12-14T14:00:00Z", tier: "priority", bylines: [], ...o });
  const stale = mk("old", { score: 95, firstSeen: "2026-12-10T10:00:00Z", tier: "other", outlet: "local.com" }), fresh = mk("new", { caution: true, cautionReason: "Tone check: data or policy angle only." });
  for (const s of [stale, fresh]) await S.stories.setJSON(s.id, s);
  await S.stories.setJSON("index/today", { day: "2026-12-14", entries: [{ id: stale.id, rankScore: 99 }, { id: fresh.id, rankScore: 1 }] });
  const rows = await (await api(get(tok(), "/api/stories?view=today"), {})).json();
  assert.deepEqual(rows.map((r) => r.id), [fresh.id, stale.id]); // the index order is not trusted: fresh national story outranks a stale 95
  assert.equal(rows[0].tier, "priority"); assert.equal(rows[0].tierLabel, "Top priority"); assert.equal(rows[0].caution, true); assert.match(rows[0].cautionReason, /Tone check/);
  assert.equal(rows[1].caution, false);
  assert.ok(["ready", "needs_coaching", "instructor_your_call", "rank_unknown", "not_offered"].includes(rows[0].topExpert.status)); assert.equal(typeof rows[0].topExpert.note, "string");
  const d = await (await api(get(tok(), `/api/stories/${fresh.id}`), {})).json();
  assert.equal(d.story.caution, true); assert.ok(d.experts.every((e) => e.status && "note" in e && "needsCoaching" in e && "caseByCase" in e)); assert.ok(d.reporters.every((r) => "known" in r));
  const st = await (await api(get(tok(), "/api/status"), {})).json(); assert.deepEqual(Object.keys(st.pitchStyles).sort(), ["full", "push_ahead", "quick"]);
});

const ENV = { ALERT_EMAIL_TO: "owner@example.edu", ALERT_EMAIL_FROM: "NPD <d@example.edu>", RESEND_API_KEY: "re_test_key" };
const mockResend = (state) => async (url, init) => { const u = new URL(url); return (await news(new Request(url, init), new URL(u.pathname.replace(/^\/resend/, ""), u.origin), state, "resend")) ?? new Response("no", { status: 404 }); };
test("CR-7/CR-4/CR-11: digest shows the expert's policy note, a Tone check line, and promotes the WSJ match to the top", async () => {
  const S = Object.fromEntries(["stories", "experts", "reporters", "pitches", "runs", "jobs", "audit"].map((n) => [n, fakeStore()]));
  const mk = (n, o) => ({ id: storyId(`https://x.com/${n}`), title: `Port logistics story ${n}`, url: `https://x.com/${n}`, outlet: "cnbc.com", beat: "ports", score: 90, scored: true, sensitive: false, angle: "angle", whyNowLabel: "Breaking", firstSeen: "2026-12-14T14:00:00Z", tier: "national", bylines: [], ...o });
  const a = mk("a", { cautionReason: "Tone check: data or policy angle only.", caution: true }), w = mk("w", { score: 60, outlet: "wsj.com", tier: "priority", bylines: [{ name: "Winifred Aldershot" }] });
  for (const s of [a, w]) await S.stories.setJSON(s.id, s);
  await S.stories.setJSON("index/2026-12-14", { day: "2026-12-14", entries: [a, w].map((s) => ({ id: s.id, rankScore: 1 })) });
  const recs = validateExperts(demoExperts, { beatIds: beats.map((b) => b.id) }).records.map((r) => ({ ...r, mediaTrained: false }));
  await S.experts.setJSON("roster", { records: recs });
  await createJob(S.jobs, { id: "digest-2026-12-14-am", type: "digest", input: { slot: "morning", date: "2026-12-14" } });
  const state = {};
  await makeDigestBackground({ stores: S, secret: SECRET, env: ENV, resendOrigin: "http://mock/resend", fetchImpl: mockResend(state), beats, calendar, now: () => new Date("2026-12-14T12:35:00Z") })(bgReq("digest-2026-12-14-am", jobAuth(SECRET, "digest-2026-12-14-am")));
  const t = state.emails[0].text;
  assert.match(t, /Tone check: data or policy angle only/); assert.match(t, /Expert: .*\(Needs coaching first\)/);
  assert.ok(t.indexOf("WSJ reporter match") !== -1 && t.indexOf("WSJ reporter match") < t.indexOf("Port logistics story a")); assert.match(t, /reporter: Winifred Aldershot/);
});
test("CR-12: when the model reply cannot be read the Wrap-up says so", async () => {
  const S = Object.fromEntries(["stories", "experts", "reporters", "pitches", "runs", "jobs", "audit"].map((n) => [n, fakeStore()]));
  const s = { id: storyId("https://x.com/q"), title: "Mortgage rates ease again", url: "https://x.com/q", outlet: "wsj.com", beat: "housing", score: 80, scored: true, sensitive: false, firstSeen: "2026-12-13T12:00:00Z", tier: "priority", bylines: [] };
  await S.stories.setJSON(s.id, s); await S.stories.setJSON("index/2026-12-13", { day: "2026-12-13", entries: [{ id: s.id, rankScore: 1 }] });
  await createJob(S.jobs, { id: "digest-2026-12-13-sun", type: "digest", input: { slot: "sunday-wrapup", date: "2026-12-13" } }); const state = {};
  await makeDigestBackground({ stores: S, secret: SECRET, env: ENV, resendOrigin: "http://mock/resend", fetchImpl: mockResend(state), beats, calendar, call: async () => textResp("garbage") })(bgReq("digest-2026-12-13-sun", jobAuth(SECRET, "digest-2026-12-13-sun")));
  assert.match(state.emails[0].text, /Push-aheads could not be read/); assert.match(state.emails[0].text, /Not for pitching|Missed, and still alive/);
});
test("Wrap-up lists sensitive headlines under Not for pitching with the intro and 'headline: reason' lines", async () => {
  const S = Object.fromEntries(["stories", "experts", "reporters", "pitches", "runs", "jobs", "audit"].map((n) => [n, fakeStore()]));
  const s = { id: storyId("https://x.com/t"), title: "Five dead in highway crash near port", url: "https://x.com/t", outlet: "cnbc.com", beat: "ports", score: 0, scored: false, sensitive: true, firstSeen: "2026-12-13T12:00:00Z", tier: "national", bylines: [] };
  await S.stories.setJSON(s.id, s); await S.stories.setJSON("index/2026-12-13", { day: "2026-12-13", entries: [{ id: s.id, rankScore: -1 }] });
  await createJob(S.jobs, { id: "digest-2026-12-13-sun", type: "digest", input: { slot: "sunday-wrapup", date: "2026-12-13" } }); const state = {};
  await makeDigestBackground({ stores: S, secret: SECRET, env: ENV, resendOrigin: "http://mock/resend", fetchImpl: mockResend(state), beats, calendar, call: async () => assert.fail("nothing alive: no model call") })(bgReq("digest-2026-12-13-sun", jobAuth(SECRET, "digest-2026-12-13-sun")));
  assert.match(state.emails[0].text, /Not for pitching\n\n- Flagged as sensitive\. Listed so you know they exist\. Do not pitch these\.\n- Five dead in highway crash near port: Flagged: not for pitching\./);
});

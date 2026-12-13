// Scheduled ticks and background jobs: M1 job auth, idempotency, sensitivity, no-send, digest recipient and content. No live calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import { handle as news } from "../../mocks/news.mjs";
import { createJob, jobAuth, getJob, claimJob, requeueJob } from "../../../netlify/functions/_lib/jobs.mts";
import { storyId, ingestSlotId } from "../../../netlify/functions/_lib/ingest.mts";
import { validateExperts } from "../../../netlify/functions/_lib/csv.mts";
import { makePitchBackground } from "../../../netlify/functions/pitch-draft-background.mts";
import { makeIngestTick } from "../../../netlify/functions/ingest-schedule.mts";
import { makeIngestBackground } from "../../../netlify/functions/ingest-background.mts";
import { makeDigestTick, digestSlot } from "../../../netlify/functions/digest-tick.mts";
import { makeDigestBackground } from "../../../netlify/functions/digest-background.mts";
import { ingestDue } from "../../../netlify/functions/_lib/schedule.mts";

const SECRET = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
const beats = JSON.parse(readFileSync(new URL("../../../config/beats.json", import.meta.url), "utf8"));
const calendar = JSON.parse(readFileSync(new URL("../../../config/calendar.json", import.meta.url), "utf8"));
const demoExperts = readFileSync(new URL("../../fixtures/demo/experts.csv", import.meta.url), "utf8");
const stores = () => Object.fromEntries(["articles", "stories", "experts", "reporters", "pitches", "runs", "jobs", "audit", "digests"].map((n) => [n, fakeStore()]));
const bgReq = (jobId, header) => new Request("https://x.test/.netlify/functions/y", { method: "POST", body: JSON.stringify({ jobId }), headers: header === undefined ? {} : { "x-job-auth": header } });
const textResp = (t) => ({ content: [{ type: "text", text: t }], stopReason: "end_turn", usage: {}, model: "m" });
const story = (n, over = {}) => ({ id: storyId(`https://www.wsj.com/${n}`), title: `Port volumes jump ${n}`, url: `https://www.wsj.com/${n}`, outlet: "wsj.com", beat: "ports", score: 80, scored: true, sensitive: false, angle: "Tariff timing is moving port volumes.", whyNowLabel: "Breaking", firstSeen: "2026-12-14T14:00:00Z", spiking: false, tier: "priority", bylines: [{ name: "Winifred Aldershot" }], ...over });

async function pitchWorld() {
  const S = stores(); const st = story("p1"); await S.stories.setJSON(st.id, st);
  await S.experts.setJSON("roster", { records: validateExperts(demoExperts, { beatIds: beats.map((b) => b.id) }).records });
  const jobId = "pitch-test-1";
  await createJob(S.jobs, { id: jobId, type: "pitch", owner: "owner-1", input: { storyId: st.id, expertId: "marisol-vandergriff", variant: "full" } });
  return { S, st, jobId };
}
const draftJson = JSON.stringify({ subject: "Port volumes: a Florida expert", body: "Hello [Your name]. Marisol Vandergriff can explain tariff timing at ports. Available [confirm availability].", followUp: "One more fact." });

test("pitch background: missing or wrong X-Job-Auth does nothing and the job stays queued (M1)", async () => {
  const { S, jobId } = await pitchWorld(); let calls = 0;
  const run = makePitchBackground({ stores: S, secret: SECRET, call: async () => { calls++; return textResp(draftJson); } });
  for (const h of [undefined, "", "bad", jobAuth(SECRET, "pitch-other")]) assert.equal((await run(bgReq(jobId, h))).status, 202);
  assert.equal(calls, 0); assert.equal((await getJob(S.jobs, jobId)).status, "queued");
  assert.equal((await run(bgReq("pitch-unknown", jobAuth(SECRET, "pitch-unknown")))).status, 202); assert.equal(calls, 0); // no queued record
});
test("pitch background: drafts once, stores it, no contacts reach the model, never emails, counts the cap", async () => {
  const { S, st, jobId } = await pitchWorld(); const sent = []; let prompt = "";
  const run = makePitchBackground({ stores: S, secret: SECRET, now: () => new Date("2026-12-14T15:00:00Z"), call: async (o) => { prompt = o.system + JSON.stringify(o.messages); assert.equal(o.purpose, "pitch"); return textResp(draftJson); } });
  const origFetch = globalThis.fetch; globalThis.fetch = async (u) => { sent.push(String(u)); throw new Error("no network in tests"); };
  try { await run(bgReq(jobId, jobAuth(SECRET, jobId))); await run(bgReq(jobId, jobAuth(SECRET, jobId))); } finally { globalThis.fetch = origFetch; }
  const job = await getJob(S.jobs, jobId); assert.equal(job.status, "succeeded"); assert.equal(job.result.subject, "Port volumes: a Florida expert");
  assert.ok((await S.pitches.getWithMetadata(`${st.id}/${jobId}`)).data.body); assert.ok((await S.pitches.getWithMetadata(`story/${st.id}`)).data.lastAt);
  assert.equal(sent.length, 0);
  assert.ok(!/@example\.edu|marisol\.vandergriff@/.test(prompt)); assert.match(prompt, /Marisol Vandergriff/);
  assert.deepEqual((await S.runs.getWithMetadata("pitch-drafts/2026-12-14")).data.ids, [jobId]);
});
test("pitch background: sensitive story, cap reached, and AI paused all fail the job with a clear message", async () => {
  const a = await pitchWorld(); await a.S.stories.setJSON(a.st.id, { ...a.st, sensitive: true });
  await makePitchBackground({ stores: a.S, secret: SECRET, call: async () => assert.fail("must not call the model") })(bgReq(a.jobId, jobAuth(SECRET, a.jobId)));
  assert.match((await getJob(a.S.jobs, a.jobId)).error, /not for pitching/);
  const t = await pitchWorld(); await t.S.stories.setJSON(t.st.id, { ...t.st, title: "Man killed in shooting at port" });
  await makePitchBackground({ stores: t.S, secret: SECRET, call: async () => assert.fail("keyword rules must stop it") })(bgReq(t.jobId, jobAuth(SECRET, t.jobId)));
  assert.equal((await getJob(t.S.jobs, t.jobId)).status, "failed");
  const b = await pitchWorld(); await b.S.runs.setJSON("pitch-drafts/2026-12-14", { ids: Array.from({ length: 10 }, (_, i) => `j${i}`) });
  await makePitchBackground({ stores: b.S, secret: SECRET, now: () => new Date("2026-12-14T15:00:00Z"), call: async () => assert.fail("cap") })(bgReq(b.jobId, jobAuth(SECRET, b.jobId)));
  assert.match((await getJob(b.S.jobs, b.jobId)).error, /Daily limit/);
  const c = await pitchWorld();
  await makePitchBackground({ stores: c.S, secret: SECRET, now: () => new Date("2026-12-14T15:00:00Z"), call: async () => { const e = new Error("x"); e.name = "AiPausedError"; e.ownerMessage = "AI paused: monthly limit reached"; throw e; } })(bgReq(c.jobId, jobAuth(SECRET, c.jobId)));
  assert.equal((await getJob(c.S.jobs, c.jobId)).error, "AI paused: monthly limit reached");
  assert.deepEqual((await c.S.runs.getWithMetadata("pitch-drafts/2026-12-14")).data.ids, []); // slot given back
});

test("jobs: retry claim accepts a requeued job but not a fresh running one (stale after 90 s)", async () => {
  const S = fakeStore(); await createJob(S, { id: "ingest-1", type: "ingest" });
  const h = jobAuth(SECRET, "ingest-1");
  assert.equal((await claimJob(S, "ingest-1", { secret: SECRET, header: h })).ok, true);
  assert.equal((await claimJob(S, "ingest-1", { secret: SECRET, header: h })).reason, "already running");
  await requeueJob(S, "ingest-1"); assert.equal((await claimJob(S, "ingest-1", { secret: SECRET, header: h })).ok, true);
  const stale = async () => { const j = await getJob(S, "ingest-1"); await S.setJSON("ingest-1", { ...j, updatedAt: new Date(Date.now() - 120_000).toISOString() }); };
  await stale(); assert.equal((await claimJob(S, "ingest-1", { secret: SECRET, header: h })).ok, true); // attempt 3 after a stale run
  await stale(); assert.equal((await claimJob(S, "ingest-1", { secret: SECRET, header: h })).reason, "too many attempts");
  assert.equal((await getJob(S, "ingest-1")).status, "failed");
});

test("ingest tick: honours the cadence (overnight hourly), makes one queued job per slot, hands off to the background function", async () => {
  assert.equal(ingestDue(new Date("2026-12-14T15:00:00Z")), true); assert.equal(ingestDue(new Date("2026-12-14T15:30:00Z")), true); // 10:00 / 10:30 ET
  assert.equal(ingestDue(new Date("2026-12-14T03:30:00Z")), false); assert.equal(ingestDue(new Date("2026-12-14T04:00:00Z")), true); // 22:30 ET skipped, 23:00 ET runs
  const S = stores(); const trig = []; const tick = makeIngestTick({ stores: S, now: () => new Date("2026-12-14T15:00:00Z"), trigger: async (f, id) => (trig.push([f, id]), true) });
  assert.equal((await tick()).started, true); assert.equal((await tick()).reason, "already queued");
  assert.deepEqual(trig, [["ingest-background", "ingest-20261214T1500"]]);
  const off = makeIngestTick({ stores: S, now: () => new Date("2026-12-14T03:30:00Z"), trigger: async () => assert.fail("not due") });
  assert.equal((await off()).reason, "not due");
});
test("ingest background: refuses without job auth; runs once with it and records the result on the job", async () => {
  const S = stores(); const id = ingestSlotId(new Date("2026-12-14T15:00:00Z")); await createJob(S.jobs, { id, type: "ingest" });
  let ran = 0; const run = makeIngestBackground({ stores: S, secret: SECRET, ingestDeps: { score: async () => [], isSensitive: () => ({ sensitive: false }), now: () => new Date("2026-12-14T15:00:00Z"), sleep: async () => {}, gdeltOrigin: "http://mock", articleFetch: undefined, fetchImpl: async (u) => { ran++; return new Response(u.includes("timelinevol") ? '{"timeline":[{"data":[]}]}' : '{"articles":[]}', { headers: { "content-type": "application/json" } }); } } });
  await run(bgReq(id, "bad")); assert.equal(ran, 0);
  await run(bgReq(id, jobAuth(SECRET, id))); assert.equal(ran, 3);
  const j = await getJob(S.jobs, id); assert.equal(j.status, "succeeded"); assert.equal(typeof j.result.durationMs, "number");
  await run(bgReq(id, jobAuth(SECRET, id))); assert.equal(ran, 3); // finished jobs are not re-run
  await run(bgReq("pitch-1", jobAuth(SECRET, "pitch-1"))); assert.equal(ran, 3);
});

test("digest slots: 07:30 daily, 14:30 Mon-Sat, Sunday 17:00 Wrap-up replaces Sunday afternoon; DST-safe", () => {
  const z = (s) => digestSlot(new Date(s));
  assert.equal(z("2026-12-14T12:30:00Z"), "morning"); assert.equal(z("2027-07-14T11:30:00Z"), "morning"); // EST and EDT
  assert.equal(z("2026-12-14T11:30:00Z"), null);
  assert.equal(z("2026-12-14T19:30:00Z"), "afternoon"); assert.equal(z("2026-12-13T19:30:00Z"), null); // Sunday 14:30 ET: no digest
  assert.equal(z("2026-12-13T22:00:00Z"), "sunday-wrapup"); assert.equal(z("2027-07-11T21:00:00Z"), "sunday-wrapup");
  assert.equal(z("2026-12-14T22:00:00Z"), null); assert.equal(z("2026-12-13T12:30:00Z"), "morning"); // Sunday morning still sends
});
test("digest tick: one claim per slot, queued job, trigger", async () => {
  const S = stores(); const trig = []; const tick = makeDigestTick({ stores: S, now: () => new Date("2026-12-14T12:35:00Z"), trigger: async (f, id) => (trig.push([f, id]), true) });
  assert.equal((await tick()).started, true); assert.equal((await tick()).reason, "already claimed");
  assert.deepEqual(trig, [["digest-background", "digest-2026-12-14-am"]]);
  assert.equal((await S.runs.getWithMetadata("digest/2026-12-14-am")).data.slot, "morning");
  assert.equal((await getJob(S.jobs, "digest-2026-12-14-am")).input.date, "2026-12-14");
  assert.equal((await makeDigestTick({ stores: S, now: () => new Date("2026-12-14T16:00:00Z") })()).reason, "no slot");
});

function mockResend(state) {
  return async (url, init) => { const u = new URL(url); const r = new Request(url, init); return (await news(r, new URL(u.pathname.replace(/^\/resend/, ""), u.origin), state, "resend")) ?? new Response("no", { status: 404 }); };
}
const ENV = { ALERT_EMAIL_TO: "owner@example.edu", ALERT_EMAIL_FROM: "News Pitch Desk <digest@example.edu>", RESEND_API_KEY: "re_test_key" };
async function digestWorld(slotDate = "2026-12-14", code = "am", slot = "morning") {
  const S = stores(); const items = [story("d1"), story("d2", { title: "Mortgage rates ease", beat: "housing", score: 75 }), story("d3", { title: "Five dead in highway crash near port", sensitive: true, score: 0, scored: false, angle: "" })];
  for (const s of items) await S.stories.setJSON(s.id, s);
  await S.stories.setJSON(`index/${slotDate}`, { day: slotDate, entries: items.map((s, i) => ({ id: s.id, rankScore: 90 - i })) });
  await S.experts.setJSON("roster", { records: validateExperts(demoExperts, { beatIds: beats.map((b) => b.id) }).records });
  const id = `digest-${slotDate}-${code}`; await createJob(S.jobs, { id, type: "digest", input: { slot, date: slotDate } });
  return { S, id, items };
}
test("morning digest: only ALERT_EMAIL_TO, headlines/links/names only, sensitive story excluded, GDELT credit, plain-text part, sent once", async () => {
  const { S, id } = await digestWorld(); const state = {}; let sleeps = 0;
  const run = makeDigestBackground({ stores: S, secret: SECRET, env: ENV, resendOrigin: "http://mock/resend", fetchImpl: mockResend(state), sleep: async () => { sleeps++; }, beats, calendar, call: async () => assert.fail("no AI in a regular digest") });
  await run(bgReq(id, jobAuth(SECRET, id))); await run(bgReq(id, jobAuth(SECRET, id)));
  assert.equal(state.emails.length, 1); const m = state.emails[0];
  assert.deepEqual(m.to, ["owner@example.edu"]); assert.match(m.subject, /Morning/); assert.equal(m.idempotencyKey, "digest:morning:2026-12-14");
  assert.match(m.html, /Port volumes jump d1/); assert.ok(!/dead in highway/i.test(m.html + m.text));
  assert.match(m.text, /GDELT Project/); assert.match(m.html, /https:\/\/news-pitch-desk\.netlify\.app\/stories\//); assert.match(m.text, /Expert:/);
  assert.ok(!/@example\.edu|555-|notes/i.test(m.html.replace("owner@example.edu", "")));
  assert.equal((await S.runs.getWithMetadata("digest/2026-12-14-am")).data.status, "sent");
  assert.equal((await getJob(S.jobs, id)).status, "succeeded");
  const audit = (await S.audit.getWithMetadata("recent")).data.entries; assert.equal(audit[0].event, "digest"); assert.ok(!JSON.stringify(audit).includes("owner@"));
});
test("digest: a Resend outage is retried by the platform and still sends exactly once (idempotency key)", async () => {
  const { S, id } = await digestWorld(); const state = {}; state.news = { resend: "500" };
  const run = makeDigestBackground({ stores: S, secret: SECRET, env: ENV, resendOrigin: "http://mock/resend", fetchImpl: mockResend(state), sleep: async () => {}, beats, calendar });
  await assert.rejects(run(bgReq(id, jobAuth(SECRET, id))), /Resend 500/);
  assert.equal((await getJob(S.jobs, id)).status, "queued"); assert.equal(state.emails?.length ?? 0, 0);
  state.news.resend = "ok"; await run(bgReq(id, jobAuth(SECRET, id)));
  assert.equal(state.emails.length, 1); assert.equal((await getJob(S.jobs, id)).status, "succeeded");
});
test("digest: unconfigured email fails the job without retry; a bad ALERT_EMAIL_TO list is refused", async () => {
  for (const env of [{}, { ...ENV, ALERT_EMAIL_TO: "a@x.edu,b@y.com" }]) {
    const { S, id } = await digestWorld(); const state = {};
    await makeDigestBackground({ stores: S, secret: SECRET, env, resendOrigin: "http://mock/resend", fetchImpl: mockResend(state), beats, calendar })(bgReq(id, jobAuth(SECRET, id)));
    assert.equal((await getJob(S.jobs, id)).status, "failed"); assert.equal(state.emails?.length ?? 0, 0);
  }
});
test("digest background refuses bad job auth and non-digest job ids", async () => {
  const { S, id } = await digestWorld(); const state = {};
  const run = makeDigestBackground({ stores: S, secret: SECRET, env: ENV, resendOrigin: "http://mock/resend", fetchImpl: mockResend(state), beats, calendar });
  await run(bgReq(id, "bad")); await run(bgReq(id)); assert.equal(state.emails?.length ?? 0, 0); assert.equal((await getJob(S.jobs, id)).status, "queued");
});
test("Sunday Wrap-up: Pitched vs Missed, push-aheads only for live missed stories, sensitive under Not for pitching, dates only from FRED/calendar", async () => {
  const day = "2026-12-13"; const S = stores();
  const missed = story("w1", { title: "Mortgage rates ease again", beat: "housing", firstSeen: "2026-12-13T12:00:00Z" });
  const pitched = story("w2", { title: "Port volumes jump w2", firstSeen: "2026-12-13T12:00:00Z" });
  const faded = story("w3", { title: "Old inflation story", beat: "inflation", firstSeen: "2026-12-10T12:00:00Z" });
  const tragic = story("w4", { title: "Five dead in highway crash near port", sensitive: true, score: 0, scored: false, firstSeen: "2026-12-13T12:00:00Z" });
  for (const s of [missed, pitched, faded, tragic]) await S.stories.setJSON(s.id, s);
  await S.stories.setJSON(`index/${day}`, { day, entries: [missed, pitched, faded, tragic].map((s, i) => ({ id: s.id, rankScore: 90 - i })) });
  await S.pitches.setJSON(`story/${pitched.id}`, { lastAt: "x" });
  await S.runs.setJSON("fred-upcoming", { fetchedAt: "2026-12-12T00:00:00Z", hooks: [{ date: "2026-12-16", name: "Consumer Price Index", beat: "inflation" }] });
  await S.experts.setJSON("roster", { records: validateExperts(demoExperts, { beatIds: beats.map((b) => b.id) }).records });
  const id = `digest-${day}-sun`; await createJob(S.jobs, { id, type: "digest", input: { slot: "sunday-wrapup", date: day } });
  let sentToModel = "";
  const call = async (o) => { sentToModel = JSON.stringify(o.messages); return textResp(JSON.stringify({ pushAheads: [
    { storyId: missed.id, options: [{ type: "scheduled_tie", angle: "Tie to Wednesday's CPI release", expertId: "", reporters: ["Winifred Aldershot"], pitchBy: "Monday noon", whyItCanStillWork: "Rates still moving", tieDate: "2026-12-16" }, { type: "scheduled_tie", angle: "Invented date", tieDate: "2026-12-30" }] },
    { storyId: tragic.id, options: [{ type: "next_day", angle: "Should never appear" }] }], mondayChecklist: ["Call the WSJ housing reporter"] })); };
  const state = {};
  await makeDigestBackground({ stores: S, secret: SECRET, env: ENV, resendOrigin: "http://mock/resend", fetchImpl: mockResend(state), beats, calendar, call, now: () => new Date("2026-12-13T22:00:00Z") })(bgReq(id, jobAuth(SECRET, id)));
  const m = state.emails[0]; assert.match(m.subject, /Sunday Wrap-up/); assert.deepEqual(m.to, ["owner@example.edu"]);
  assert.match(m.text, /Pitched this weekend[\s\S]*Port volumes jump w2/); assert.match(m.text, /Tie to Wednesday's CPI release/); assert.match(m.text, /ties to 2026-12-16/);
  assert.ok(!/Invented date|Should never appear/.test(m.text)); assert.match(m.text, /Not for pitching[\s\S]*Five dead/); assert.match(m.text, /Let it go[\s\S]*Old inflation story/);
  assert.match(m.text, /Coming up this week[\s\S]*2026-12-16: Consumer Price Index/); assert.match(m.text, /Call the WSJ housing reporter/);
  assert.ok(!/Five dead|Old inflation/.test(sentToModel)); assert.ok(!/@example\.edu/.test(sentToModel + m.text.replace("owner@example.edu", "")));
});
test("Wrap-up still goes out when AI is paused, with a note and no push-aheads", async () => {
  const day = "2026-12-13"; const S = stores(); const s = story("w9", { title: "Mortgage rates ease again", beat: "housing", firstSeen: "2026-12-13T12:00:00Z" });
  await S.stories.setJSON(s.id, s); await S.stories.setJSON(`index/${day}`, { day, entries: [{ id: s.id, rankScore: 1 }] });
  const id = `digest-${day}-sun`; await createJob(S.jobs, { id, type: "digest", input: { slot: "sunday-wrapup", date: day } }); const state = {};
  await makeDigestBackground({ stores: S, secret: SECRET, env: ENV, resendOrigin: "http://mock/resend", fetchImpl: mockResend(state), beats, calendar, call: async () => { const e = new Error("x"); e.name = "AiPausedError"; e.ownerMessage = "AI paused: monthly limit reached"; throw e; } })(bgReq(id, jobAuth(SECRET, id)));
  assert.equal(state.emails.length, 1); assert.match(state.emails[0].text, /AI paused: monthly limit reached/); assert.ok(!/Push-aheads\n/.test(state.emails[0].text));
});

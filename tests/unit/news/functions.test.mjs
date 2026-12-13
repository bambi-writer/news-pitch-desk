// Data endpoints, run with the REAL requireAuth (Garnet's helper + mock Supabase), fake Blobs, injected Claude/FRED/trigger. No live calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, ADMIN, USER, ORIGIN } from "../auth/helpers.mjs";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import { makeApi } from "../../../netlify/functions/api.mts";
import { makeImport } from "../../../netlify/functions/experts-import.mts";
import { makeJobs } from "../../../netlify/functions/jobs.mts";
import { makePitchStart } from "../../../netlify/functions/pitch-draft.mts";
import { storyId } from "../../../netlify/functions/_lib/ingest.mts";
import { parseCsv } from "../../../netlify/functions/_lib/csv.mts";
import { readFileSync } from "node:fs";

const beats = JSON.parse(readFileSync(new URL("../../../config/beats.json", import.meta.url), "utf8"));
const outlets = JSON.parse(readFileSync(new URL("../../../config/outlets.json", import.meta.url), "utf8"));
const calendar = JSON.parse(readFileSync(new URL("../../../config/calendar.json", import.meta.url), "utf8"));
const demoExperts = readFileSync(new URL("../../fixtures/demo/experts.csv", import.meta.url), "utf8");
const demoReporters = readFileSync(new URL("../../fixtures/demo/reporters.csv", import.meta.url), "utf8");
const NOW = new Date("2026-12-14T15:00:00Z"); // Monday 10:00 ET, inside the holiday season

export function world() {
  const a = setup();
  const stores = { articles: fakeStore(), stories: fakeStore(), experts: fakeStore(), reporters: fakeStore(), pitches: fakeStore(), runs: fakeStore(), jobs: fakeStore(), audit: fakeStore(), sessions: a.store, digests: fakeStore() };
  const base = { stores, authDeps: a.deps, now: () => NOW };
  return { a, stores, base, admin: () => a.token({ sub: ADMIN }), user: () => a.token({ sub: USER, role: "user", sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }), aal1: () => a.token({ sub: ADMIN, aal: "aal1", sessionId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }) };
}
export const req = (token, path, { method = "GET", body, type } = {}) => {
  const h = new Headers({ "sec-fetch-site": "same-origin" });
  if (token) h.set("authorization", `Bearer ${token}`);
  if (type) h.set("content-type", type);
  return new Request(`${ORIGIN}${path}`, { method, headers: h, body });
};

export async function seedStories(stores) {
  const mk = (n, over) => ({ id: storyId(`https://www.wsj.com/${n}`), title: `Mortgage rates ease story ${n}`, url: `https://www.wsj.com/${n}`, outlet: "wsj.com", beat: "housing", score: 80, scored: true, sensitive: false, sensitiveReason: "", angle: "A finance professor can explain what lower rates mean for South Florida buyers.", whyNowLabel: "Scheduled release", firstSeen: "2026-12-14T14:00:00Z", spiking: false, tier: "priority", bylines: [{ name: "Winifred Aldershot" }, { name: "Newly Found" }], ...over });
  const list = [mk("a"), mk("b", { title: "Port volumes jump", beat: "ports", outlet: "cnbc.com", tier: "national", score: 70, bylines: [] }), mk("c", { title: "Five dead in highway crash near port", beat: "ports", sensitive: true, sensitiveReason: "Death", score: 0, scored: false, angle: "", bylines: [] })];
  for (const s of list) await stores.stories.setJSON(s.id, s);
  const entries = list.map((s, i) => ({ id: s.id, rankScore: 100 - i * 10 }));
  await stores.stories.setJSON("index/today", { day: "2026-12-14", entries });
  await stores.stories.setJSON("index/2026-12-14", { day: "2026-12-14", entries });
  return list;
}
const seedRosters = async (stores) => {
  const { validateExperts, validateReporters } = await import("../../../netlify/functions/_lib/csv.mts");
  const ids = beats.map((b) => b.id);
  await stores.experts.setJSON("roster", { records: validateExperts(demoExperts, { beatIds: ids }).records });
  await stores.reporters.setJSON("imported", { records: validateReporters(demoReporters, { beatIds: ids }).records });
};

const ENDPOINTS = (w) => [
  [makeApi({ ...w.base, beats, outlets, calendar }), "/api/stories?view=today"], [makeApi({ ...w.base, beats, outlets, calendar }), "/api/stories/" + "a".repeat(32)],
  [makeApi({ ...w.base, beats, outlets, calendar }), "/api/coming-up"], [makeApi({ ...w.base, beats, outlets, calendar }), "/api/status"],
  [makeJobs(w.base), "/api/jobs/pitch-x"],
];

test("every data endpoint: no token 401; role user 403 with no data; aal1 super_admin 403", async () => {
  const w = world(); await seedStories(w.stores); await seedRosters(w.stores);
  for (const [h, path] of ENDPOINTS(w)) {
    assert.equal((await h(req(null, path), {})).status, 401, path);
    const u = await h(req(w.user(), path), {}); assert.equal(u.status, 403, path);
    const body = await u.text(); assert.ok(!/Mortgage|Port volumes|Winifred/.test(body), path);
    assert.equal((await h(req(w.aal1(), path), {})).status, 403, path);
  }
  const imp = makeImport({ ...w.base, beatIds: beats.map((b) => b.id) });
  for (const p of ["/api/experts/import", "/api/reporters/import"]) { assert.equal((await imp(req(w.user(), p, { method: "POST", body: demoExperts, type: "text/csv" }), {})).status, 403); assert.equal((await imp(req(null, p, { method: "POST", body: "x", type: "text/csv" }), {})).status, 401); }
  const ps = makePitchStart(w.base);
  assert.equal((await ps(req(w.user(), "/api/pitch-drafts", { method: "POST", body: "{}", type: "application/json" }), {})).status, 403);
  assert.deepEqual(await w.stores.experts.getWithMetadata("roster").then((r) => r.data.records.length > 0), true); // still intact
});
test("responses carry the B11 headers and no CORS", async () => {
  const w = world(); const r = await makeApi({ ...w.base, beats, outlets, calendar })(req(w.admin(), "/api/status"), {});
  assert.equal(r.headers.get("cache-control"), "no-store"); assert.equal(r.headers.get("x-content-type-options"), "nosniff"); assert.match(r.headers.get("content-type"), /application\/json/);
  assert.equal([...r.headers.keys()].some((k) => k.startsWith("access-control-")), false);
});

test("today view: ranked, sensitive card flagged with no angle or expert, angle + expert name + why-now on normal cards, no contacts", async () => {
  const w = world(); await seedStories(w.stores); await seedRosters(w.stores);
  const r = await makeApi({ ...w.base, beats, outlets, calendar })(req(w.admin(), "/api/stories?view=today"), {});
  assert.equal(r.status, 200); const rows = await r.json();
  assert.deepEqual(rows.map((x) => x.rank), [1, 2, 3]);
  assert.equal(rows[0].whyNow, "Scheduled release"); assert.match(rows[0].angle, /finance professor/);
  const flagged = rows.find((x) => x.sensitive); assert.equal(flagged.angle, ""); assert.equal(flagged.topExpert, null); assert.equal(flagged.sensitiveReason, "Death");
  assert.ok(rows.some((x) => x.topExpert?.name));
  assert.ok(!JSON.stringify(rows).includes("@example.edu"));
});
test("story detail: WSJ first with Top priority, 'New to you' via known:false, experts without contacts, sensitive has nothing", async () => {
  const w = world(); const [a, , c] = await seedStories(w.stores); await seedRosters(w.stores);
  const api = makeApi({ ...w.base, beats, outlets, calendar });
  const d = await (await api(req(w.admin(), `/api/stories/${a.id}`), {})).json();
  assert.equal(d.reporters[0].tier, "Top priority"); assert.ok(d.reporters.every((x, i, arr) => i === 0 || arr[i - 1].tier === "Top priority" || x.tier !== "Top priority"));
  assert.equal(d.reporters.find((x) => x.name === "Newly Found").known, false); assert.equal(d.reporters.find((x) => x.name === "Winifred Aldershot").known, true);
  assert.equal(d.wsj.priority, true); assert.ok(d.wsj.reporters.length >= 1);
  assert.ok(d.angles.length >= 4 && d.angles[0].type === "scoring");
  assert.ok(d.experts.length >= 1 && d.experts.every((e) => e.id && e.name && !("email" in e) && !("phone" in e)));
  assert.ok(!JSON.stringify(d).includes("@example.edu"));
  const s = await (await api(req(w.admin(), `/api/stories/${c.id}`), {})).json();
  assert.deepEqual([s.story.sensitive, s.angles, s.experts, s.reporters], [true, [], [], []]);
  assert.equal((await api(req(w.admin(), "/api/stories/nothex"), {})).status, 404);
  assert.equal((await api(req(w.admin(), `/api/stories/${"b".repeat(32)}`), {})).status, 404);
  assert.equal((await api(req(w.admin(), "/api/stories/x", { method: "POST" }), {})).status, 405);
});
test("coming up: FRED fetched once when the cache is missing/stale, calendar key dates, no invented dates", async () => {
  const w = world(); await seedRosters(w.stores); let calls = 0;
  const fetchFred = async () => { calls++; return { ok: true, hooks: [{ date: "2026-12-16", name: "Consumer Price Index", beat: "inflation" }, { date: "2026-12-01", name: "Past", beat: "economy" }] }; };
  const api = makeApi({ ...w.base, env: { FRED_API_KEY: "test-key-not-real" }, beats, outlets, calendar, fetchFred });
  const items = await (await api(req(w.admin(), "/api/coming-up"), {})).json();
  assert.equal(calls, 1);
  assert.ok(items.some((i) => i.source === "FRED" && i.title === "Consumer Price Index" && i.date === "2026-12-16"));
  assert.ok(items.some((i) => i.source === "calendar" && /Last Saturday before Christmas/.test(i.title)));
  assert.ok(items.every((i) => i.date >= "2026-12-14") && items.every((i, k, arr) => !k || arr[k - 1].date <= i.date));
  await api(req(w.admin(), "/api/coming-up"), {}); assert.equal(calls, 1); // cached in runs/fred-upcoming
  const noKey = world(); const none = await (await makeApi({ ...noKey.base, env: {}, beats, outlets, calendar })(req(noKey.admin(), "/api/coming-up"), {})).json();
  assert.ok(none.every((i) => i.source === "calendar"));
});
test("status: feed delayed banner and draft cap message", async () => {
  const w = world();
  await w.stores.runs.setJSON("gdelt-backoff", { failures: 1, until: "2026-12-14T16:00:00Z" });
  const s = await (await makeApi({ ...w.base, beats, outlets, calendar })(req(w.admin(), "/api/status"), {})).json();
  assert.equal(s.newsFeedMessage, "News feed delayed"); assert.equal(s.draftCap.limit, 10); assert.equal(s.attribution.url, "https://www.gdeltproject.org/");
});

test("import: type, size, UTF-8, atomic save, contact columns, dry run, one in flight, audit counts only", async () => {
  const w = world(); const imp = makeImport({ ...w.base, beatIds: beats.map((b) => b.id) }); const tok = w.admin();
  assert.equal((await imp(req(tok, "/api/experts/import", { method: "POST", body: "x", type: "application/json" }), {})).status, 415);
  assert.equal((await imp(req(tok, "/api/experts/import", { method: "POST", body: "x".repeat(1_000_001), type: "text/csv" }), {})).status, 413);
  assert.equal((await imp(req(tok, "/api/experts/import", { method: "POST", body: new Uint8Array([0x6e, 0xff]), type: "text/csv" }), {})).status, 400);
  assert.equal((await imp(req(tok, "/api/experts/import", { method: "GET" }), {})).status, 405);
  const dry = await (await imp(req(tok, "/api/experts/import?dryRun=1", { method: "POST", body: demoExperts, type: "text/csv; charset=utf-8" }), {})).json();
  assert.equal(dry.imported, 0); assert.ok(dry.valid > 0); assert.equal(await w.stores.experts.getWithMetadata("roster"), null);
  const ok = await (await imp(req(tok, "/api/experts/import", { method: "POST", body: demoExperts, type: "text/csv" }), {})).json();
  assert.equal(ok.imported, ok.valid); assert.deepEqual(ok.unknownColumns, []);
  const saved = (await w.stores.experts.getWithMetadata("roster")).data; assert.equal(saved.count, ok.imported); assert.ok(saved.records[0].mediaTrained !== undefined);
  const bad = await (await imp(req(tok, "/api/experts/import", { method: "POST", body: "name,beats\nAmy Test,nope\n", type: "text/csv" }), {})).json();
  assert.equal(bad.imported, 0); assert.equal(bad.rejected[0].code, "unknown_beat"); assert.ok(!JSON.stringify(bad).includes("Amy"));
  assert.equal((await w.stores.experts.getWithMetadata("roster")).data.count, saved.count); // nothing valid: current list unchanged
  const rep = await (await imp(req(tok, "/api/reporters/import", { method: "POST", body: "name,outlet,domain,beats,email\nPat Madeup,WSJ,wsj.com,housing,p@x.com\n", type: "text/plain" }), {})).json();
  assert.equal(rep.note, "Contact columns were not imported."); assert.ok(!JSON.stringify((await w.stores.reporters.getWithMetadata("imported")).data).includes("p@x.com"));
  await w.stores.runs.setJSON("import-lock/experts", { at: NOW.getTime() });
  assert.equal((await imp(req(tok, "/api/experts/import", { method: "POST", body: demoExperts, type: "text/csv" }), {})).status, 409);
  const audits = (await w.stores.audit.getWithMetadata("recent")).data.entries; assert.ok(audits.length >= 2);
  assert.ok(!JSON.stringify(audits).includes("Amy") && !JSON.stringify(audits).includes("example.edu"));
});

test("pitch start: refuses a sensitive story with 409, enforces cap and one active job, returns 202 {jobId}, never sends anything", async () => {
  const w = world(); const [a, , c] = await seedStories(w.stores); await seedRosters(w.stores);
  const triggers = []; const ps = makePitchStart({ ...w.base, trigger: async (fn, id) => { triggers.push([fn, id]); return true; } });
  const post = (storyId) => ps(req(w.admin(), "/api/pitch-drafts", { method: "POST", body: JSON.stringify({ storyId }), type: "application/json" }), {});
  const s = await post(c.id); assert.equal(s.status, 409); assert.equal((await s.json()).code, "not_for_pitching"); assert.equal(triggers.length, 0);
  assert.equal((await ps(req(w.admin(), "/api/pitch-drafts", { method: "POST", body: "{", type: "application/json" }), {})).status, 400);
  assert.equal((await post("nothex")).status, 400);
  const ok = await post(a.id); assert.equal(ok.status, 202); const { jobId } = await ok.json();
  assert.deepEqual(triggers, [["pitch-draft-background", jobId]]);
  const job = (await w.stores.jobs.getWithMetadata(jobId)).data; assert.equal(job.status, "queued"); assert.equal(job.owner, ADMIN);
  assert.equal((await post(a.id)).status, 409); // one active job
  const cap = world(); await seedStories(cap.stores); await cap.stores.runs.setJSON("pitch-drafts/2026-12-14", { ids: Array.from({ length: 10 }, (_, i) => `j${i}`) });
  const capped = await makePitchStart({ ...cap.base, trigger: async () => true })(req(cap.admin(), "/api/pitch-drafts", { method: "POST", body: JSON.stringify({ storyId: a.id }), type: "application/json" }), {});
  assert.equal(capped.status, 429); assert.match((await capped.json()).error, /Daily limit reached/);
  const fail = world(); await seedStories(fail.stores);
  assert.equal((await makePitchStart({ ...fail.base, trigger: async () => false })(req(fail.admin(), "/api/pitch-drafts", { method: "POST", body: JSON.stringify({ storyId: a.id }), type: "application/json" }), {})).status, 502);
});
test("jobs endpoint: returns the public job; unknown 404", async () => {
  const w = world(); await w.stores.jobs.setJSON("pitch-1", { id: "pitch-1", type: "pitch", status: "succeeded", attempt: 1, owner: ADMIN, input: { secret: "x" }, result: { subject: "S" }, createdAt: "d", updatedAt: "d" });
  const j = makeJobs(w.base);
  const r = await (await j(req(w.admin(), "/api/jobs/pitch-1"), {})).json(); assert.equal(r.result.subject, "S"); assert.ok(!("input" in r) && !("owner" in r));
  assert.equal((await j(req(w.admin(), "/api/jobs/nope"), {})).status, 404);
  assert.equal((await j(req(w.admin(), "/api/jobs/../x"), {})).status, 404);
});

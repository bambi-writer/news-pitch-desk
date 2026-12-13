import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import { parseCsv, decodeUtf8, validateExperts, validateReporters, safeCell, toCsv, CsvError, MAX_BYTES } from "../../../netlify/functions/_lib/csv.mts";
import { matchExperts, eligibility } from "../../../netlify/functions/_lib/matching.mts";
import { jobAuth, verifyJobAuth, createJob, claimJob, finishJob, failJob, publicJob, getJob, setProgress, claimRun, MAX_ATTEMPTS } from "../../../netlify/functions/_lib/jobs.mts";

const beatIds = ["ports", "housing", "inflation"];
test("csv: quotes, CRLF, BOM, blank lines", () => {
  assert.deepEqual(parseCsv('﻿a,b\r\n"x, ""y""",2\r\n\r\n'), [["a", "b"], ['x, "y"', "2"]]);
});
test("csv: caps and malformed input are rejected", () => {
  assert.throws(() => parseCsv("a".repeat(MAX_BYTES + 1)), CsvError);
  assert.throws(() => parseCsv('a,"b'), CsvError);
  assert.throws(() => parseCsv("a,b\u0000"), CsvError);
  assert.throws(() => parseCsv("a" + ",a".repeat(35)), CsvError);
  assert.doesNotThrow(() => parseCsv("a" + ",a".repeat(25)));
  assert.throws(() => parseCsv(Array.from({ length: 5005 }, () => "x").join("\n")), CsvError);
  assert.throws(() => parseCsv("x".repeat(1001)), CsvError);
  assert.doesNotThrow(() => parseCsv("x".repeat(1000)));
  assert.throws(() => parseCsv('a,b"c"'), CsvError);
});
test("csv: invalid UTF-8, NUL and BOM", () => {
  assert.throws(() => decodeUtf8(new Uint8Array([0x61, 0xff, 0xfe])), CsvError);
  assert.equal(decodeUtf8(new Uint8Array([0xef, 0xbb, 0xbf, 0x61])), "a");
  assert.throws(() => decodeUtf8(new Uint8Array(MAX_BYTES + 1)), CsvError);
});
test("csv: formula cells get a leading quote on export (never stripped)", () => {
  assert.equal(safeCell("=HYPERLINK(1)"), "'=HYPERLINK(1)"); assert.equal(safeCell("+1,2"), `"'+1,2"`); assert.equal(safeCell("@x"), "'@x"); assert.equal(safeCell("-5"), "'-5"); assert.equal(safeCell("\tx"), "'\tx"); assert.equal(safeCell("ok"), "ok");
  assert.equal(toCsv(["name"], [{ name: "=cmd|' /C calc'!A0" }]).split("\n")[1], "'=cmd|' /C calc'!A0");
});
const hdr = "name,title,rank,department,profile_url,email,phone,expertise,beats,media_ready,media_trained,media_bio,notes\n";
test("experts import: valid, rank and media_trained, reject codes without cell contents", () => {
  const r = validateExperts(hdr + [
    '"Jane Example","Professor","Professor","Marketing","https://example.edu/f/jane","jane@example.edu","","dynamic pricing; consumer behavior","housing;ports","yes","yes","",""',
    '"Jane Example","Professor","","","","","","","","","","",""',
    '"Bob","Professor","","","","","","","nope","","","",""',
    '"Cy","Professor","","","http://x","","","","","","","",""',
    '"Di","Professor","","","","bad-email","","","","","","",""',
    '"Ed","Professor","","","","","","","","maybe","","",""', ",,,,,,,,,,,,"].join("\n"), { beatIds });
  assert.equal(r.records.length, 1); assert.equal(r.records[0].mediaReady, true); assert.equal(r.records[0].mediaTrained, true); assert.equal(r.records[0].rank, "Professor");
  assert.deepEqual(r.rejected.map((x) => [x.row, x.code]), [[3, "duplicate"], [4, "unknown_beat"], [5, "bad_url"], [6, "bad_email"], [7, "bad_yes_no"], [8, "missing_name"]]);
  assert.ok(!JSON.stringify(r.rejected).includes("Bob") && !JSON.stringify(r.rejected).includes("nope"));
  assert.throws(() => validateExperts("title\nx", { beatIds }), CsvError);
  assert.deepEqual(validateExperts("name,favorite_color\nAmy Test,blue", { beatIds }).unknownColumns, ["favorite_color"]);
  assert.equal(validateExperts("name\nAmy Test", { beatIds }).records[0].mediaTrained, false);
});
test("reporters import drops contact columns and says so", () => {
  const r = validateReporters("name,outlet,domain,beats,email,phone,twitter,notes\nPat Madeup,WSJ,www.wsj.com,housing,p@x.com,555,@pat,likes data\n", { beatIds });
  assert.equal(r.records[0].id, "pat-madeup@wsj.com"); assert.ok(!JSON.stringify(r.records).match(/p@x\.com|555|@pat/));
  assert.equal(r.contactColumnsDropped, true); assert.deepEqual(r.unknownColumns, []);
});

const experts = [
  { id: "a", title: "Professor", expertise: ["port logistics", "supply chain"], beats: ["ports"], mediaTrained: true },
  { id: "b", title: "Instructor", expertise: ["port logistics"], beats: ["ports"], mediaTrained: true },
  { id: "c", title: "Associate Professor", expertise: ["port logistics"], beats: ["ports"], mediaTrained: false },
  { id: "d", title: "Professor", expertise: ["poetry"], beats: ["other"], mediaTrained: true },
  { id: "e", title: "Lecturer", expertise: ["port logistics"], beats: ["ports"], mediaTrained: true },
  { id: "f", title: "Adjunct Professor", expertise: ["port logistics"], beats: ["ports"], mediaTrained: true },
  { id: "g", title: "Professor Emeritus", expertise: ["port logistics"], beats: ["ports"], mediaTrained: true },
  { id: "h", title: "", rank: "Professor", expertise: ["port logistics"], beats: ["ports"], mediaTrained: true, mediaReady: false },
];
test("matching: FAU policy via expertStatus (ready first, coaching, your call, never offered), media_trained not media_ready", () => {
  const story = { title: "Port logistics costs climb as shippers front-load", beat: "ports" };
  const m = matchExperts(story, experts, 10);
  assert.deepEqual(m.map((x) => x.id), ["a", "h", "c", "b", "e", "f", "g"]); // d is unrelated
  const by = Object.fromEntries(m.map((x) => [x.id, x]));
  assert.equal(by.a.status, "ready"); assert.equal(by.a.note, "");
  assert.equal(by.h.status, "ready"); // rank column used when title is blank
  assert.equal(by.c.status, "needs_coaching"); assert.match(by.c.note, /coaching first/); assert.equal(by.c.needsCoaching, true);
  assert.equal(by.b.status, "instructor_your_call"); assert.equal(by.b.caseByCase, true);
  for (const id of ["e", "f", "g"]) { assert.equal(by[id].status, "not_offered", id); assert.equal(by[id].notOffered, true); }
  assert.deepEqual(m, matchExperts(story, experts, 10));
  assert.match(m[0].matchReason, /port logistics/);
  assert.equal(matchExperts(story, experts, 1).length, 1);
  assert.deepEqual(matchExperts({ ...story, sensitive: true }, experts), []);
  assert.equal(eligibility({ title: "Assistant Professor", mediaTrained: "yes" }).ready, true);
  assert.equal(eligibility({ title: "Assistant Professor" }).needsCoaching, true); // unknown training = not trained
  assert.equal(eligibility({}).status, "rank_unknown");
});

test("jobs: HMAC auth and claim", async () => {
  const S = "s".repeat(64); const store = fakeStore();
  assert.equal(verifyJobAuth(S, "j1", jobAuth(S, "j1")), true);
  assert.equal(verifyJobAuth(S, "j1", jobAuth(S, "j2")), false);
  assert.equal(verifyJobAuth(S, "j1", ""), false); assert.equal(verifyJobAuth("", "j1", "x"), false);
  assert.equal((await claimJob(store, "j1", { secret: S, header: jobAuth(S, "j1") })).reason, "no queued record");
  assert.ok(await createJob(store, { id: "j1", type: "pitch" })); assert.equal(await createJob(store, { id: "j1", type: "pitch" }), null);
  assert.equal((await claimJob(store, "j1", { secret: S, header: "bad" })).reason, "unauthorized");
  const [a, b] = await Promise.all([1, 2].map(() => claimJob(store, "j1", { secret: S, header: jobAuth(S, "j1") })));
  assert.equal([a, b].filter((x) => x.ok).length, 1);
  assert.equal(await setProgress(store, "j1", { step: 1 }), true);
  assert.equal(await finishJob(store, "j1", { ok: 1 }), true);
  assert.equal((await getJob(store, "j1")).status, "succeeded");
  assert.equal((await claimJob(store, "j1", { secret: S, header: jobAuth(S, "j1") })).reason, "already finished");
  assert.equal(await getJob(store, "../x"), null);
});
test("jobs: attempts capped, run lock claims once", async () => {
  const S = "s".repeat(64); const store = fakeStore();
  await createJob(store, { id: "j2", type: "ingest" });
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const j = await getJob(store, "j2"); await store.setJSON("j2", { ...j, status: "queued" }); // simulate platform retry after a failure
    assert.equal((await claimJob(store, "j2", { secret: S, header: jobAuth(S, "j2") })).ok, true);
  }
  const j = await getJob(store, "j2"); await store.setJSON("j2", { ...j, status: "queued" });
  assert.equal((await claimJob(store, "j2", { secret: S, header: jobAuth(S, "j2") })).reason, "too many attempts");
  assert.equal(await claimRun(store, "slot-1"), true); assert.equal(await claimRun(store, "slot-1"), false);
});

test("jobs: a short SESSION_SECRET is refused, never used", async () => {
  assert.throws(() => jobAuth("short", "j"), /too short/);
  assert.equal(verifyJobAuth("short", "j", "anything"), false);
  assert.equal(verifyJobAuth("x".repeat(31), "j", "a"), false);
  assert.match(jobAuth("x".repeat(32), "j"), /^[0-9a-f]{64}$/);
});
test("jobs: failJob(onlyIfQueued) leaves a running job alone; public job has message and code", async () => {
  const S = fakeStore(); const SEC = "s".repeat(64);
  await createJob(S, { id: "j9", type: "ingest" }); await claimJob(S, "j9", { secret: SEC, header: jobAuth(SEC, "j9") });
  assert.equal(await failJob(S, "j9", "could not start", "failed", { onlyIfQueued: true }), false);
  assert.equal((await getJob(S, "j9")).status, "running");
  await failJob(S, "j9", "Flagged: not for pitching.", "not_for_pitching");
  assert.deepEqual([publicJob(await getJob(S, "j9")).message, publicJob(await getJob(S, "j9")).code, publicJob(await getJob(S, "j9")).status], ["Flagged: not for pitching.", "not_for_pitching", "failed"]);
  assert.equal(publicJob({ id: "x", type: "pitch", status: "running" }).message, null);
});

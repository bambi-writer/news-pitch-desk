import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import { parseCsv, decodeUtf8, validateExperts, validateReporters, safeCell, toCsv, CsvError, MAX_BYTES } from "../../../netlify/functions/_lib/csv.mts";
import { matchExperts, eligibility } from "../../../netlify/functions/_lib/matching.mts";
import { jobAuth, verifyJobAuth, createJob, claimJob, finishJob, getJob, setProgress, claimRun, MAX_ATTEMPTS } from "../../../netlify/functions/_lib/jobs.mts";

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
  { id: "a", title: "Professor", expertise: ["port logistics", "supply chain"], beats: ["ports"], mediaReady: true },
  { id: "b", title: "Instructor", expertise: ["port logistics"], beats: ["ports"], mediaReady: true },
  { id: "c", title: "Associate Professor", expertise: ["port logistics"], beats: ["ports"], mediaReady: false },
  { id: "d", title: "Professor", expertise: ["poetry"], beats: ["other"], mediaReady: true },
];
test("matching: deterministic, coaching and instructors flagged, unrelated excluded", () => {
  const story = { title: "Port logistics costs climb as shippers front-load", beat: "ports" };
  const m = matchExperts(story, experts);
  assert.deepEqual(m.map((x) => x.id), ["a", "b", "c"]); assert.deepEqual(m, matchExperts(story, experts));
  assert.equal(m[1].caseByCase, true); assert.equal(m[2].needsCoaching, true); assert.match(m[2].note, /coaching first/);
  assert.match(m[0].matchReason, /port logistics/);
  assert.equal(matchExperts(story, experts, 1).length, 1);
  assert.deepEqual(matchExperts({ ...story, sensitive: true }, experts), []);
  assert.equal(eligibility("Assistant Professor").eligible, true);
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

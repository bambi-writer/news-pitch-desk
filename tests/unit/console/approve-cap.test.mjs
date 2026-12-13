// Monthly approve cap (C6-9 .. C6-14): port of knowledge/agent-console-engineer/examples/approve-cap.test.mjs
// against the app module, using the shared etag-aware fake store.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import { MONTHLY_LIMIT, LIMIT_MESSAGE, capKey, capFull, slotAction, reserveSlot, releaseSlot } from "../../../netlify/functions/_lib/approve-cap.mts";

const K = "approvals/2026-12";
const ids = async (s, k = K) => (await s.getWithMetadata(k))?.data.ids ?? [];

test("limit is 10 a month and the message says so", () => {
  assert.equal(MONTHLY_LIMIT, 10);
  assert.match(LIMIT_MESSAGE, /10 changes/);
  assert.match(LIMIT_MESSAGE, /Nothing was changed/);
});
test("C6-12: capKey is the ET calendar month, rolling at ET midnight on the 1st", () => {
  assert.equal(capKey(Date.parse("2026-12-13T15:00:00Z")), "approvals/2026-12");
  assert.equal(capKey(Date.parse("2027-01-01T04:59:59Z")), "approvals/2026-12");
  assert.equal(capKey(Date.parse("2027-01-01T05:00:01Z")), "approvals/2027-01");
  assert.equal(capKey(Date.parse("2027-07-01T03:59:59Z")), "approvals/2027-06");
  assert.equal(capKey(Date.parse("2027-07-01T04:00:01Z")), "approvals/2027-07");
});
test("C6-13: DST never moves a month boundary", () => {
  for (const iso of ["2027-03-14T05:00:00Z", "2027-03-14T06:59:59Z", "2027-03-14T07:00:00Z", "2027-03-15T03:59:59Z"]) assert.equal(capKey(Date.parse(iso)), "approvals/2027-03", iso);
  assert.equal(capKey(Date.parse("2026-11-01T03:59:59Z")), "approvals/2026-10");
  assert.equal(capKey(Date.parse("2026-11-01T04:00:01Z")), "approvals/2026-11");
  for (const iso of ["2026-11-01T05:30:00Z", "2026-11-01T06:30:00Z"]) assert.equal(capKey(Date.parse(iso)), "approvals/2026-11", iso);
});
test("C6-14: only a change that went live keeps its slot", () => {
  assert.equal(slotAction({ ok: true, commit: "c" }), "keep");
  assert.equal(slotAction({ action: "committed" }), "keep");
  for (const r of [{ ok: false, reason: "stale" }, { action: "pending" }, { action: "stale" }, { ok: false, reason: "path-not-allowed" }]) assert.equal(slotAction(r), "release");
  for (const r of [{ ok: false, reason: "commit-failed-502" }, { action: "wait" }, { action: "retry-later" }, undefined, {}]) assert.equal(slotAction(r), "hold");
});
test("C6-9: reserve up to 10, the 11th is refused; a released slot can be reused; capFull pre-check agrees", async () => {
  const s = fakeStore();
  for (let i = 0; i < MONTHLY_LIMIT; i++) assert.deepEqual(await reserveSlot(s, K, `p${i}`), { ok: true });
  assert.equal(await capFull(s, K, "p10"), true);
  assert.equal(await capFull(s, K, "p3"), false, "a proposal already holding a slot is not blocked");
  assert.deepEqual(await reserveSlot(s, K, "p10"), { ok: false, reason: "monthly-limit" });
  assert.deepEqual(await releaseSlot(s, K, "p3"), { ok: true, released: true });
  assert.deepEqual(await reserveSlot(s, K, "p10"), { ok: true });
  assert.equal((await ids(s)).length, MONTHLY_LIMIT);
});
test("a full month doesn't block the next; release uses the stored capKey", async () => {
  const s = fakeStore();
  const dec = capKey(Date.parse("2026-12-31T23:00:00Z")), jan = capKey(Date.parse("2027-01-01T05:00:01Z"));
  for (let i = 0; i < MONTHLY_LIMIT; i++) await reserveSlot(s, dec, `d${i}`);
  assert.deepEqual(await reserveSlot(s, jan, "late"), { ok: true });
  assert.deepEqual(await releaseSlot(s, dec, "d9"), { ok: true, released: true });
  assert.equal((await ids(s, dec)).length, MONTHLY_LIMIT - 1);
});
test("reserve and release are idempotent per proposal", async () => {
  const s = fakeStore();
  await reserveSlot(s, K, "p1"); await reserveSlot(s, K, "p1"); await reserveSlot(s, K, "p2");
  assert.equal((await ids(s)).length, 2);
  assert.deepEqual(await releaseSlot(s, K, "p1"), { ok: true, released: true });
  assert.deepEqual(await releaseSlot(s, K, "p1"), { ok: true, released: false });
  assert.deepEqual(await ids(s), ["p2"]);
});
test("C6-10: concurrent reservations never exceed the cap; 9 held + 2 racing = exactly one wins", async () => {
  const s = fakeStore();
  const rs = await Promise.all(Array.from({ length: 25 }, (_, i) => reserveSlot(s, K, `p${i}`, { maxTries: 100 })));
  assert.equal(rs.filter((r) => r.ok).length, MONTHLY_LIMIT);
  const t = fakeStore();
  for (let i = 0; i < 9; i++) await reserveSlot(t, K, `q${i}`);
  const [a, b] = await Promise.all([reserveSlot(t, K, "x", { maxTries: 100 }), reserveSlot(t, K, "y", { maxTries: 100 })]);
  assert.equal([a, b].filter((r) => r.ok).length, 1);
  assert.equal((await ids(t)).length, MONTHLY_LIMIT);
});
test("concurrent releases lose no update; contention past maxTries fails safe", async () => {
  const s = fakeStore();
  for (let i = 0; i < MONTHLY_LIMIT; i++) await reserveSlot(s, K, `p${i}`);
  await Promise.all(["p1", "p4", "p7"].map((id) => releaseSlot(s, K, id, { maxTries: 100 })));
  assert.deepEqual(await ids(s), ["p0", "p2", "p3", "p5", "p6", "p8", "p9"]);
  const stuck = { getWithMetadata: (k) => s.getWithMetadata(k), setJSON: async () => ({ modified: false }) };
  assert.deepEqual(await reserveSlot(stuck, K, "z", { maxTries: 3 }), { ok: false, reason: "busy" });
  assert.deepEqual(await releaseSlot(stuck, K, "p0", { maxTries: 3 }), { ok: false, released: false });
  assert.equal((await ids(s)).length, 7);
});

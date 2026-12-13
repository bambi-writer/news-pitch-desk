import { test } from "node:test";
import assert from "node:assert/strict";
import { MONTHLY_LIMIT, LIMIT_MESSAGE, capKey, slotAction, reserveSlot, releaseSlot } from "./approve-cap.mjs";

// Etag-aware in-memory stand-in for a Netlify Blobs store (onlyIfNew, onlyIfMatch, {modified, etag}).
function fakeStore() {
  const m = new Map();
  let n = 0;
  return {
    m,
    writes: 0,
    async getWithMetadata(key) { const c = m.get(key); return c ? { data: JSON.parse(c.body), etag: c.etag } : null; },
    async setJSON(key, value, { onlyIfNew, onlyIfMatch } = {}) {
      await new Promise((r) => setImmediate(r)); // let concurrent callers interleave
      const cur = m.get(key);
      if (onlyIfNew && cur) return { modified: false };
      if (onlyIfMatch && (!cur || cur.etag !== onlyIfMatch)) return { modified: false };
      this.writes++;
      const etag = `"e${++n}"`;
      m.set(key, { body: JSON.stringify(value), etag });
      return { modified: true, etag };
    },
  };
}
const K = "approvals/2026-12";
const count = (s, k = K) => JSON.parse(s.m.get(k)?.body ?? '{"ids":[]}').ids.length;

test("limit is 10 a month and the message says so", () => {
  assert.equal(MONTHLY_LIMIT, 10);
  assert.match(LIMIT_MESSAGE, /10 changes/);
  assert.match(LIMIT_MESSAGE, /Nothing was changed/);
});

test("capKey is the owner's calendar month in America/New_York (rolls at ET midnight on the 1st, not UTC)", () => {
  assert.equal(capKey(Date.parse("2026-12-13T15:00:00Z")), "approvals/2026-12");
  // 2027-01-01 04:59:59Z = 2026-12-31 23:59:59 EST: still December, although UTC is already January.
  assert.equal(capKey(Date.parse("2027-01-01T04:59:59Z")), "approvals/2026-12");
  assert.equal(capKey(Date.parse("2027-01-01T05:00:01Z")), "approvals/2027-01"); // 00:00:01 EST on Jan 1
  // During EDT the offset is -4: 2027-07-01 03:59:59Z = June 30 23:59:59 EDT.
  assert.equal(capKey(Date.parse("2027-07-01T03:59:59Z")), "approvals/2027-06");
  assert.equal(capKey(Date.parse("2027-07-01T04:00:01Z")), "approvals/2027-07");
});

test("DST changes never move a month boundary (spring-forward 2027-03-14, fall-back 2026-11-01)", () => {
  // Spring-forward: 02:00 EST → 03:00 EDT on 2027-03-14. Every instant that day is March.
  for (const iso of ["2027-03-14T05:00:00Z", "2027-03-14T06:59:59Z", "2027-03-14T07:00:00Z", "2027-03-15T03:59:59Z"])
    assert.equal(capKey(Date.parse(iso)), "approvals/2027-03", iso);
  // Fall-back: 02:00 EDT → 01:00 EST on 2026-11-01 (the 1st itself). Month starts at 00:00 EDT = 04:00Z.
  assert.equal(capKey(Date.parse("2026-11-01T03:59:59Z")), "approvals/2026-10"); // Oct 31 23:59:59 EDT
  assert.equal(capKey(Date.parse("2026-11-01T04:00:01Z")), "approvals/2026-11");
  for (const iso of ["2026-11-01T05:30:00Z", "2026-11-01T06:30:00Z"]) // 01:30 EDT and 01:30 EST: both November
    assert.equal(capKey(Date.parse(iso)), "approvals/2026-11", iso);
  // March month boundary (before DST) and November month end (after DST): plain EST offsets.
  assert.equal(capKey(Date.parse("2027-03-01T04:59:59Z")), "approvals/2027-02");
  assert.equal(capKey(Date.parse("2027-03-01T05:00:00Z")), "approvals/2027-03");
});

test("only a change that went live keeps its slot", () => {
  assert.equal(slotAction({ ok: true, commit: "c1" }), "keep");
  assert.equal(slotAction({ action: "committed", commit: "c1" }), "keep");
  for (const r of [{ ok: false, reason: "stale" }, { ok: false, reason: "path-not-allowed" }, { ok: false, reason: "unknown-agent" },
    { ok: false, reason: "refused-hash-mismatch" }, { action: "pending" }, { action: "stale" }])
    assert.equal(slotAction(r), "release", JSON.stringify(r));
  for (const r of [{ ok: false, reason: "commit-failed-502" }, { action: "wait" }, { action: "retry-later" }, undefined, {}])
    assert.equal(slotAction(r), "hold", JSON.stringify(r)); // outcome unknown: reconcile decides later
});

test("reserve up to 10, the 11th gets monthly-limit; a released slot can be reused", async () => {
  const s = fakeStore();
  for (let i = 0; i < MONTHLY_LIMIT; i++) assert.deepEqual(await reserveSlot(s, K, `p${i}`), { ok: true });
  assert.deepEqual(await reserveSlot(s, K, "p10"), { ok: false, reason: "monthly-limit" });
  assert.deepEqual(await releaseSlot(s, K, "p3"), { ok: true, released: true }); // p3 went stale
  assert.deepEqual(await reserveSlot(s, K, "p10"), { ok: true });
  assert.deepEqual(await reserveSlot(s, K, "p11"), { ok: false, reason: "monthly-limit" });
  assert.equal(count(s), MONTHLY_LIMIT);
});

test("a full month does not block the next month; release uses the stored capKey", async () => {
  const s = fakeStore();
  const dec = capKey(Date.parse("2026-12-31T23:00:00Z")); // Dec 31, 18:00 EST
  const jan = capKey(Date.parse("2027-01-01T05:00:01Z")); // Jan 1, 00:00:01 EST
  for (let i = 0; i < MONTHLY_LIMIT; i++) await reserveSlot(s, dec, `d${i}`);
  assert.deepEqual(await reserveSlot(s, dec, "late"), { ok: false, reason: "monthly-limit" });
  assert.deepEqual(await reserveSlot(s, jan, "late"), { ok: true }, "new month, fresh counter");
  // d9 reserved in December, its PUT went stale after midnight: release against December (its capKey), not January.
  assert.deepEqual(await releaseSlot(s, dec, "d9"), { ok: true, released: true });
  assert.equal(count(s, dec), MONTHLY_LIMIT - 1);
  assert.equal(count(s, jan), 1);
});

test("reserve and release are idempotent per proposal", async () => {
  const s = fakeStore();
  await reserveSlot(s, K, "p1");
  await reserveSlot(s, K, "p1");
  assert.equal(count(s), 1, "a retried reserve takes one slot");
  await reserveSlot(s, K, "p2");
  assert.deepEqual(await releaseSlot(s, K, "p1"), { ok: true, released: true });
  assert.deepEqual(await releaseSlot(s, K, "p1"), { ok: true, released: false });
  assert.equal(count(s), 1, "a retried release never frees p2's slot");
  assert.deepEqual(await releaseSlot(s, "approvals/2026-11", "p9"), { ok: true, released: false }, "no counter yet");
});

test("a retried reserve at the limit still succeeds for a proposal already holding a slot", async () => {
  const s = fakeStore();
  for (let i = 0; i < MONTHLY_LIMIT; i++) await reserveSlot(s, K, `p${i}`);
  assert.deepEqual(await reserveSlot(s, K, "p9"), { ok: true });
  assert.equal(count(s), MONTHLY_LIMIT);
});

test("concurrent reservations never exceed the cap (CAS)", async () => {
  const s = fakeStore();
  const rs = await Promise.all(Array.from({ length: 25 }, (_, i) => reserveSlot(s, K, `p${i}`, { maxTries: 100 })));
  assert.equal(rs.filter((r) => r.ok).length, MONTHLY_LIMIT);
  assert.equal(count(s), MONTHLY_LIMIT);
  assert.ok(rs.filter((r) => !r.ok).every((r) => r.reason === "monthly-limit"));
});

test("9 held, two approves race for slot 10: exactly one wins", async () => {
  const s = fakeStore();
  for (let i = 0; i < 9; i++) await reserveSlot(s, K, `p${i}`);
  const [a, b] = await Promise.all([reserveSlot(s, K, "x", { maxTries: 100 }), reserveSlot(s, K, "y", { maxTries: 100 })]);
  assert.equal([a, b].filter((r) => r.ok).length, 1);
  assert.deepEqual([a, b].find((r) => !r.ok), { ok: false, reason: "monthly-limit" });
  assert.equal(count(s), MONTHLY_LIMIT);
});

test("concurrent release and reserve at the limit lose no update", async () => {
  const s = fakeStore();
  for (let i = 0; i < MONTHLY_LIMIT; i++) await reserveSlot(s, K, `p${i}`);
  const [rel, res] = await Promise.all([releaseSlot(s, K, "p4", { maxTries: 100 }), reserveSlot(s, K, "q", { maxTries: 100 })]);
  assert.deepEqual(rel, { ok: true, released: true });
  const ids = JSON.parse(s.m.get(K).body).ids;
  assert.ok(!ids.includes("p4"));
  assert.equal(ids.length, res.ok ? MONTHLY_LIMIT : MONTHLY_LIMIT - 1); // q wins only if it saw the freed slot
});

test("concurrent releases lose no update", async () => {
  const s = fakeStore();
  for (let i = 0; i < MONTHLY_LIMIT; i++) await reserveSlot(s, K, `p${i}`);
  await Promise.all(["p1", "p4", "p7"].map((id) => releaseSlot(s, K, id, { maxTries: 100 })));
  assert.deepEqual(JSON.parse(s.m.get(K).body).ids, ["p0", "p2", "p3", "p5", "p6", "p8", "p9"]);
});

test("contention past maxTries: reserve says busy, release keeps the slot counted (fails safe)", async () => {
  const s = fakeStore();
  await reserveSlot(s, K, "p1");
  const always409 = { getWithMetadata: (k) => s.getWithMetadata(k), setJSON: async () => ({ modified: false }) };
  assert.deepEqual(await reserveSlot(always409, K, "p2", { maxTries: 3 }), { ok: false, reason: "busy" });
  assert.deepEqual(await releaseSlot(always409, K, "p1", { maxTries: 3 }), { ok: false, released: false });
  assert.equal(count(s), 1);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { DAILY_LIMIT, capKey, slotAction, reserveSlot, releaseSlot } from "./daily-cap.mjs";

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
const K = "approvals/2026-12-13";
const count = (s) => JSON.parse(s.m.get(K)?.body ?? '{"ids":[]}').ids.length;

test("capKey uses the owner's day in America/New_York", () => {
  assert.equal(capKey(Date.parse("2026-12-14T03:30:00Z")), "approvals/2026-12-13"); // 22:30 ET on the 13th
  assert.equal(capKey(Date.parse("2026-12-14T05:30:00Z")), "approvals/2026-12-14");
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

test("reserve up to 20, the 21st gets daily-limit; a released slot can be reused", async () => {
  const s = fakeStore();
  for (let i = 0; i < DAILY_LIMIT; i++) assert.deepEqual(await reserveSlot(s, K, `p${i}`), { ok: true });
  assert.deepEqual(await reserveSlot(s, K, "p20"), { ok: false, reason: "daily-limit" });
  assert.deepEqual(await releaseSlot(s, K, "p3"), { ok: true, released: true }); // p3 went stale
  assert.deepEqual(await reserveSlot(s, K, "p20"), { ok: true });
  assert.equal(count(s), DAILY_LIMIT);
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
  assert.deepEqual(await releaseSlot(s, "approvals/2026-12-12", "p9"), { ok: true, released: false }, "no counter yet");
});

test("concurrent reservations never exceed the cap (CAS)", async () => {
  const s = fakeStore();
  const rs = await Promise.all(Array.from({ length: 30 }, (_, i) => reserveSlot(s, K, `p${i}`, { maxTries: 100 })));
  assert.equal(rs.filter((r) => r.ok).length, DAILY_LIMIT);
  assert.equal(count(s), DAILY_LIMIT);
  assert.ok(rs.filter((r) => !r.ok).every((r) => r.reason === "daily-limit"));
});

test("concurrent releases lose no update", async () => {
  const s = fakeStore();
  for (let i = 0; i < 10; i++) await reserveSlot(s, K, `p${i}`);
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

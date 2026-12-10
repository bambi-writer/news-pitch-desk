import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeStore } from "./fake-blobs.mjs";
import { runOnce, incrementWithCas } from "./idempotent-run.mjs";

test("a digest run retried 3 times (Netlify retry) sends once", async () => {
  const store = fakeStore(); let sends = 0;
  const work = async () => { sends++; return "sent"; };
  const results = await Promise.all([1, 2, 3].map(() => runOnce(store, "morning:2026-12-10", work)));
  assert.equal(sends, 1);
  assert.equal(results.filter((r) => !r.skipped).length, 1);
});
test("next day's run is a new runId and does run", async () => {
  const store = fakeStore(); let sends = 0;
  await runOnce(store, "morning:2026-12-10", async () => sends++);
  await runOnce(store, "morning:2026-12-11", async () => sends++);
  assert.equal(sends, 2);
});
test("20 concurrent increments with etag CAS lose no updates (plain last-write-wins would)", async () => {
  const store = fakeStore();
  await Promise.all(Array.from({ length: 20 }, () => incrementWithCas(store, "counters/pitches", 100)));
  assert.equal((await store.getWithMetadata("counters/pitches")).data.n, 20);
});

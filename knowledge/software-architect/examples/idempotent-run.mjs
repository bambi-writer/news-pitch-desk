// Patterns for background-function retries (Netlify retries after 1 min, then 2 min):
// 1) a run lock with onlyIfNew so a retried or duplicated job does the work once;
// 2) a compare-and-swap counter with onlyIfMatch so concurrent writers don't lose updates.
export async function runOnce(store, runId, work) {
  const { modified } = await store.setJSON(`runs/${runId}`, { status: "started", at: Date.now() }, { onlyIfNew: true });
  if (!modified) return { skipped: true };
  const result = await work();
  await store.setJSON(`runs/${runId}`, { status: "done", result }); // plain overwrite is fine: we own the lock
  return { skipped: false, result };
}

export async function incrementWithCas(store, key, maxTries = 10) {
  for (let i = 0; i < maxTries; i++) {
    const cur = await store.getWithMetadata(key);
    if (!cur) {
      if ((await store.setJSON(key, { n: 1 }, { onlyIfNew: true })).modified) return 1;
      continue;
    }
    const next = cur.data.n + 1;
    if ((await store.setJSON(key, { n: next }, { onlyIfMatch: cur.etag })).modified) return next;
  }
  throw new Error("too much contention");
}

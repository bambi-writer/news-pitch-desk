// Monthly cap for Approve: at most 10 changes that ACTUALLY GO LIVE per calendar month in New York time
// (docs/06 §4, docs/07 §7). Owner decision 2026-12-13 (docs/10 §4): changed from 20 per ET day, because every
// production deploy costs 15 of the Netlify Free plan's 300 monthly credits (10 × 15 = 150, half the budget).
// A slot reserved at lock time is RELEASED (compare-and-swap) when the attempt is refused, stale (409/422) or
// failed (reconcile finds it was not committed). Only a commit keeps it; an unknown outcome holds it.
//
// The counter is the list of proposal ids holding a slot, not a bare number, so reserve and release are both
// idempotent: a retried release can never give back someone else's slot, and a retried reserve never takes two.
// Store = Netlify Blobs store (getWithMetadata with strong consistency; setJSON with onlyIfNew / onlyIfMatch).
// In the app the limit is a constant in netlify/functions/_lib, never in config/*.json (agents can propose config).
export const MONTHLY_LIMIT = 10;
export const LIMIT_MESSAGE = "Monthly limit reached (10 changes). Nothing was changed. The limit resets on the 1st.";

// Counter key for the owner's calendar month (America/New_York): approvals/YYYY-MM. It rolls at ET midnight on
// the 1st; DST changes never fall on a month boundary, so they cannot split or merge months. Store the key on the
// proposal as `capKey` at reservation and release against THAT key, so an attempt that crosses the month
// boundary frees the right month's slot.
export function capKey(now = Date.now()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit" })
    .formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `approvals/${get("year")}-${get("month")}`;
}

// What to do with the reserved slot after an approve or reconcile result (github-approve.mjs shapes).
//   "keep"    : the change went live.
//   "release" : nothing went live (refused, stale, reconcile says not committed).
//   "hold"    : unknown yet (5xx/timeout while committing): keep it reserved until reconcile decides.
export function slotAction(result) {
  if (result?.ok === true || result?.action === "committed") return "keep";
  if (result?.action === "pending" || result?.action === "stale") return "release";
  if (result?.action === "wait" || result?.action === "retry-later") return "hold";
  if (typeof result?.reason === "string" && result.reason.startsWith("commit-failed-")) return "hold";
  if (result?.ok === false) return "release"; // stale, path-not-allowed, unknown-agent, bad-proposal-id, refused-*
  return "hold";                              // anything unrecognised: don't guess
}

// Reserve one slot for proposalId. Returns { ok: true } or { ok: false, reason: "monthly-limit" | "busy" }.
// Either "not ok" result means the caller moves the proposal committing → pending (nothing went live).
export async function reserveSlot(store, key, proposalId, { limit = MONTHLY_LIMIT, maxTries = 5 } = {}) {
  for (let i = 0; i < maxTries; i++) {
    const cur = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
    if (!cur) {
      if ((await store.setJSON(key, { ids: [proposalId] }, { onlyIfNew: true })).modified) return { ok: true };
      continue;
    }
    const ids = cur.data.ids ?? [];
    if (ids.includes(proposalId)) return { ok: true };                 // already ours (retried request)
    if (ids.length >= limit) return { ok: false, reason: "monthly-limit" };
    if ((await store.setJSON(key, { ids: [...ids, proposalId] }, { onlyIfMatch: cur.etag })).modified) return { ok: true };
  }
  return { ok: false, reason: "busy" };
}

// Give the slot back. Idempotent. If it cannot write after maxTries, the slot stays counted (fails safe:
// the cap can only be too strict, never too loose) and the caller writes an audit entry.
export async function releaseSlot(store, key, proposalId, { maxTries = 5 } = {}) {
  for (let i = 0; i < maxTries; i++) {
    const cur = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
    const ids = cur?.data.ids ?? [];
    if (!ids.includes(proposalId)) return { ok: true, released: false }; // nothing to give back
    if ((await store.setJSON(key, { ids: ids.filter((x) => x !== proposalId) }, { onlyIfMatch: cur.etag })).modified)
      return { ok: true, released: true };
  }
  return { ok: false, released: false };
}

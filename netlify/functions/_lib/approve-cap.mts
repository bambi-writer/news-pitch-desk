// Monthly cap for Approve: at most 10 changes that ACTUALLY GO LIVE per calendar month in New York time
// (docs/06 §4, docs/07 §7; owner 2026-12-13: each production deploy costs 15 of the Free plan's 300 credits).
// Port of knowledge/agent-console-engineer/examples/approve-cap.mjs. The counter holds the ids of the proposals
// holding a slot, so reserve and release are idempotent per proposal. Reserve at lock time; release (CAS) when
// nothing went live; an unknown outcome holds the slot until reconcile decides. The limit is a constant here,
// never in config/*.json (agents can propose config edits).

export const MONTHLY_LIMIT = 10;
export const LIMIT_MESSAGE = "Monthly limit reached (10 changes). Nothing was changed. The limit resets on the 1st.";
export const BUSY_MESSAGE = "Busy. Nothing was changed. Try again in a minute.";

export type CasStore = {
  getWithMetadata(key: string, opts?: { type?: "json"; consistency?: "strong" }): Promise<{ data: any; etag?: string } | null>;
  setJSON(key: string, value: unknown, opts?: { onlyIfNew?: boolean; onlyIfMatch?: string }): Promise<{ modified: boolean; etag?: string }>;
};

/** approvals/YYYY-MM for the America/New_York calendar month (rolls at ET midnight on the 1st). */
export function capKey(now: number = Date.now()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `approvals/${get("year")}-${get("month")}`;
}

/** "keep" (went live), "release" (nothing went live) or "hold" (unknown: reconcile decides). */
export function slotAction(result: any): "keep" | "release" | "hold" {
  if (result?.ok === true || result?.action === "committed") return "keep";
  if (result?.action === "pending" || result?.action === "stale") return "release";
  if (result?.action === "wait" || result?.action === "retry-later") return "hold";
  if (typeof result?.reason === "string" && result.reason.startsWith("commit-failed-")) return "hold";
  if (result?.ok === false) return "release";
  return "hold";
}

/** Read-only pre-check (before the lock). */
export async function capFull(store: CasStore, key: string, proposalId: string, limit = MONTHLY_LIMIT): Promise<boolean> {
  const cur = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
  const ids: string[] = cur?.data?.ids ?? [];
  return !ids.includes(proposalId) && ids.length >= limit;
}

export async function reserveSlot(store: CasStore, key: string, proposalId: string, { limit = MONTHLY_LIMIT, maxTries = 5 } = {}): Promise<{ ok: true } | { ok: false; reason: "monthly-limit" | "busy" }> {
  for (let i = 0; i < maxTries; i++) {
    const cur = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
    if (!cur) {
      if ((await store.setJSON(key, { ids: [proposalId] }, { onlyIfNew: true })).modified) return { ok: true };
      continue;
    }
    const ids: string[] = cur.data?.ids ?? [];
    if (ids.includes(proposalId)) return { ok: true };
    if (ids.length >= limit) return { ok: false, reason: "monthly-limit" };
    if ((await store.setJSON(key, { ids: [...ids, proposalId] }, { onlyIfMatch: cur.etag })).modified) return { ok: true };
  }
  return { ok: false, reason: "busy" };
}

/** Idempotent. If it can't write after maxTries the slot stays counted (fails safe) and the caller audits it. */
export async function releaseSlot(store: CasStore, key: string, proposalId: string, { maxTries = 5 } = {}): Promise<{ ok: boolean; released: boolean }> {
  for (let i = 0; i < maxTries; i++) {
    const cur = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
    const ids: string[] = cur?.data?.ids ?? [];
    if (!cur || !ids.includes(proposalId)) return { ok: true, released: false };
    if ((await store.setJSON(key, { ids: ids.filter((x) => x !== proposalId) }, { onlyIfMatch: cur.etag })).modified) return { ok: true, released: true };
  }
  return { ok: false, released: false };
}

// Netlify Blobs store names (doc 05 §4; `push` dropped, no web push in v1).
// Counters (approvals/<YYYY-MM>, console-enabled flag) live in `sessions`; budgets (ai-budget/<ET day>, pitch-drafts/<ET day>, ai/paused) in `runs` (Topaz layout, accepted). Wave 1 code takes an injected store; Wave 2 entry points pass getStore.
export const STORE_NAMES = [
  "articles", "stories", "experts", "reporters", "pitches", "alerts",
  "baselines", "runs", "jobs", "proposals", "sessions", "audit",
  "digests", // digest/YYYY-MM-DD-am|pm|sun keys; not in doc 05's table [U: Onyx to confirm]
] as const;

export type StoreName = (typeof STORE_NAMES)[number];

/** Stores that need strong reads (locks, status, counters; doc 05 §4). */
export const STRONG_STORES: readonly StoreName[] = ["baselines", "runs", "jobs", "proposals", "sessions"];

type GetStore = (opts: { name: string; consistency?: "strong" | "eventual" }) => unknown;

/** Open a named store through the injected getStore (site-wide, never getDeployStore). */
export function openStore(getStore: GetStore, name: StoreName): unknown {
  if (!(STORE_NAMES as readonly string[]).includes(name)) throw new Error(`unknown store: ${name}`);
  return STRONG_STORES.includes(name) ? getStore({ name, consistency: "strong" }) : getStore({ name });
}

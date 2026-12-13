// Shared wiring for Jade's Functions (api, experts-import, pitch-draft*, jobs, ingest-*, digest-*).
// Keeps the function files small and lets tests inject fakes. No secrets are logged or returned here.
import { getStore } from "@netlify/blobs";
import { openStore } from "./stores.mts";
import { allowedOrigin, upstreamBase } from "./site.mts";
import { jobAuth } from "./jobs.mts";
import { replyText, callClaude } from "./claude.mts";
import { buildScoreRequest, parseScoreResponse } from "./prompts/score.mts";
import beats from "../../../config/beats.json" with { type: "json" };
import outlets from "../../../config/outlets.json" with { type: "json" };
import calendar from "../../../config/calendar.json" with { type: "json" };

export const envGet = (name: string): string | undefined => {
  const n = (globalThis as any).Netlify?.env?.get?.(name);
  return typeof n === "string" && n ? n : process.env[name] || undefined;
};

export const siteConfig = { beats: beats as any[], outlets: outlets as any, calendar: calendar as any[] };

const names = ["articles", "stories", "experts", "reporters", "pitches", "runs", "jobs", "sessions", "audit"] as const;
export type Stores = Record<(typeof names)[number], any>;
let cached: Stores | null = null;
/** Real Blobs stores, site-wide (never deploy-scoped). Opened lazily on first use. */
export function liveStores(getStoreImpl: any = getStore): Stores {
  if (getStoreImpl !== getStore) return Object.fromEntries(names.map((n) => [n, openStore(getStoreImpl, n)])) as Stores; // tests inject a fake getStore
  if (!cached) cached = Object.fromEntries(names.map((n) => [n, openStore(getStore as any, n)])) as Stores;
  return cached;
}

/** POST the background function with X-Job-Auth. Never uses the Host header. Resolves true on 202. */
export async function triggerBackground(fnName: string, jobId: string, { fetchImpl = fetch, retries = 2, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) }: { fetchImpl?: typeof fetch; retries?: number; sleep?: (ms: number) => Promise<void> } = {}): Promise<boolean> {
  const secret = envGet("SESSION_SECRET");
  if (!secret) return false;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetchImpl(`${allowedOrigin()}/.netlify/functions/${fnName}`, {
        method: "POST", headers: { "content-type": "application/json", "x-job-auth": jobAuth(secret, jobId) },
        body: JSON.stringify({ jobId }), signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 202 || res.status === 200) return true;
    } catch { /* retry */ }
    if (i < retries) await sleep(1000 * (i + 1));
  }
  return false;
}

export const SCORE_CONCURRENCY = 4; // chunks of 4 in parallel: ~12 headlines in ~3 round trips instead of 12 (Onyx: keeps ingest near 15 s)

/** Haiku scorer for ingest: one call per headline (buildScoreRequest is per story), SCORE_CONCURRENCY at a time, results in input order.
 *  AiPausedError / BudgetBusyError propagate (after the running chunk settles) so ingest stops scoring; other errors skip that item. */
export function makeScorer(runs: any, call: typeof callClaude = callClaude, deps: Record<string, unknown> = {}) {
  const one = async (it: { id: string; title: string; outlet: string }) => {
    const req = buildScoreRequest({ title: it.title, outlet: it.outlet });
    let res;
    try { res = await call({ model: "haiku", system: req.system, messages: req.messages, maxTokens: req.maxTokens, purpose: "score", store: runs, cacheSystem: true }, deps as any); }
    catch (e: any) { if (e?.name === "AiPausedError" || e?.name === "BudgetBusyError") throw e; return null; }
    const p = parseScoreResponse(replyText(res.content));
    if (!p.ok || !p.score) return null;
    const s = p.score;
    return { id: it.id, beat: s.beat, score: s.newsjack_score, angle: s.angle, whyNow: s.why_now, floridaHook: s.florida_hook, sensitivity: s.sensitivity };
  };
  return async (items: { id: string; title: string; outlet: string }[]) => {
    const out: any[] = [];
    for (let i = 0; i < items.length; i += SCORE_CONCURRENCY) {
      const settled = await Promise.allSettled(items.slice(i, i + SCORE_CONCURRENCY).map(one));
      const stop = settled.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
      for (const r of settled) if (r.status === "fulfilled" && r.value) out.push(r.value);
      if (stop) { try { (stop.reason as any).partial = out; } catch { /* frozen error: ignore */ } throw stop.reason; } // pause/budget: ingest keeps `partial`
    }
    return out;
  };
}

export const articlesDevBase = () => { const b = upstreamBase("articles"); return b || undefined; };

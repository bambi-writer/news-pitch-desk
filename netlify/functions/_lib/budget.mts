// Shared daily AI budget and pitch-draft cap (owner 2026-12-13; doc 07 §7; skill cost-control).
// - One budget of about $1.50 of Claude usage per Eastern-time day, shared by every session and every purpose
//   (console chat, scoring, pitch drafts, Wrap-up). Not per login.
// - Pitch drafts: at most 10 per ET day.
// - Limits are constants HERE, never in config/*.json (agents can propose config edits).
// Money is kept in integer micro-dollars (1 USD = 1,000,000) so repeated CAS updates don't drift.
// Blobs is not transactional: CAS (onlyIfMatch) with strong reads narrows races; on persistent contention
// a reservation FAILS (fails closed), a settlement leaves the worst-case reservation in place (too strict, never loose).
// Store: pass the "runs" store (strong) from stores.mts [R]; keys below.
import { CACHE_READ_MULTIPLIER, CACHE_WRITE_MULTIPLIER, PRICES_PER_MTOK } from "./models.mts";
import type { CasStore } from "./approve-cap.mts";

export const DAILY_BUDGET_USD = 1.5; // owner 2026-12-13: raised from 0.35 so the live demo is not blocked
export const DAILY_BUDGET_MICROS = Math.round(DAILY_BUDGET_USD * 1_000_000);
export const PITCH_DRAFT_DAILY_CAP = 10;
/**
 * Share of the day's budget each purpose may fill (Onyx A11, owner default 2026-12-13): console chat, pitch drafts
 * and angles stop at 80%, so the last 20% stays for story scoring and the Sunday Wrap-up. Unknown purpose: 80%.
 */
export const PURPOSE_BUDGET_SHARE: Readonly<Record<string, number>> = { chat: 0.8, pitch: 0.8, angles: 0.8, score: 1, wrapup: 1 };
export const budgetLimitFor = (purpose: string): number => Math.floor(DAILY_BUDGET_MICROS * (PURPOSE_BUDGET_SHARE[purpose] ?? 0.8));
/** While the $10/month spend cap is hit, allow at most one probe call per this interval (CAP-7). */
export const AI_PAUSED_PROBE_MS = 60 * 60 * 1000;

export const BUDGET_MESSAGE = "Today's AI budget is used up. It resets at midnight Eastern time.";
export const PITCH_CAP_MESSAGE = `Daily limit reached (${PITCH_DRAFT_DAILY_CAP} pitch drafts). It resets at midnight Eastern time.`;
export const AI_PAUSED_MESSAGE = "AI paused: monthly limit reached";

export const budgetKey = (now = Date.now()) => `ai-budget/${etDay(now)}`;
export const pitchKey = (now = Date.now()) => `pitch-drafts/${etDay(now)}`;
export const AI_PAUSED_KEY = "ai/paused";

/** YYYY-MM-DD in America/New_York. */
export function etDay(now: number = Date.now()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Conservative input-token estimate: ~3 characters per token (real tokenisers average ~4 for English). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3);
}

export type UsageLike = { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number };

function price(modelId: string) {
  const p = PRICES_PER_MTOK[modelId];
  if (!p) throw new Error("model-not-allowed");
  return p;
}

/** Actual cost of a finished call, in micro-dollars (rounded up). */
export function costMicros(modelId: string, u: UsageLike): number {
  const p = price(modelId); // $/MTok == micro-dollars per token
  const n = (x: unknown) => (Number.isFinite(x) && (x as number) > 0 ? (x as number) : 0);
  return Math.ceil(
    n(u.input_tokens) * p.input +
    n(u.cache_creation_input_tokens) * p.input * CACHE_WRITE_MULTIPLIER +
    n(u.cache_read_input_tokens) * p.input * CACHE_READ_MULTIPLIER +
    n(u.output_tokens) * p.output,
  );
}

/** Worst case before the call: every input token billed as a cache write, every max_tokens used. */
export function maxCostMicros(modelId: string, inputTokens: number, maxTokens: number): number {
  const p = price(modelId);
  return Math.ceil(inputTokens * p.input * CACHE_WRITE_MULTIPLIER + maxTokens * p.output);
}

export async function budgetStatus(store: CasStore, now = Date.now()) {
  const cur = await store.getWithMetadata(budgetKey(now), { type: "json", consistency: "strong" });
  const spent = Number(cur?.data?.micros ?? 0);
  return { day: etDay(now), spentMicros: spent, limitMicros: DAILY_BUDGET_MICROS, remainingMicros: Math.max(0, DAILY_BUDGET_MICROS - spent) };
}

export type Reservation = { key: string; micros: number };

/** Reserve the worst-case cost before calling Claude. Refuses if it would pass today's budget. */
export async function reserveBudget(store: CasStore, micros: number, { now = Date.now(), maxTries = 5, limit = DAILY_BUDGET_MICROS } = {}):
  Promise<{ ok: true; reservation: Reservation } | { ok: false; reason: "daily-budget" | "busy" }> {
  const key = budgetKey(now);
  const amount = Math.max(0, Math.ceil(micros));
  for (let i = 0; i < maxTries; i++) {
    const cur = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
    const spent = Number(cur?.data?.micros ?? 0);
    if (spent + amount > limit) return { ok: false, reason: "daily-budget" };
    const next = { micros: spent + amount };
    const r = cur ? await store.setJSON(key, next, { onlyIfMatch: cur.etag }) : await store.setJSON(key, next, { onlyIfNew: true });
    if (r.modified) return { ok: true, reservation: { key, micros: amount } };
  }
  return { ok: false, reason: "busy" };
}

/** Replace the reservation by the actual cost (same day key as the reservation). Best effort. */
export async function settleBudget(store: CasStore, reservation: Reservation, actualMicros: number, { maxTries = 5 } = {}): Promise<boolean> {
  const delta = Math.ceil(actualMicros) - reservation.micros;
  if (delta === 0) return true;
  for (let i = 0; i < maxTries; i++) {
    const cur = await store.getWithMetadata(reservation.key, { type: "json", consistency: "strong" });
    const spent = Number(cur?.data?.micros ?? 0);
    const next = { micros: Math.max(0, spent + delta) };
    const r = cur ? await store.setJSON(reservation.key, next, { onlyIfMatch: cur.etag }) : await store.setJSON(reservation.key, next, { onlyIfNew: true });
    if (r.modified) return true;
  }
  return false; // the reservation (worst case) stays counted: too strict, never too loose
}

// ---- Pitch-draft cap (ids, like the approve cap, so retries are idempotent) ----

export async function reservePitchDraft(store: CasStore, jobId: string, { now = Date.now(), maxTries = 5, limit = PITCH_DRAFT_DAILY_CAP } = {}):
  Promise<{ ok: true; key: string } | { ok: false; reason: "pitch-cap" | "busy" }> {
  const key = pitchKey(now);
  for (let i = 0; i < maxTries; i++) {
    const cur = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
    const ids: string[] = cur?.data?.ids ?? [];
    if (ids.includes(jobId)) return { ok: true, key };
    if (ids.length >= limit) return { ok: false, reason: "pitch-cap" };
    const r = cur ? await store.setJSON(key, { ids: [...ids, jobId] }, { onlyIfMatch: cur.etag }) : await store.setJSON(key, { ids: [jobId] }, { onlyIfNew: true });
    if (r.modified) return { ok: true, key };
  }
  return { ok: false, reason: "busy" };
}

/** Give a pitch-draft slot back (e.g. the draft failed before calling Claude). */
export async function releasePitchDraft(store: CasStore, key: string, jobId: string, { maxTries = 5 } = {}): Promise<boolean> {
  for (let i = 0; i < maxTries; i++) {
    const cur = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
    const ids: string[] = cur?.data?.ids ?? [];
    if (!cur || !ids.includes(jobId)) return true;
    if ((await store.setJSON(key, { ids: ids.filter((x) => x !== jobId) }, { onlyIfMatch: cur.etag })).modified) return true;
  }
  return false;
}

// ---- "AI paused" flag for the $10/month spend cap (CAP-2, CAP-3, CAP-7) ----

/** Decide whether a call may go out while the spend cap may be hit: none while paused, except one probe per hour. */
export async function aiPausedGate(store: CasStore, now = Date.now()): Promise<{ allowed: boolean; probe: boolean }> {
  const cur = await store.getWithMetadata(AI_PAUSED_KEY, { type: "json", consistency: "strong" });
  if (!cur?.data?.paused) return { allowed: true, probe: false };
  if (now - Number(cur.data.lastProbe ?? 0) < AI_PAUSED_PROBE_MS) return { allowed: false, probe: false };
  const r = await store.setJSON(AI_PAUSED_KEY, { ...cur.data, lastProbe: now }, { onlyIfMatch: cur.etag });
  return { allowed: r.modified, probe: r.modified }; // only the caller that wins the CAS probes
}

export async function markAiPaused(store: CasStore, now = Date.now()): Promise<void> {
  const cur = await store.getWithMetadata(AI_PAUSED_KEY, { type: "json", consistency: "strong" });
  const value = { paused: true, since: cur?.data?.paused ? cur.data.since : now, lastProbe: now };
  if (cur) await store.setJSON(AI_PAUSED_KEY, value, { onlyIfMatch: cur.etag });
  else await store.setJSON(AI_PAUSED_KEY, value, { onlyIfNew: true });
}

export async function clearAiPaused(store: CasStore): Promise<void> {
  const cur = await store.getWithMetadata(AI_PAUSED_KEY, { type: "json", consistency: "strong" });
  if (cur?.data?.paused) await store.setJSON(AI_PAUSED_KEY, { paused: false }, { onlyIfMatch: cur.etag });
}

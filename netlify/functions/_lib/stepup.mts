// Step-up before Approve (doc 11 §3f, doc 07 §3.4; Ruby R1). TOTP only: no fresh-sign-in fallback.
// Owner: Garnet (supabase-auth-engineer). Ported from knowledge/security-expert/examples/stepup-token.mjs.
//
// Flow (auth-stepup.mts, Wave 2):
//   requireAuth({need:"super_admin", highRisk:true})  (doc 11 §3e steps 1-7, incl. aal2 + getUser)
//   → kill switch (endpoint) → requireFreshTotp()  (403 stale_auth; counts a failed step-up, 5 end the session)
//   → strong-load proposals/<id>: pending, < 24 h → issueStepUp({contentHash from the STORED proposal})
//   → auth.markSeen()
// Approve (console-proposals.mts) calls consumeStepUp() after its own requireAuth, before the lock and GitHub.
//
// Token: 32 random bytes (256 bits) base64url, never stored in clear: key `sessions/stepup/<sha256(token)>`
// in the "sessions" store. Record = {userId, sessionId, proposalId, contentHash, expiresAt, used}.
// Single use: consume flips `used` with onlyIfMatch (CAS), so two concurrent approves can't both win.
// Never log the token, the TOTP code or the Authorization header.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { AuthFailure, FUTURE_TOLERANCE_SEC, updateSession, endSession, sha256Hex } from "./supabase-auth.mts";
import type { AuthResult, BlobStore, SessionRecord } from "./supabase-auth.mts";

export const STEP_UP_TTL_MS = 5 * 60 * 1000;
/** A totp amr entry must be STRICTLY younger than this (4:59 ok, 5:00 refused; STEP-2). */
export const TOTP_MAX_AGE_SEC = 300;
export const MAX_FAILED_STEP_UPS = 5;
export const STEP_UP_KEY = (token: string): string => `sessions/stepup/${sha256Hex(token)}`;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObj = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);

export type StepUpRecord = { userId: string; sessionId: string; proposalId: string; contentHash: string; expiresAt: number; used: boolean; usedAt?: number };

/**
 * Pure freshness rule (R1): aal === "aal2" AND an amr entry whose method is exactly "totp" with
 * 0 <= now - timestamp < 300 s (5 s future tolerance for clock drift). password, oauth, otp, recovery,
 * magiclink never count. Throws AuthFailure 403 (Ruby L2: a stale step-up answers 403, not 401).
 */
export function checkFreshTotp(claims: { aal?: unknown; amr?: unknown }, nowMs: number): true {
  if (!Number.isFinite(nowMs)) throw new AuthFailure("misconfigured", 503);
  if (claims?.aal !== "aal2") throw new AuthFailure("need_aal2", 403);
  const t = Math.floor(nowMs / 1000);
  const amr = Array.isArray(claims.amr) ? claims.amr : [];
  const fresh = amr.some((e: any) => isObj(e) && e.method === "totp" && Number.isFinite(e.timestamp)
    && e.timestamp <= t + FUTURE_TOLERANCE_SEC && t - e.timestamp < TOTP_MAX_AGE_SEC);
  if (!fresh) throw new AuthFailure("stale_auth", 403);
  return true;
}

/**
 * Step-up gate after requireAuth. On a refused TOTP check it increments `failedStepUps` (Ruby L1 name)
 * and, at 5, writes the `ended` tombstone. Refusals for other reasons (proposal not pending, kill switch)
 * are the caller's and do not count (STEP-16).
 */
export async function requireFreshTotp({ auth, store, nowMs = Date.now() }: { auth: AuthResult; store: BlobStore; nowMs?: number }): Promise<true> {
  try { return checkFreshTotp(auth.claims, nowMs); }
  catch (e) {
    if (!(e instanceof AuthFailure) || e.status !== 403) throw e;
    let ended = false;
    try {
      const next = await updateSession(store, auth.sessionId, (r: SessionRecord) => {
        if (r.sub !== auth.userId || r.ended) return null;
        const failedStepUps = (Number.isFinite(r.failedStepUps) ? (r.failedStepUps as number) : 0) + 1;
        return failedStepUps >= MAX_FAILED_STEP_UPS ? { ...r, failedStepUps, ended: true, endedAt: nowMs, endedReason: "step_up_failures" } : { ...r, failedStepUps };
      });
      ended = !!next?.ended;
    } catch { /* still refused */ }
    if (ended) {
      await endSession(store, auth.sessionId, auth.userId, "step_up_failures", nowMs); // idempotent
      throw new AuthFailure("step_up_limit", 401); // session is over: sign in again
    }
    throw e;
  }
}

/** Mint a single-use token. contentHash MUST come from the stored proposal, never from the client. */
export async function issueStepUp({ userId, sessionId, proposalId, contentHash, store, nowMs = Date.now() }:
  { userId: string; sessionId: string; proposalId: string; contentHash: string; store: BlobStore; nowMs?: number }): Promise<{ token: string; expiresAt: number }> {
  if (!UUID.test(userId) || !UUID.test(sessionId)) throw new AuthFailure("misconfigured", 503);
  if (typeof proposalId !== "string" || !proposalId || proposalId.length > 200) throw new AuthFailure("bad_proposal", 403);
  if (typeof contentHash !== "string" || !/^[A-Za-z0-9:_-]{16,200}$/.test(contentHash)) throw new AuthFailure("bad_proposal", 403);
  for (let i = 0; i < 3; i++) {
    const token = randomBytes(32).toString("base64url");
    const record: StepUpRecord = { userId, sessionId, proposalId, contentHash, expiresAt: nowMs + STEP_UP_TTL_MS, used: false };
    let res;
    try { res = await store.setJSON(STEP_UP_KEY(token), record, { onlyIfNew: true }); }
    catch { throw new AuthFailure("session_store_unavailable", 503); }
    if (!res || res.modified) return { token, expiresAt: record.expiresAt };
  }
  throw new AuthFailure("session_store_unavailable", 503);
}

const same = (a: unknown, b: unknown): boolean => {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * Consume a step-up token: true only if it exists, is unused, unexpired (now < expiresAt) and bound to the
 * same {userId, sessionId, proposalId, contentHash}; then it is marked used with onlyIfMatch. Any doubt,
 * any store error → false. A mismatched attempt still burns the token (reuse after a refusal fails, STEP-7).
 */
export async function consumeStepUp({ token, userId, sessionId, proposalId, contentHash, store, nowMs = Date.now() }:
  { token: unknown; userId: string; sessionId: string; proposalId: string; contentHash: string; store: BlobStore; nowMs?: number }): Promise<boolean> {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return false;
  try {
    const key = STEP_UP_KEY(token);
    const cur = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
    if (!cur || !isObj(cur.data) || !cur.etag) return false;
    const r = cur.data as StepUpRecord;
    if (r.used !== false) return false;
    const res = await store.setJSON(key, { ...r, used: true, usedAt: nowMs }, { onlyIfMatch: cur.etag });
    if (!res || !res.modified) return false; // lost the race: someone else consumed it
    if (!Number.isFinite(r.expiresAt) || nowMs >= r.expiresAt) return false;
    return same(r.userId, userId) && same(r.sessionId, sessionId) && same(r.proposalId, proposalId) && same(r.contentHash, contentHash);
  } catch { return false; }
}

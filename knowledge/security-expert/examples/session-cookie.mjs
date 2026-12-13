// HISTORICAL (superseded 2026-12-13 by docs/11-supabase-auth.md): old single-password login design. Kept for reference only; do not copy. Current: fetch-metadata.mjs and stepup-token.mjs.
// Session ID + cookie per OWASP: CSPRNG ≥128 bits (we use 256), __Host- prefix, Secure, HttpOnly, SameSite=Strict.
// Plus the single-use step-up token required before every Approve (docs/07 §3, conditions C1 and C3).
import { randomBytes } from "node:crypto";

export const IDLE_MS = 30 * 60e3;          // owner decision 2026-12-13
export const ABSOLUTE_MS = 12 * 3600e3;    // owner decision 2026-12-13
export const STEP_UP_TTL_MS = 5 * 60e3;    // ≤ 5 min

export const newSessionId = () => randomBytes(32).toString("base64url"); // 256 bits, new at every login

export function sessionCookie(id, { maxAgeSeconds = ABSOLUTE_MS / 1000 } = {}) {
  return `__Host-npd_session=${id}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}`;
}
export const clearCookie = () => "__Host-npd_session=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0";

// Server-side check: idle 30 min, absolute 12 h. Session age never authorises Approve; step-up does.
export function sessionState(s, now = Date.now()) {
  if (!s) return "none";
  if (now - s.createdAt > ABSOLUTE_MS) return "expired";
  if (now - s.lastSeen > IDLE_MS) return "expired";
  return "valid";
}

// Step-up: issued by /api/auth/step-up after the password is re-checked; stored in the `sessions` store.
export function newStepUp({ sessionId, proposalId, contentHash }, now = Date.now()) {
  return { token: randomBytes(32).toString("base64url"), sessionId, proposalId, contentHash, expiresAt: now + STEP_UP_TTL_MS, used: false };
}

// Approve checks the stored record against the request. The real code then marks it used with onlyIfMatch
// (compare-and-swap) BEFORE calling GitHub, so a second use loses the race.
export function checkStepUp(record, { token, sessionId, proposalId, contentHash }, now = Date.now()) {
  if (!record || record.used) return "invalid";
  if (now > record.expiresAt) return "expired";
  if (record.token !== token || record.sessionId !== sessionId || record.proposalId !== proposalId || record.contentHash !== contentHash) return "invalid";
  return "ok";
}

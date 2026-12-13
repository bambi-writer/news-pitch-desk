// Single-use step-up token for Approve (docs/11, ruling R1). Minted by auth-stepup.mts only after a fresh TOTP (aal2).
// Bound to {userId, session_id, proposalId, contentHash}; 256 bits; TTL <= 5 min; consumed with onlyIfMatch (CAS) before the GitHub call.
import { randomBytes } from "node:crypto";

export const STEP_UP_TTL_MS = 5 * 60e3;

export function newStepUp({ userId, sessionId, proposalId, contentHash }, now = Date.now()) {
  return { token: randomBytes(32).toString("base64url"), userId, sessionId, proposalId, contentHash, expiresAt: now + STEP_UP_TTL_MS, used: false };
}

export function checkStepUp(record, { token, userId, sessionId, proposalId, contentHash }, now = Date.now()) {
  if (!record || record.used) return "invalid";
  if (now > record.expiresAt) return "expired";
  if (record.token !== token || record.userId !== userId || record.sessionId !== sessionId
    || record.proposalId !== proposalId || record.contentHash !== contentHash) return "invalid";
  return "ok";
}

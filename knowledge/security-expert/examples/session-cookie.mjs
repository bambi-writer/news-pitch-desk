// Session ID + cookie per OWASP: CSPRNG ≥128 bits (we use 256), __Host- prefix, Secure, HttpOnly, SameSite=Strict.
import { randomBytes } from "node:crypto";

export const newSessionId = () => randomBytes(32).toString("base64url"); // 256 bits

export function sessionCookie(id, { maxAgeSeconds = 12 * 3600 } = {}) {
  return `__Host-npd_session=${id}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}`;
}
export const clearCookie = () => "__Host-npd_session=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0";

// Server-side check: idle 30 min, absolute 12 h, Approve needs a login within 15 min.
export function sessionState(s, now = Date.now()) {
  if (!s) return "none";
  if (now - s.createdAt > 12 * 3600e3) return "expired";
  if (now - s.lastSeen > 30 * 60e3) return "expired";
  return now - s.authAt <= 15 * 60e3 ? "fresh" : "valid";
}

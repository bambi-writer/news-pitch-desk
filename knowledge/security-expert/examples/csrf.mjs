// HISTORICAL (superseded 2026-12-13 by docs/11-supabase-auth.md): old single-password login design. Kept for reference only; do not copy. Current: fetch-metadata.mjs and stepup-token.mjs.
// CSRF guard for state-changing routes: Fetch Metadata → Origin fallback → signed token in a custom header.
import { createHmac, timingSafeEqual } from "node:crypto";

export const csrfTokenFor = (secret, sessionId) => createHmac("sha256", secret).update(`csrf:${sessionId}`).digest("base64url");

export function checkCsrf(req, { siteOrigin, secret, sessionId }) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return { ok: true };
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return { ok: false, reason: `sec-fetch-site=${site}` };
  if (!site && req.headers.get("origin") !== siteOrigin) return { ok: false, reason: "bad-origin" };
  const sent = Buffer.from(req.headers.get("x-csrf-token") ?? "");
  const want = Buffer.from(csrfTokenFor(secret, sessionId));
  if (sent.length !== want.length || !timingSafeEqual(sent, want)) return { ok: false, reason: "bad-token" };
  return { ok: true };
}

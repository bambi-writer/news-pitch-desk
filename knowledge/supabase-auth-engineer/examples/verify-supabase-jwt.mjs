// Verify a Supabase access token and authorize the caller, node:crypto only. Fails closed.
// Example for News Pitch Desk (Garnet, 2026-12-13). Real code goes in netlify/functions/_lib/supabase-auth.
//
// Every request:  verifyAccessToken → lookupRole (PostgREST, publishable key + the user's own bearer) → session limits.
// Approve/step-up additionally: checkFreshAuth (TOTP aal2 preferred, or fresh sign-in) and, in the real
// function, supabase.auth.getUser(token) to catch a signed-out session (not shown: needs the network).
import { createPublicKey, verify as cryptoVerify } from "node:crypto";

const ALLOWED_ALGS = new Map([
  ["ES256", { kty: "EC", crv: "P-256", hash: "sha256", dsaEncoding: "ieee-p1363" }],
  // RS256 is supported by Supabase but not recommended; enable only if the project uses an RSA key.
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const B64URL = /^[A-Za-z0-9_-]+$/;
export const ROLES = Object.freeze(["user", "super_admin"]);
// amr methods that mean "the person actually signed in" (not token_refresh, not totp).
export const PRIMARY_METHODS = new Set(["password", "oauth", "otp", "magiclink", "email/signup", "recovery", "invite", "sso/saml"]);

export class AuthError extends Error {
  constructor(reason, status = 401) { super(reason); this.reason = reason; this.status = status; }
}
const fail = (reason, status) => { throw new AuthError(reason, status); };

function b64urlJson(part) {
  if (!B64URL.test(part)) fail("malformed");
  try { return JSON.parse(Buffer.from(part, "base64url").toString("utf8")); } catch { fail("malformed"); }
}

export function createVerifier({
  supabaseUrl, publishableKey, fetchImpl = globalThis.fetch,
  now = () => Date.now(), jwksTtlMs = 10 * 60 * 1000, clockSkewSec = 30, minJwksRefetchMs = 30 * 1000,
}) {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(supabaseUrl ?? "") && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(supabaseUrl ?? "")) {
    throw new Error("SUPABASE_URL must be the bare project URL, e.g. https://<ref>.supabase.co");
  }
  if (!publishableKey || publishableKey.startsWith("sb_secret_")) throw new Error("use the publishable key, never a secret key");
  const issuer = `${supabaseUrl}/auth/v1`;
  let jwks = { keys: [] }, fetchedAt = -Infinity;

  async function loadJwks(force) {
    const t = now();
    if (!force && t - fetchedAt < jwksTtlMs) return;
    if (force && t - fetchedAt < minJwksRefetchMs) return; // don't let unknown kids hammer the endpoint
    let res;
    try { res = await fetchImpl(`${issuer}/.well-known/jwks.json`, { headers: { apikey: publishableKey } }); }
    catch { fail("jwks_unavailable", 503); }
    if (!res.ok) fail("jwks_unavailable", 503);
    const body = await res.json().catch(() => null);
    if (!body || !Array.isArray(body.keys)) fail("jwks_unavailable", 503);
    jwks = body; fetchedAt = t;
  }
  async function keyFor(kid) {
    await loadJwks(false);
    let jwk = jwks.keys.find((k) => k.kid === kid);
    if (!jwk) { await loadJwks(true); jwk = jwks.keys.find((k) => k.kid === kid); }
    if (!jwk) fail("unknown_kid");
    return jwk;
  }

  async function verifyAccessToken(token) {
    if (typeof token !== "string" || token.length > 8192) fail("missing_token");
    const parts = token.split(".");
    if (parts.length !== 3) fail("malformed");
    const [h, p, s] = parts;
    const header = b64urlJson(h);
    const spec = ALLOWED_ALGS.get(header.alg);           // rejects none, HS256, anything unlisted
    if (!spec) fail("alg_not_allowed");
    if (typeof header.kid !== "string" || !header.kid) fail("unknown_kid");
    const jwk = await keyFor(header.kid);
    if (jwk.kty !== spec.kty || jwk.crv !== spec.crv || (jwk.alg && jwk.alg !== header.alg)) fail("alg_key_mismatch");
    if (jwk.use && jwk.use !== "sig") fail("alg_key_mismatch");
    if (!B64URL.test(s)) fail("malformed");
    let ok = false;
    try {
      const key = createPublicKey({ key: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }, format: "jwk" });
      ok = cryptoVerify(spec.hash, Buffer.from(`${h}.${p}`), { key, dsaEncoding: spec.dsaEncoding }, Buffer.from(s, "base64url"));
    } catch { ok = false; }
    if (!ok) fail("bad_signature");

    const c = b64urlJson(p);
    const t = Math.floor(now() / 1000);
    if (c.iss !== issuer) fail("wrong_iss");
    const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
    if (!aud.includes("authenticated")) fail("wrong_aud");
    if (c.role !== "authenticated") fail("wrong_role_claim");
    if (!Number.isFinite(c.exp) || c.exp <= t) fail("expired");
    if (Number.isFinite(c.iat) && c.iat > t + clockSkewSec) fail("issued_in_future");
    if (typeof c.sub !== "string" || !UUID.test(c.sub)) fail("bad_sub");
    if (typeof c.session_id !== "string" || !UUID.test(c.session_id)) fail("bad_session_id");
    if (c.is_anonymous === true) fail("anonymous");
    return c;
  }

  // Read the caller's role from public.profiles through PostgREST, as the caller (RLS applies).
  async function lookupRole(token, sub) {
    if (!UUID.test(sub)) fail("bad_sub");
    const url = `${supabaseUrl}/rest/v1/profiles?select=role&id=eq.${sub}`;
    let res;
    try {
      res = await fetchImpl(url, { headers: { apikey: publishableKey, Authorization: `Bearer ${token}`, Accept: "application/json" } });
    } catch { fail("profile_unavailable", 503); }
    if (!res.ok) fail("profile_unavailable", 503);
    const rows = await res.json().catch(() => null);
    if (!Array.isArray(rows) || rows.length !== 1) fail("no_profile", 403);
    const role = rows[0]?.role;
    if (!ROLES.includes(role)) fail("no_profile", 403);
    return role;
  }

  return { issuer, verifyAccessToken, lookupRole };
}

// Sign-in time = the OLDEST primary amr entry (amr is ordered most recent first). [U] whether refresh keeps it.
export function signInTime(claims) {
  const amr = Array.isArray(claims.amr) ? claims.amr : [];
  const ts = amr.filter((e) => e && PRIMARY_METHODS.has(e.method) && Number.isFinite(e.timestamp)).map((e) => e.timestamp);
  return ts.length ? Math.min(...ts) : null;
}

// 30 min idle (lastSeenMs from Blobs sessions/<session_id>) and 12 h absolute (from amr).
export function checkSessionLimits(claims, { nowMs, lastSeenMs, idleMs = 30 * 60 * 1000, absoluteMs = 12 * 60 * 60 * 1000 }) {
  const started = signInTime(claims);
  if (started === null) fail("no_sign_in_time");
  const startedMs = started * 1000;
  if (startedMs > nowMs + 30_000) fail("sign_in_in_future");
  if (nowMs - startedMs > absoluteMs) fail("session_too_old");
  const last = Number.isFinite(lastSeenMs) ? Math.max(lastSeenMs, startedMs) : startedMs;
  if (nowMs - last > idleMs) fail("session_idle");
  return true;
}

// Step-up. mode "totp": aal2 + a totp amr entry within maxAge. mode "signin": a primary sign-in within maxAge.
export function checkFreshAuth(claims, { nowMs, mode = "totp", maxAgeSec = 300 }) {
  const t = Math.floor(nowMs / 1000);
  const fresh = (e) => Number.isFinite(e?.timestamp) && e.timestamp <= t + 30 && t - e.timestamp <= maxAgeSec;
  const amr = Array.isArray(claims.amr) ? claims.amr : [];
  if (mode === "totp") {
    if (claims.aal !== "aal2") fail("need_aal2", 403);
    if (!amr.some((e) => e?.method === "totp" && fresh(e))) fail("stale_auth", 403);
  } else if (mode === "signin") {
    if (!amr.some((e) => PRIMARY_METHODS.has(e?.method) && fresh(e))) fail("stale_auth", 403);
  } else fail("bad_mode", 500);
  return true;
}

// Whole gate for one request. Returns { sub, sessionId, role } or throws AuthError.
export async function authorize(verifier, authorizationHeader, { requireRole = "super_admin", nowMs, lastSeenMs, stepUp } = {}) {
  const m = /^Bearer ([A-Za-z0-9._-]+)$/.exec(authorizationHeader ?? "");
  if (!m) fail("missing_token");
  const claims = await verifier.verifyAccessToken(m[1]);
  checkSessionLimits(claims, { nowMs, lastSeenMs });
  if (stepUp) checkFreshAuth(claims, { nowMs, ...stepUp });
  const role = await verifier.lookupRole(m[1], claims.sub);
  if (requireRole && role !== requireRole) fail("forbidden", 403);
  return { sub: claims.sub, sessionId: claims.session_id, role };
}

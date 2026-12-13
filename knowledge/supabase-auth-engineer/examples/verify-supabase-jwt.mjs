// Verify a Supabase access token and authorize the caller, node:crypto only. Fails closed.
// Example for News Pitch Desk (Garnet, 2026-12-13, wave 3 = Ruby's rulings R1, R3, R5).
// Real code goes in netlify/functions/_lib/supabase-auth.
//
// Check order (R3), every request, any failure stops the request:
//   1. Fetch-Metadata / Origin (fixed production origin)
//   2. Bearer token present
//   3. Local ES256 verify against the project JWKS (node:crypto; NOT supabase-js getClaims()):
//      iss + aud pinned, role=authenticated, sub + session_id UUIDs, not anonymous, exp with NO grace
//   4. Blobs session record: ended, auth/not-before, 12 h absolute, 30 min idle
//   5. Role read from public.profiles under RLS (publishable key + the caller's own bearer), no cache
//   6. super_admin requires aal2 (R1); step-up endpoints also need a totp amr entry <= 5 min old
//   7. getUser() for chat, step-up, approve, reject, logout (injected: needs the network)
//   8. Only now write lastSeen (throttled to once per 60 s)
import { createPublicKey, verify as cryptoVerify } from "node:crypto";

// ES256 ONLY (R3). RS256, HS256, none and anything else are refused.
const ALLOWED_ALGS = new Map([
  ["ES256", { kty: "EC", crv: "P-256", hash: "sha256", dsaEncoding: "ieee-p1363" }],
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const B64URL = /^[A-Za-z0-9_-]+$/;
// iat and amr timestamps may sit a few seconds ahead of our clock (Supabase vs Netlify clocks). NOT applied to exp.
export const FUTURE_TOLERANCE_SEC = 5;
export const ROLES = Object.freeze(["user", "super_admin"]);
// amr methods that mean "the person actually signed in" (used for session start; not token_refresh, not totp).
export const PRIMARY_METHODS = new Set(["password", "oauth", "otp", "magiclink", "email/signup", "recovery", "invite", "sso/saml"]);
export const LIMITS = Object.freeze({
  idleMs: 30 * 60 * 1000, absoluteMs: 12 * 60 * 60 * 1000, stepUpMaxAgeSec: 300,
  maxStepUpFailures: 5, lastSeenWriteEveryMs: 60 * 1000,
});

export class AuthError extends Error {
  constructor(reason, status = 401) { super(reason); this.reason = reason; this.status = status; }
}
const fail = (reason, status) => { throw new AuthError(reason, status); };
const isPlainObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

function b64urlJson(part) {
  if (typeof part !== "string" || !B64URL.test(part)) fail("malformed");
  let v;
  try { v = JSON.parse(Buffer.from(part, "base64url").toString("utf8")); } catch { fail("malformed"); }
  if (!isPlainObject(v)) fail("malformed"); // "null", 42, "x", [] → AuthError, never a TypeError later
  return v;
}

export function createVerifier({
  supabaseUrl, publishableKey, fetchImpl = globalThis.fetch,
  now = () => Date.now(), jwksTtlMs = 10 * 60 * 1000, minJwksRefetchMs = 30 * 1000,
}) {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(supabaseUrl ?? "") && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(supabaseUrl ?? "")) {
    throw new Error("SUPABASE_URL must be the bare project URL, e.g. https://<ref>.supabase.co");
  }
  if (typeof publishableKey !== "string" || !publishableKey || /^sb_secret_/i.test(publishableKey)) {
    throw new Error("use the publishable key, never a secret key");
  }
  const issuer = `${supabaseUrl}/auth/v1`;
  let jwks = { keys: [] }, fetchedAt = -Infinity;

  async function loadJwks(force) {
    const t = now();
    if (!force && t - fetchedAt < jwksTtlMs) return;
    if (force && t - fetchedAt < minJwksRefetchMs) return; // don't let unknown kids hammer the endpoint
    let res;
    try { res = await fetchImpl(`${issuer}/.well-known/jwks.json`, { headers: { apikey: publishableKey } }); }
    catch { fail("jwks_unavailable", 503); }
    if (!res?.ok) fail("jwks_unavailable", 503);
    const body = await res.json().catch(() => null);
    if (!isPlainObject(body) || !Array.isArray(body.keys)) fail("jwks_unavailable", 503);
    jwks = { keys: body.keys.filter(isPlainObject) }; fetchedAt = t;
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
    const spec = ALLOWED_ALGS.get(header.alg);           // ES256 only: rejects none, HS256, RS256, anything else
    if (!spec) fail("alg_not_allowed");
    if (typeof header.kid !== "string" || !header.kid) fail("unknown_kid");
    const jwk = await keyFor(header.kid);
    if (jwk.kty !== spec.kty || jwk.crv !== spec.crv || (jwk.alg !== undefined && jwk.alg !== header.alg)) fail("alg_key_mismatch");
    if (jwk.use !== undefined && jwk.use !== "sig") fail("alg_key_mismatch");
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
    if (!Number.isFinite(c.exp) || c.exp <= t) fail("expired");               // no grace, no skew (R3)
    if (Number.isFinite(c.iat) && c.iat > t + FUTURE_TOLERANCE_SEC) fail("issued_in_future");
    if (typeof c.sub !== "string" || !UUID.test(c.sub)) fail("bad_sub");
    if (typeof c.session_id !== "string" || !UUID.test(c.session_id)) fail("bad_session_id");
    if (c.is_anonymous !== undefined && c.is_anonymous !== false) fail("anonymous");
    if (Array.isArray(c.amr) && c.amr.some((e) => e?.method === "anonymous")) fail("anonymous");
    return c;
  }

  // Read the caller's role from public.profiles through PostgREST, as the caller (RLS applies). No cache.
  async function lookupRole(token, sub) {
    if (typeof sub !== "string" || !UUID.test(sub)) fail("bad_sub");
    const url = `${supabaseUrl}/rest/v1/profiles?select=role&id=eq.${sub}`;
    let res;
    try {
      res = await fetchImpl(url, { headers: { apikey: publishableKey, Authorization: `Bearer ${token}`, Accept: "application/json" } });
    } catch { fail("profile_unavailable", 503); }
    if (!res?.ok) fail("profile_unavailable", 503);
    const rows = await res.json().catch(() => null);
    if (!Array.isArray(rows) || rows.length !== 1 || !isPlainObject(rows[0])) fail("no_profile", 403);
    const role = rows[0].role;
    if (!ROLES.includes(role)) fail("no_profile", 403);
    return role;
  }

  return { issuer, verifyAccessToken, lookupRole };
}

// 1. Fetch-Metadata / Origin. allowedOrigin is the fixed production origin (e.g. https://<site>).
export function checkRequestOrigin(request, allowedOrigin) {
  if (typeof allowedOrigin !== "string" || !/^https?:\/\/[^/]+$/.test(allowedOrigin)) fail("misconfigured", 503);
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== allowedOrigin) fail("bad_origin", 403);
  if (site !== null && site !== "same-origin") fail("bad_origin", 403);
  const safe = request.method === "GET" || request.method === "HEAD";
  if (!safe && site === null && origin === null) fail("bad_origin", 403); // state change with neither header
  return true;
}

// Sign-in time = the OLDEST primary amr entry (amr is ordered most recent first). [U] whether refresh keeps it.
export function signInTime(claims) {
  const amr = Array.isArray(claims?.amr) ? claims.amr : [];
  const ts = amr.filter((e) => isPlainObject(e) && PRIMARY_METHODS.has(e.method) && Number.isFinite(e.timestamp)).map((e) => e.timestamp);
  return ts.length ? Math.min(...ts) : null;
}

// 4. Session limits from the Blobs record. record = { sub, firstSeen, lastSeen, ended, stepUpFailures } or null.
// Absolute = earlier of (oldest primary amr sign-in, firstSeen) + 12 h (R5). Not-before refuses if EITHER is earlier.
export function checkSessionLimits(claims, { nowMs, record = null, notBeforeMs = null, idleMs = LIMITS.idleMs, absoluteMs = LIMITS.absoluteMs }) {
  if (!Number.isFinite(nowMs)) fail("misconfigured", 503);
  if (record !== null && !isPlainObject(record)) fail("session_store_unavailable", 503);
  if (record?.ended) fail("session_ended");
  if (record && record.sub !== claims.sub) fail("session_mismatch");
  const started = signInTime(claims);
  if (started === null) fail("no_sign_in_time");
  const signInMs = started * 1000;
  if (signInMs > nowMs + FUTURE_TOLERANCE_SEC * 1000) fail("sign_in_in_future");
  const firstSeen = Number.isFinite(record?.firstSeen) ? record.firstSeen : nowMs;
  if (notBeforeMs !== null) {
    if (!Number.isFinite(notBeforeMs)) fail("session_store_unavailable", 503);
    if (firstSeen < notBeforeMs || signInMs < notBeforeMs) fail("not_before");
  }
  const startMs = Math.min(signInMs, firstSeen);
  if (nowMs - startMs > absoluteMs) fail("session_too_old");
  const last = Number.isFinite(record?.lastSeen) ? record.lastSeen : signInMs;
  if (nowMs - last > idleMs) fail("session_idle");
  return true;
}

// 6b. Step-up freshness (R1): aal2 AND an amr entry whose method is exactly "totp", <= 5 min old.
// recovery, magiclink, otp, password, oauth never count. There is no "fresh sign-in" fallback.
export function checkFreshAuth(claims, { nowMs, maxAgeSec = LIMITS.stepUpMaxAgeSec } = {}) {
  if (!Number.isFinite(nowMs)) fail("misconfigured", 503);
  const t = Math.floor(nowMs / 1000);
  if (claims?.aal !== "aal2") fail("need_aal2", 403);
  const amr = Array.isArray(claims.amr) ? claims.amr : [];
  const fresh = amr.some((e) => isPlainObject(e) && e.method === "totp" && Number.isFinite(e.timestamp)
    && e.timestamp <= t + FUTURE_TOLERANCE_SEC && t - e.timestamp <= maxAgeSec);
  if (!fresh) fail("stale_auth", 403);
  return true;
}

// The whole gate for one request (Netlify Functions v2 Request). Returns { sub, sessionId, role, claims } or throws AuthError.
// sessionStore: { get(sessionId) → record|null, put(sessionId, record) }   (Blobs sessions/<session_id>, strong reads)
// notBeforeMs:  value of Blobs auth/not-before (ms) or null
// stepUp:       true on auth-stepup (counts failures; 5 refused step-ups end the session)
// confirmUser:  async (token) => void; wraps supabase.auth.getUser(token). Throw AuthError to refuse.
export async function authorize(verifier, request, {
  allowedOrigin, requireRole = "super_admin", nowMs, sessionStore, notBeforeMs = null, stepUp = false, confirmUser = null,
} = {}) {
  if (!sessionStore || typeof sessionStore.get !== "function" || typeof sessionStore.put !== "function") fail("misconfigured", 503);
  checkRequestOrigin(request, allowedOrigin);                                            // 1
  const m = /^Bearer ([A-Za-z0-9._-]+)$/.exec(request.headers.get("authorization") ?? ""); // 2
  if (!m) fail("missing_token");
  const token = m[1];
  const claims = await verifier.verifyAccessToken(token);                              // 3
  const sid = claims.session_id;

  let record;                                                                          // 4
  try { record = await sessionStore.get(sid); } catch { fail("session_store_unavailable", 503); }
  record ??= null;
  const endSession = async () => {
    try { await sessionStore.put(sid, { ...(record ?? { sub: claims.sub, firstSeen: nowMs }), ended: true }); } catch { /* still refused */ }
  };
  try {
    checkSessionLimits(claims, { nowMs, record, notBeforeMs });
  } catch (e) {
    if (e instanceof AuthError && ["session_idle", "session_too_old", "not_before", "no_sign_in_time"].includes(e.reason)) await endSession();
    throw e;
  }

  const role = await verifier.lookupRole(token, claims.sub);                           // 5
  // requireRole is a minimum: "user" admits any valid role, "super_admin" only super_admin. Unknown → refuse.
  if (!ROLES.includes(requireRole) || ROLES.indexOf(role) < ROLES.indexOf(requireRole)) fail("forbidden", 403);
  if (role === "super_admin" && claims.aal !== "aal2") fail("need_aal2", 403);           // 6 (R1)
  if (stepUp) {
    try { checkFreshAuth(claims, { nowMs }); } catch (e) {
      const failures = (Number.isFinite(record?.stepUpFailures) ? record.stepUpFailures : 0) + 1;
      const next = { ...(record ?? { sub: claims.sub, firstSeen: nowMs }), stepUpFailures: failures };
      if (failures >= LIMITS.maxStepUpFailures) next.ended = true;
      try { await sessionStore.put(sid, next); } catch { /* still refused */ }
      throw e;
    }
  }
  if (confirmUser) {                                                                   // 7
    try { await confirmUser(token); } catch (e) { if (e instanceof AuthError) throw e; fail("user_check_unavailable", 503); }
  }

  // 8. All checks passed: create the record (firstSeen) or refresh lastSeen at most once per minute.
  const due = !record || !Number.isFinite(record.lastSeen) || nowMs - record.lastSeen >= LIMITS.lastSeenWriteEveryMs;
  if (due) {
    const next = { ...(record ?? { sub: claims.sub, firstSeen: nowMs }), lastSeen: nowMs };
    try { await sessionStore.put(sid, next); } catch { fail("session_store_unavailable", 503); }
  }
  return { sub: claims.sub, sessionId: sid, role, claims };
}

// Map ANY error to a fail-closed outcome. AuthError keeps its 401/403/503; anything else (a bug, a TypeError) → 401.
// `reason` is for the server-side audit log only; the client sees a generic message.
const MESSAGES = { 401: "Please sign in again.", 403: "You don't have access to this.", 503: "Sign-in is unavailable right now. Try again shortly." };
export function toAuthFailure(err) {
  if (err instanceof AuthError && MESSAGES[err.status]) return { status: err.status, reason: err.reason };
  return { status: 401, reason: "internal_error" };
}
export function authFailureResponse(failure) {
  return new Response(JSON.stringify({ error: MESSAGES[failure.status] }), {
    status: failure.status, headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
// Convenience for a Function handler: { ok: true, auth } or { ok: false, failure, response }.
export async function gate(verifier, request, opts) {
  try { return { ok: true, auth: await authorize(verifier, request, opts) }; }
  catch (err) { const failure = toAuthFailure(err); return { ok: false, failure, response: authFailureResponse(failure) }; }
}

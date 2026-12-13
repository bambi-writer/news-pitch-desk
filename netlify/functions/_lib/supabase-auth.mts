// Supabase token + role gate for every Netlify Function (doc 11 §3e, doc 07 §3.2-§3.6). Fails closed.
// Owner: Garnet (supabase-auth-engineer). Ported from knowledge/supabase-auth-engineer/examples/verify-supabase-jwt.mjs.
// Node built-ins only (node:crypto, global fetch). No supabase-js getClaims, no jose, no JWT library (Ruby R3, TOK-8).
// Only SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are used. Never the secret / service_role key.
//
// CHECK ORDER (doc 11 §3e, Ruby R3). The first failure stops the request; later steps never run.
//   1. Fetch-Metadata / Origin against allowedOrigin() from site.mts (never the Host header)      403
//   2. Exactly one "Authorization: Bearer <jwt>" (no cookie, query or body token)                   401
//   3. Local ES256 verify against <SUPABASE_URL>/auth/v1/.well-known/jwks.json (network via
//      upstreamBase("supabase"), iss pinned to SUPABASE_URL): alg exactly ES256, kid in the JWKS,
//      EC P-256 key, ieee-p1363 signature, iss, aud === "authenticated" (string), role ===
//      "authenticated", exp > now (NO grace), nbf/iat not in the future, sub + session_id UUIDs,
//      not anonymous, amr present                                                                  401
//      (empty or unreachable JWKS → 503 "unavailable", session untouched: main-session ruling Q3)
//   4. Blobs session record + auth/not-before (strong reads): ended, not-before, idle, absolute   401
//   5. profiles.role via PostgREST with the publishable key + the caller's own bearer (RLS), no cache
//      (skipped for need:"session" = logout, L4)                                         403 / 503
//   6. super_admin needs aal2 (only /api/me may pass allowAal1) (skipped for need:"session")      403
//   7. highRisk (chat, step-up, approve, reject, logout): GET /auth/v1/user (revoked session)  401 / 503
//      B17: chat passes userCheckEveryMs (5 min) and skips getUser while userCheckedAt is fresh; userCheckedAt
//      is written only by markSeen after a successful getUser. Supabase 429 → 503 "busy", session not ended.
//   8. endpoint-specific checks (the caller's handler: kill switch, body, fresh TOTP, ...)
//   9. auth.markSeen(): writes lastSeen. withAuth() calls it only for responses < 400. A caller that
//      uses requireAuth() directly must call markSeen() after its own checks pass. If it forgets,
//      the session idles out after 30 min: the safe failure.
//
// SESSION RECORD RULE (Ruby L5; one rule, tested in tests/unit/auth/session-record.test.mjs):
//   Blobs store "sessions", key `sessions/<session_id>` = {sub, firstSeen, lastSeen?, ended?, failedStepUps}.
//   - CREATED in step 4, on the first request of a session that gets past step 3 (valid token), with
//     onlyIfNew, as {sub, firstSeen: now, failedStepUps: 0} and NO lastSeen. It is created even if a
//     later step (role, aal2, getUser) refuses the request: firstSeen only shortens a session, never extends it.
//   - IDLE is measured from `lastSeen ?? firstSeen`. lastSeen is written ONLY in step 9 (after every
//     check passed), at most once per 60 s, with onlyIfMatch so it can never overwrite an `ended` tombstone.
//   - ABSOLUTE is 12 h from min(oldest primary amr sign-in, firstSeen) (R5).
//   - NOT-BEFORE refuses if firstSeen OR the amr sign-in time is earlier (R5).
//   - ENDED is a tombstone: idle, absolute, not-before, no sign-in time, logout and 5 failed step-ups
//     set it; nothing ever clears it (a new sign-in gets a new session_id).
//   - The one session-field name for refused step-ups is `failedStepUps` (Ruby L1).
//
// PRIMARY_METHODS (Ruby L3) = the sign-in amr methods docs/11 §6 and doc 07 §3.2 name: password, oauth.
// A session whose amr has neither (e.g. only an email-link "otp"/"recovery" entry) is refused and
// ended: the person signs in with a password or Google. This is narrower than the knowledge example.
import { createHash, createHmac, createPublicKey, verify as cryptoVerify } from "node:crypto";
import { allowedOrigin as siteAllowedOrigin, upstreamBase } from "./site.mts";

// ---- constants ----------------------------------------------------------------------------------
export const ROLES: readonly string[] = Object.freeze(["user", "super_admin"]);
export const PRIMARY_METHODS: ReadonlySet<string> = new Set(["password", "oauth"]);
/** iat / nbf / amr timestamps may be this far ahead of our clock. NOT applied to exp (no grace, R3). */
export const FUTURE_TOLERANCE_SEC = 5;
export const LIMITS = Object.freeze({
  idleMs: 30 * 60 * 1000,
  absoluteMs: 12 * 60 * 60 * 1000,
  lastSeenWriteEveryMs: 60 * 1000,
  jwksTtlMs: 10 * 60 * 1000,        // doc 11 §3e: cached in memory per instance, <= 10 min
  jwksMinRefetchMs: 30 * 1000,      // unknown kid: at most one refetch per 30 s (TOK-8)
  maxTokenLength: 8192,
  upstreamTimeoutMs: 5000,
});
export const SESSION_KEY = (sessionId: string): string => `sessions/${sessionId}`;
export const NOT_BEFORE_KEY = "auth/not-before";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const B64URL = /^[A-Za-z0-9_-]+$/;
const SUPABASE_URL_RE = /^https:\/\/[a-z0-9-]+\.supabase\.co$/;

// ---- types --------------------------------------------------------------------------------------
export type Need = "session" | "any" | "super_admin";
export type Claims = {
  iss: string; aud: string; role: string; sub: string; session_id: string; exp: number;
  iat?: number; nbf?: number; aal?: string; amr: Array<{ method: string; timestamp: number }>;
  is_anonymous?: boolean; [k: string]: unknown;
};
export type SessionRecord = { sub: string; firstSeen: number; lastSeen?: number; userCheckedAt?: number; ended?: boolean; endedAt?: number; endedReason?: string; failedStepUps?: number };
/** The Netlify Blobs calls we use (fake-blobs implements the same). Reads must be strong. */
export type BlobStore = {
  getWithMetadata(key: string, opts?: { type?: "json"; consistency?: "strong" }): Promise<{ data: any; etag?: string } | null>;
  setJSON(key: string, value: unknown, opts?: { onlyIfNew?: boolean; onlyIfMatch?: string }): Promise<{ modified: boolean; etag?: string } | void>;
};
export type AuditEntry = { event: "auth_refused" | "session_ended"; reason: string; status: number; userId?: string; role?: string | null; sessionId?: string; ipHash?: string | null; at: number };
export type AuthDeps = {
  supabaseUrl: string;           // issuer pin (always the real-looking project URL)
  supabaseBase: string;          // network base: upstreamBase("supabase") (mock in local dev only)
  publishableKey: string;
  allowedOrigin: string;         // site.mts allowedOrigin()
  fetchImpl?: typeof fetch;
  now?: () => number;            // ms
  sessionSecret?: string;        // only for ipHash (L3)
};
export type RequireAuthOpts = {
  need: Need;
  highRisk?: boolean;
  /** B17: chat only. Skip getUser() if the last successful one for this session is newer than this (ms). */
  userCheckEveryMs?: number;
  allowAal1?: boolean;
  store: BlobStore;
  audit?: (e: AuditEntry) => unknown;
  deps?: AuthDeps;
};
export type AuthResult = {
  userId: string; sessionId: string; role: string | null; aal: string; claims: Claims;
  /** Count of verified MFA factors from getUser() (C15), or null if not checked / not returned [U]. */
  verifiedFactorCount: number | null;
  /** Step 9: write lastSeen (throttled, never revives an ended session). Never throws. */
  markSeen(): Promise<void>;
};

// ---- errors -------------------------------------------------------------------------------------
export class AuthFailure extends Error {
  status: number;
  reason: string;
  /** TEMPORARY DIAGNOSTIC (remove after login incident): class name of the bug behind "internal_error", safe word only. */
  errorClass?: string;
  constructor(reason: string, status = 401) { super(reason); this.name = "AuthFailure"; this.reason = reason; this.status = status; }
}
const fail = (reason: string, status = 401): never => { throw new AuthFailure(reason, status); };

// Generic text; `code` is a small fixed vocabulary the UI maps to screens (doc 07 §3.2). The reason
// stays server-side (audit only). Every 401 looks the same (TOK-14).
const PUBLIC: Record<number, { error: string; code: string }> = {
  401: { error: "Please sign in again.", code: "sign_in_again" },
  403: { error: "You don't have access to this.", code: "no_access" },
  503: { error: "Sign-in is unavailable right now. Try again shortly.", code: "unavailable" },
};
const CODE_403: Record<string, string> = { need_aal2: "need_totp", stale_auth: "stale_totp" };
const BODY_503: Record<string, { error: string; code: string }> = {
  user_check_busy: { error: "Sign-in check busy, try again in a minute.", code: "busy" },
};

/** Map ANY error to a fail-closed {status, reason}. A non-AuthFailure (a bug) is a 401. */
export function toAuthFailure(err: unknown): { status: number; reason: string } {
  if (err instanceof AuthFailure && PUBLIC[err.status]) return { status: err.status, reason: err.reason };
  return { status: 401, reason: "internal_error" };
}
export function authFailureResponse(err: unknown, requestId?: string, opts: { diagnose?: boolean } = {}): Response {
  const f = toAuthFailure(err);
  // A raw error (thrown before or outside requireAuth, e.g. a store that couldn't open) is logged here by class name;
  // AuthFailures were already logged by requireAuth.
  if (!(err instanceof AuthFailure)) logAuthFailure(null, f.status, f.reason, undefined, err);
  const body: Record<string, string> = { ...PUBLIC[f.status] };
  if (f.status === 403 && CODE_403[f.reason]) body.code = CODE_403[f.reason];
  if (f.status === 503 && BODY_503[f.reason]) Object.assign(body, BODY_503[f.reason]);
  // TEMPORARY DIAGNOSTIC (remove after login incident): only /api/me opts in, only for 401. Adds the fixed reason
  // word (this file's fail("...") literals; anything else → "other") and, for a non-auth bug, the error class name.
  // Never a token, claim, id, email or upstream text.
  if (opts.diagnose === true && f.status === 401) Object.assign(body, diagnosticWords(err, f.reason));
  if (typeof requestId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(requestId)) body.requestId = requestId;
  return new Response(JSON.stringify(body), {
    status: f.status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

// ---- helpers ------------------------------------------------------------------------------------
const isObj = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);

function b64urlJson(part: string): Record<string, any> {
  if (typeof part !== "string" || !B64URL.test(part)) fail("malformed");
  let v: unknown;
  try { v = JSON.parse(Buffer.from(part, "base64url").toString("utf8")); } catch { fail("malformed"); }
  if (!isObj(v)) fail("malformed");
  return v as Record<string, any>;
}

/** L3: IP hash for audit = HMAC-SHA256(SESSION_SECRET, "ip:" + ip), hex. null if no usable secret or ip. */
export function ipHash(ip: string | null | undefined, secret: string | null | undefined): string | null {
  if (typeof ip !== "string" || !ip || typeof secret !== "string" || secret.length < 32) return null;
  return createHmac("sha256", secret).update(`ip:${ip}`).digest("hex");
}

function env(name: string): string | undefined {
  const n = (globalThis as any).Netlify?.env?.get?.(name);
  return typeof n === "string" ? n : process.env[name];
}

/** Refuse a secret / service_role key passed as the "publishable" key (never use it, never log it). */
export function assertPublishableKey(key: unknown): asserts key is string {
  if (typeof key !== "string" || !key) throw new Error("SUPABASE_PUBLISHABLE_KEY missing");
  if (/^sb_secret_/i.test(key)) throw new Error("refusing a Supabase secret key: use the publishable key");
  if (key.startsWith("eyJ")) { // legacy JWT-style key: only the legacy anon key is acceptable
    let role: unknown = null;
    try { role = JSON.parse(Buffer.from(key.split(".")[1] ?? "", "base64url").toString("utf8"))?.role; } catch { /* below */ }
    if (role !== "anon") throw new Error("refusing a non-anon legacy key: use the publishable key");
  }
}

let defaultDepsCache: AuthDeps | null = null;
/** Deps from env + site.mts. Throws (→ 503 misconfigured) if SUPABASE_URL / the key are missing or wrong. */
export function defaultDeps(): AuthDeps {
  if (defaultDepsCache) return defaultDepsCache;
  const supabaseUrl = ((env("SUPABASE_URL") ?? process.env.SUPABASE_URL) ?? "").replace(/\/+$/, "");
  if (!SUPABASE_URL_RE.test(supabaseUrl)) throw new Error("SUPABASE_URL must be https://<ref>.supabase.co");
  const publishableKey = (env("SUPABASE_PUBLISHABLE_KEY") ?? process.env.SUPABASE_PUBLISHABLE_KEY);
  assertPublishableKey(publishableKey);
  defaultDepsCache = {
    supabaseUrl, publishableKey,
    supabaseBase: upstreamBase("supabase"),
    allowedOrigin: siteAllowedOrigin(),
    sessionSecret: (env("SESSION_SECRET") ?? process.env.SESSION_SECRET),
  };
  return defaultDepsCache;
}

async function fetchWithTimeout(fetchImpl: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), LIMITS.upstreamTimeoutMs);
  try { return await fetchImpl(url, { ...init, signal: ac.signal, redirect: "error" }); } finally { clearTimeout(t); }
}

// ---- step 3: verifier (one per deps set, JWKS cached in memory per instance) --------------------
type Verifier = { issuer: string; verifyAccessToken(token: string): Promise<Claims> };
const verifiers = new Map<string, Verifier>();

export function createVerifier(deps: AuthDeps): Verifier {
  if (!SUPABASE_URL_RE.test(deps.supabaseUrl ?? "")) throw new Error("SUPABASE_URL must be https://<ref>.supabase.co");
  assertPublishableKey(deps.publishableKey);
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const now = deps.now ?? Date.now;
  const issuer = `${deps.supabaseUrl}/auth/v1`;
  const jwksUrl = `${deps.supabaseBase.replace(/\/+$/, "")}/auth/v1/.well-known/jwks.json`;
  let keys: Array<Record<string, any>> = [];
  let fetchedAt = -Infinity;
  let lastAttempt = -Infinity;

  async function load(force: boolean): Promise<void> {
    const t = now();
    if (!force && t - fetchedAt < LIMITS.jwksTtlMs) return;
    if (force && t - lastAttempt < LIMITS.jwksMinRefetchMs) return; // unknown kids can't hammer the endpoint
    lastAttempt = t;
    let res: Response;
    try { res = await fetchWithTimeout(fetchImpl, jwksUrl, { headers: { apikey: deps.publishableKey, accept: "application/json" } }); }
    catch { if (t - fetchedAt < LIMITS.jwksTtlMs) return; keys = []; fail("jwks_unavailable", 503); }
    if (!res!.ok) { if (t - fetchedAt < LIMITS.jwksTtlMs) return; keys = []; fail("jwks_unavailable", 503); }
    const body = await res!.json().catch(() => null);
    if (!isObj(body) || !Array.isArray(body.keys)) { if (t - fetchedAt < LIMITS.jwksTtlMs) return; keys = []; fail("jwks_unavailable", 503); }
    // Keep only EC P-256 signing keys; everything else (RSA, oct, other curves) is ignored (TOK-6).
    keys = body.keys.filter((k: unknown) => isObj(k) && k.kty === "EC" && k.crv === "P-256" && typeof k.kid === "string"
      && typeof k.x === "string" && typeof k.y === "string" && (k.alg === undefined || k.alg === "ES256") && (k.use === undefined || k.use === "sig"));
    fetchedAt = t;
  }

  async function keyFor(kid: string): Promise<Record<string, any>> {
    await load(false);
    let jwk = keys.find((k) => k.kid === kid);
    if (!jwk) { await load(true); jwk = keys.find((k) => k.kid === kid); }
    if (!jwk) { if (keys.length === 0) fail("jwks_empty", 503); fail("unknown_kid"); } // jwks_empty: project still on HS256 (TOK-9); 503 per main-session ruling Q3
    return jwk!;
  }

  async function verifyAccessToken(token: string): Promise<Claims> {
    if (typeof token !== "string" || !token || token.length > LIMITS.maxTokenLength) fail("missing_token");
    const parts = token.split(".");
    if (parts.length !== 3) fail("malformed");
    const [h, p, s] = parts;
    const header = b64urlJson(h);
    if (header.alg !== "ES256") fail("alg_not_allowed");             // exact string: none, HS*, RS*, es256 all refused
    if (typeof header.kid !== "string" || !header.kid) fail("unknown_kid");
    if (!B64URL.test(s)) fail("malformed");
    const sig = Buffer.from(s, "base64url");
    if (sig.length !== 64) fail("bad_signature");                    // ieee-p1363 only: DER or wrong length refused
    const jwk = await keyFor(header.kid);
    let ok = false;
    try {
      const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y }, format: "jwk" });
      ok = cryptoVerify("sha256", Buffer.from(`${h}.${p}`), { key, dsaEncoding: "ieee-p1363" }, sig);
    } catch { ok = false; }
    if (!ok) fail("bad_signature");

    const c = b64urlJson(p);
    const t = Math.floor(now() / 1000);
    if (c.iss !== issuer) fail("wrong_iss");
    if (c.aud !== "authenticated") fail("wrong_aud");                // string only (TOK-5, TOK-16)
    if (c.role !== "authenticated") fail("wrong_role_claim");
    if (!Number.isFinite(c.exp) || c.exp <= t) fail("expired");       // NO grace, NO skew (R3, TOK-2)
    if (c.nbf !== undefined && (!Number.isFinite(c.nbf) || c.nbf > t + FUTURE_TOLERANCE_SEC)) fail("not_yet_valid");
    if (c.iat !== undefined && (!Number.isFinite(c.iat) || c.iat > t + FUTURE_TOLERANCE_SEC)) fail("issued_in_future");
    if (typeof c.sub !== "string" || !UUID.test(c.sub)) fail("bad_sub");
    if (typeof c.session_id !== "string" || !UUID.test(c.session_id)) fail("bad_session_id");
    if (c.is_anonymous !== undefined && c.is_anonymous !== false) fail("anonymous");
    if (!Array.isArray(c.amr) || c.amr.length === 0) fail("no_amr");
    if (c.amr.some((e: any) => !isObj(e) || e.method === "anonymous")) fail("anonymous");
    if (c.aal !== undefined && c.aal !== "aal1" && c.aal !== "aal2") fail("bad_aal");
    return c as Claims;
  }

  return { issuer, verifyAccessToken };
}

/** One verifier (and JWKS cache) per deps: by URL for env deps, per deps object when tests inject fetch/now. */
const injected = new WeakMap<AuthDeps, Verifier>();
function getVerifier(deps: AuthDeps): Verifier {
  if (deps.fetchImpl || deps.now) {
    let v = injected.get(deps);
    if (!v) { v = createVerifier(deps); injected.set(deps, v); }
    return v;
  }
  const k = `${deps.supabaseUrl}|${deps.supabaseBase}`;
  let v = verifiers.get(k);
  if (!v) { v = createVerifier(deps); verifiers.set(k, v); }
  return v;
}

// ---- step 1 -------------------------------------------------------------------------------------
const STATE_CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
/** Fetch-Metadata / Origin. allowed = site.mts allowedOrigin(); never derived from Host / X-Forwarded-Host (M4). */
export function checkRequestOrigin(req: Request, allowed: string): true {
  if (typeof allowed !== "string" || !/^https?:\/\/[^/]+$/.test(allowed)) fail("misconfigured", 503);
  const site = req.headers.get("sec-fetch-site");
  const origin = req.headers.get("origin");
  if (STATE_CHANGING.has(req.method.toUpperCase())) {
    if (site !== null) { if (site !== "same-origin") fail("bad_origin", 403); }
    else if (origin !== allowed) fail("bad_origin", 403);     // absent both, "null", foreign, prefix tricks → 403
    if (origin !== null && origin !== allowed) fail("bad_origin", 403);
    return true;
  }
  // GET / HEAD / OPTIONS: never cross-site or same-site; "none" (typed URL) and same-origin are fine.
  if (site !== null && site !== "same-origin" && site !== "none") fail("bad_origin", 403);
  if (origin !== null && origin !== allowed) fail("bad_origin", 403);
  return true;
}

// ---- step 2 -------------------------------------------------------------------------------------
export function bearerToken(req: Request): string {
  const m = /^Bearer ([A-Za-z0-9._-]+)$/.exec(req.headers.get("authorization") ?? ""); // duplicates join with ", " → refused
  if (!m) fail("missing_token");
  return m![1];
}

// ---- step 4 helpers -----------------------------------------------------------------------------
/** Oldest primary (password / oauth) amr timestamp in unix seconds, or null. [U] whether refresh keeps it. */
export function signInTime(claims: { amr?: unknown }): number | null {
  const amr = Array.isArray(claims?.amr) ? claims.amr : [];
  const ts = amr.filter((e: any) => isObj(e) && PRIMARY_METHODS.has(e.method) && Number.isFinite(e.timestamp)).map((e: any) => e.timestamp as number);
  return ts.length ? Math.min(...ts) : null;
}

/** Pure check of the session rules. Throws AuthFailure(401) with a reason; `endIt` says whether to tombstone. */
export function evaluateSession(claims: Claims, record: SessionRecord, nowMs: number, notBeforeMs: number | null): void {
  if (record.sub !== claims.sub) fail("session_mismatch");
  if (record.ended) fail("session_ended");
  const started = signInTime(claims);
  if (started === null) fail("no_sign_in_time");
  const signInMs = started! * 1000;
  if (signInMs > nowMs + FUTURE_TOLERANCE_SEC * 1000) fail("sign_in_in_future");
  if (!Number.isFinite(record.firstSeen)) fail("session_store_unavailable", 503);
  if (notBeforeMs !== null && (record.firstSeen < notBeforeMs || signInMs < notBeforeMs)) fail("not_before");
  if (nowMs - Math.min(signInMs, record.firstSeen) > LIMITS.absoluteMs) fail("session_too_old");
  const last = Number.isFinite(record.lastSeen) ? (record.lastSeen as number) : record.firstSeen;
  if (nowMs - last > LIMITS.idleMs) fail("session_idle");
}
const ENDING_REASONS = new Set(["session_idle", "session_too_old", "not_before", "no_sign_in_time", "sign_in_in_future"]);

async function readJson(store: BlobStore, key: string): Promise<{ data: any; etag?: string } | null> {
  try { return (await store.getWithMetadata(key, { type: "json", consistency: "strong" })) ?? null; }
  catch { return fail("session_store_unavailable", 503); }
}

/** Compare-and-set update of a session record, a few retries. Returns the written record or null. */
export async function updateSession(store: BlobStore, sessionId: string, mutate: (r: SessionRecord) => SessionRecord | null): Promise<SessionRecord | null> {
  for (let i = 0; i < 4; i++) {
    const cur = await readJson(store, SESSION_KEY(sessionId));
    if (!cur || !isObj(cur.data)) return null;
    const next = mutate(cur.data as SessionRecord);
    if (!next) return null;
    const res = await store.setJSON(SESSION_KEY(sessionId), next, { onlyIfMatch: cur.etag });
    if (!res || res.modified) return next;
  }
  return null;
}

/** Write the `ended` tombstone (logout, timeouts, failed step-ups). Never revives. True if the record is ended. */
export async function endSession(store: BlobStore, sessionId: string, sub: string, reason: string, nowMs = Date.now()): Promise<boolean> {
  if (!UUID.test(sessionId) || !UUID.test(sub)) return false;
  try {
    const created = await store.setJSON(SESSION_KEY(sessionId), { sub, firstSeen: nowMs, failedStepUps: 0, ended: true, endedAt: nowMs, endedReason: reason }, { onlyIfNew: true });
    if (created && created.modified) return true;
    const r = await updateSession(store, sessionId, (rec) => (rec.sub !== sub ? null : rec.ended ? rec : { ...rec, ended: true, endedAt: nowMs, endedReason: reason }));
    return !!r?.ended;
  } catch { return false; }
}

/** Sign out everyone (R5): auth/not-before = now. Never moves backwards, never into the future (LIM-14).
 *  The CALLER must have passed requireAuth({need:"super_admin", highRisk:true}) at aal2 first. */
export async function setNotBefore(store: BlobStore, nowMs = Date.now()): Promise<number> {
  for (let i = 0; i < 4; i++) {
    const cur = await readJson(store, NOT_BEFORE_KEY);
    const prev = Number.isFinite(cur?.data?.at) ? (cur!.data.at as number) : null;
    if (prev !== null && prev >= nowMs) return prev;
    const res = cur ? await store.setJSON(NOT_BEFORE_KEY, { at: nowMs }, { onlyIfMatch: cur.etag })
                    : await store.setJSON(NOT_BEFORE_KEY, { at: nowMs }, { onlyIfNew: true });
    if (!res || res.modified) return nowMs;
  }
  return fail("session_store_unavailable", 503);
}

// ---- step 5 / 7 ---------------------------------------------------------------------------------
async function lookupRole(deps: AuthDeps, token: string, sub: string): Promise<string> {
  const url = `${deps.supabaseBase.replace(/\/+$/, "")}/rest/v1/profiles?select=role&id=eq.${sub}`;
  let res: Response;
  try {
    res = await fetchWithTimeout(deps.fetchImpl ?? globalThis.fetch, url, {
      headers: { apikey: deps.publishableKey, Authorization: `Bearer ${token}`, Accept: "application/json" },
    });
  } catch { return fail("profile_unavailable", 503); }
  if (res.status === 401 || res.status === 403) fail("profile_refused", 403);
  if (!res.ok) fail("profile_unavailable", 503);
  const rows = await res.json().catch(() => null);
  if (!Array.isArray(rows)) fail("profile_unavailable", 503);
  if (rows.length !== 1 || !isObj(rows[0])) fail("no_profile", 403);
  const role = rows[0].role;
  if (typeof role !== "string" || !ROLES.includes(role)) fail("unknown_role", 403);
  return role;
}

async function confirmUser(deps: AuthDeps, token: string, sub: string): Promise<number | null> {
  let res: Response;
  try {
    res = await fetchWithTimeout(deps.fetchImpl ?? globalThis.fetch, `${deps.supabaseBase.replace(/\/+$/, "")}/auth/v1/user`, {
      headers: { apikey: deps.publishableKey, Authorization: `Bearer ${token}`, Accept: "application/json" },
    });
  } catch { return fail("user_check_unavailable", 503); }
  if (res.status === 429) fail("user_check_busy", 503); // B17: never let through, never end the session
  if (res.status === 401 || res.status === 403 || res.status === 404) fail("session_revoked"); // session_not_found / user_not_found
  if (!res.ok) fail("user_check_unavailable", 503);
  const u = await res.json().catch(() => null);
  if (!isObj(u) || u.id !== sub) fail("user_mismatch");
  if (!Array.isArray(u.factors)) return null; // [U] whether /user returns factors (C15)
  return u.factors.filter((f: any) => isObj(f) && f.status === "verified").length;
}

// ---- the gate -----------------------------------------------------------------------------------
/**
 * need: "super_admin" (data + console), "any" (any valid role; /api/me), "session" (logout: steps 1-4 + 7 only, L4).
 * highRisk: also getUser() (chat, step-up, approve, reject, logout). allowAal1: only /api/me.
 * Returns AuthResult or throws AuthFailure. Never writes lastSeen itself (see markSeen).
 */
export async function requireAuth(req: Request, context: any, opts: RequireAuthOpts): Promise<AuthResult> {
  const { need, highRisk = false, allowAal1 = false, store, audit, userCheckEveryMs } = opts ?? ({} as RequireAuthOpts);
  let deps: AuthDeps;
  try { deps = opts?.deps ?? defaultDeps(); } catch { return fail("misconfigured", 503); }
  if (!["session", "any", "super_admin"].includes(need)) fail("misconfigured", 503);
  if (!store || typeof store.getWithMetadata !== "function" || typeof store.setJSON !== "function") fail("misconfigured", 503);
  const now = deps.now ?? Date.now;
  const ctxIp = typeof context?.ip === "string" ? context.ip : null;
  let claims: Claims | null = null;
  let role: string | null = null;

  const report = async (e: Omit<AuditEntry, "at" | "ipHash">) => {
    if (!audit) return;
    try { await audit({ ...e, ipHash: ipHash(ctxIp, deps.sessionSecret), at: now() }); } catch { /* audit never changes the outcome */ }
  };

  try {
    checkRequestOrigin(req, deps.allowedOrigin);                                            // 1
    const token = bearerToken(req);                                                         // 2
    claims = await getVerifier(deps).verifyAccessToken(token);                             // 3
    const sid = claims.session_id;
    const nowMs = now();

    // 4. session record (create with onlyIfNew if absent; never lastSeen here)
    let cur = await readJson(store, SESSION_KEY(sid));
    if (!cur) {
      try { await store.setJSON(SESSION_KEY(sid), { sub: claims.sub, firstSeen: nowMs, failedStepUps: 0 }, { onlyIfNew: true }); }
      catch { fail("session_store_unavailable", 503); }
      cur = await readJson(store, SESSION_KEY(sid)); // re-read: a concurrent first request may have won
    }
    if (!cur || !isObj(cur.data)) fail("session_store_unavailable", 503);
    const record = cur!.data as SessionRecord;
    const nb = await readJson(store, NOT_BEFORE_KEY);
    const notBeforeMs = nb === null ? null : Number.isFinite(nb.data?.at) ? (nb.data.at as number) : fail("session_store_unavailable", 503);
    try { evaluateSession(claims, record, nowMs, notBeforeMs as number | null); }
    catch (e) {
      if (e instanceof AuthFailure && ENDING_REASONS.has(e.reason)) {
        await endSession(store, sid, claims.sub, e.reason, nowMs);
        await report({ event: "session_ended", reason: e.reason, status: 401, userId: claims.sub, sessionId: sid });
      }
      throw e;
    }

    // 5-6. role under RLS (no cache) and aal2; skipped for logout (need "session")
    if (need !== "session") {
      role = await lookupRole(deps, token, claims.sub);
      if (need === "super_admin" && role !== "super_admin") fail("forbidden", 403);
      if (role === "super_admin" && claims.aal !== "aal2" && !allowAal1) fail("need_aal2", 403);
    }

    // 7. revoked session (high-risk only)
    // B17: chat may pass userCheckEveryMs (5 min); step-up, approve, reject, logout always check.
    let verifiedFactorCount: number | null = null;
    let userChecked = false;
    if (highRisk) {
      const recent = Number.isFinite(userCheckEveryMs) && Number.isFinite(record.userCheckedAt)
        && nowMs - (record.userCheckedAt as number) >= 0 && nowMs - (record.userCheckedAt as number) < (userCheckEveryMs as number);
      if (!recent) { verifiedFactorCount = await confirmUser(deps, token, claims.sub); userChecked = true; }
    }

    // 9 (deferred). lastSeen: throttled, CAS on the etag we read, so it can't overwrite an `ended` written since.
    const etag = cur!.etag;
    let seen = false;
    const markSeen = async (): Promise<void> => {
      if (seen) return; seen = true;
      const t = now();
      // userCheckedAt is written only here, together with lastSeen, after a successful getUser (B17).
      if (!userChecked && Number.isFinite(record.lastSeen) && t - (record.lastSeen as number) < LIMITS.lastSeenWriteEveryMs) return;
      const next: SessionRecord = { ...record, lastSeen: t };
      if (userChecked) next.userCheckedAt = nowMs;
      try { await store.setJSON(SESSION_KEY(sid), next, etag ? { onlyIfMatch: etag } : {}); } catch { /* idle may expire: safe */ }
    };
    return { userId: claims.sub, sessionId: sid, role, aal: claims.aal ?? "aal1", claims, verifiedFactorCount, markSeen };
  } catch (e) {
    const f = toAuthFailure(e);
    logAuthFailure(req, f.status, f.reason, need, e instanceof AuthFailure ? undefined : e);
    if (f.status === 403) await report({ event: "auth_refused", reason: f.reason, status: 403, userId: claims?.sub, role, sessionId: claims?.session_id });
    if (e instanceof AuthFailure) throw e;
    const af = new AuthFailure("internal_error", 401);
    af.errorClass = safeClass(e); // TEMPORARY DIAGNOSTIC (remove after login incident)
    throw af;
  }
}

// ---- diagnostic log (production incident 2026-12-13) ---------------------------------------------
// One warn line per refused request so Netlify function logs show WHY, e.g.
//   {"at":"auth","route":"/api/me","status":401,"reason":"unknown_kid","need":"any"}
// Only fixed code words: the reason is one of this file's fail("...") literals (anything else → "other"), the route
// is the URL path (no query, safe characters only), and for a non-AuthFailure bug only the error's class name.
// Never the token, header, claims, sub, session id, email, IP or any upstream text.
const LOG_WORD = /^[a-z0-9_]{1,40}$/;
const CLASS_WORD = /^[A-Za-z]{1,40}$/;
const safeClass = (e: unknown): string => { const n = (e as any)?.name; return typeof n === "string" && CLASS_WORD.test(n) ? n : "unknown"; };
/** TEMPORARY DIAGNOSTIC (remove after login incident): {reason} or {reason:"internal_error", error:"<Class>"}. */
export function diagnosticWords(err: unknown, reason: string): { reason: string; error?: string } {
  const out: { reason: string; error?: string } = { reason: LOG_WORD.test(reason) ? reason : "other" };
  if (!(err instanceof AuthFailure)) out.error = safeClass(err);
  else if (typeof err.errorClass === "string") out.error = CLASS_WORD.test(err.errorClass) ? err.errorClass : "unknown";
  return out;
}
export function authLogLine(req: Request | null, status: number, reason: string, need?: string, err?: unknown): Record<string, unknown> {
  let route = "?";
  try { route = new URL(req?.url ?? "").pathname.replace(/[^A-Za-z0-9/_-]/g, "").slice(0, 80) || "/"; } catch { /* keep "?" */ }
  const line: Record<string, unknown> = { at: "auth", route, status, reason: LOG_WORD.test(reason) ? reason : "other" };
  if (typeof need === "string" && LOG_WORD.test(need)) line.need = need;
  if (err !== undefined) line.error = safeClass(err);
  return line;
}
function logAuthFailure(req: Request | null, status: number, reason: string, need?: string, err?: unknown): void {
  try { console.warn(JSON.stringify(authLogLine(req, status, reason, need, err))); } catch { /* logging never changes the outcome */ }
}

/** Wrap a Functions v2 handler. lastSeen is written only when the handler answers < 400. */
export function withAuth(
  handler: (req: Request, context: any, auth: AuthResult) => Promise<Response> | Response,
  opts: Omit<RequireAuthOpts, "store"> & { store: BlobStore | (() => BlobStore) },
) {
  return async (req: Request, context: any): Promise<Response> => {
    let auth: AuthResult;
    try {
      const store = typeof opts.store === "function" ? (opts.store as () => BlobStore)() : opts.store;
      auth = await requireAuth(req, context, { ...opts, store });
    } catch (e) { return authFailureResponse(e, typeof context?.requestId === "string" ? context.requestId : undefined); }
    const res = await handler(req, context, auth);
    if (res.status < 400) await auth.markSeen();
    return res;
  };
}

/** sha256 hex helper (step-up keys). */
export const sha256Hex = (s: string): string => createHash("sha256").update(s).digest("hex");

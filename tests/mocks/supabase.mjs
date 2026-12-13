// Mock Supabase (Auth + PostgREST profiles) for unit tests, `npm run dev:mock` and e2e. TEST ONLY.
// Owner: Garnet (supabase-auth-engineer). Served by tests/mocks/server.mjs under /supabase (prefix stripped).
//
// The signing key is DERIVED from a fixed public seed, so every process (the mock server, the Playwright
// test runner, a unit test) signs and verifies with the same ES256 key without a private key in the repo.
// It is worthless outside tests: anyone can derive it, and the real project's JWKS never contains it.
//
// Exports:
//   mintToken({sub, sessionId, aal, amr, role, ...}) -> string   ES256 access token, iss = SUPABASE_URL/auth/v1
//       role = the APP role the mock profiles table should return ("user" | "super_admin"); the JWT "role"
//       claim is always "authenticated". The app role travels in a mock-only claim (x_mock_profile_role)
//       that only this mock reads; the real Functions read the role from PostgREST (doc 11 §3e step 5).
//   signJwt(header, payload), publicJwk, jwks(), TEST_KID, MOCK_SUPABASE_URL, MOCK_PASSWORD, MOCK_TOTP_CODE
//   handle(req, url, state) -> Response | null
//
// Routes (after the /supabase prefix):
//   GET  /auth/v1/.well-known/jwks.json                         JWKS (switchable: ok | empty | down | html)
//   GET  /rest/v1/profiles?select=role&id=eq.<uuid>             RLS emulation: own row only, needs apikey + bearer
//   GET  /auth/v1/user                                          getUser (403 session_not_found when revoked)
//   POST /auth/v1/token?grant_type=password|refresh_token|pkce   sessions
//   GET  /auth/v1/authorize?provider=google&redirect_to=...      302 to redirect_to?code=...
//   POST /auth/v1/factors                                        TOTP enrol (no QR, text secret only)
//   POST /auth/v1/factors/<id>/challenge, /factors/<id>/verify   MFA (code MOCK_TOTP_CODE)
//   POST /auth/v1/logout?scope=global|local|others               revokes sessions
//   POST /auth/v1/signup, /auth/v1/recover                       generic answers (signup_disabled when closed)
//   POST /__test/profile {sub, role}                             set a profile role (demotion tests)
//   POST /__test/config  {jwks, signupsClosed, totpRefreshesAmr, getUser, profiles}   switch behaviours
import { createECDH, createHash, createPrivateKey, createPublicKey, sign as cryptoSign, verify as cryptoVerify, randomUUID } from "node:crypto";

export const MOCK_SUPABASE_URL = (process.env.SUPABASE_URL || "https://localmockref000000000.supabase.co").replace(/\/+$/, "");
export const TEST_KID = "npd-test-es256-1";
export const MOCK_PASSWORD = "test-password-not-real";
export const MOCK_TOTP_CODE = "123456";
export const MOCK_USERS = Object.freeze({
  "super_admin@example.edu": { sub: "00000000-0000-4000-8000-000000000001", role: "super_admin" },
  "user@example.edu": { sub: "00000000-0000-4000-8000-000000000002", role: "user" },
});
const ACCESS_TTL_SEC = 600; // doc 11 §1: ~10-15 min recommended

// ---- deterministic test key (P-256) -------------------------------------------------------------
const SEED = "news-pitch-desk/tests/mocks/supabase.mjs/es256-test-key/v1";
const ecdh = createECDH("prime256v1");
ecdh.setPrivateKey(createHash("sha256").update(SEED).digest());
const pub = ecdh.getPublicKey(); // 0x04 || x || y
const b64u = (buf) => Buffer.from(buf).toString("base64url");
export const publicJwk = Object.freeze({
  kty: "EC", crv: "P-256", x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)), kid: TEST_KID, alg: "ES256", use: "sig",
});
const privateKey = createPrivateKey({ key: { kty: "EC", crv: "P-256", x: publicJwk.x, y: publicJwk.y, d: b64u(ecdh.getPrivateKey()) }, format: "jwk" });
const publicKey = createPublicKey({ key: { kty: "EC", crv: "P-256", x: publicJwk.x, y: publicJwk.y }, format: "jwk" });
export const jwks = () => ({ keys: [{ ...publicJwk }] });

/** Sign any header/payload with the test key (ES256, ieee-p1363). Tests use it to build hostile tokens too. */
export function signJwt(header, payload, key = privateKey) {
  const h = b64u(JSON.stringify(header));
  const p = b64u(JSON.stringify(payload));
  const s = cryptoSign("sha256", Buffer.from(`${h}.${p}`), { key, dsaEncoding: "ieee-p1363" });
  return `${h}.${p}.${b64u(s)}`;
}

/**
 * Mint a Supabase-shaped access token.
 * @param o.sub        user UUID
 * @param o.sessionId  session UUID (claim session_id)
 * @param o.aal        "aal1" | "aal2" (default aal1)
 * @param o.amr        [{method, timestamp}] most recent first (default: one fresh password entry)
 * @param o.role       app role for the mock profiles table ("user" default | "super_admin")
 * @param o.now        unix seconds (default now); o.exp / o.iat override; o.claims merges extra claims
 */
export function mintToken({ sub, sessionId, aal = "aal1", amr, role = "user", now, exp, iat, ttlSec = ACCESS_TTL_SEC, claims = {}, header = {} } = {}) {
  const t = Number.isFinite(now) ? now : Math.floor(Date.now() / 1000);
  const payload = {
    iss: `${MOCK_SUPABASE_URL}/auth/v1`, aud: "authenticated", role: "authenticated",
    sub: sub ?? MOCK_USERS["user@example.edu"].sub, session_id: sessionId ?? randomUUID(),
    iat: iat ?? t, exp: exp ?? t + ttlSec, aal,
    amr: amr ?? [{ method: "password", timestamp: t }],
    is_anonymous: false, email: "", app_metadata: { provider: "email" }, user_metadata: {},
    x_mock_profile_role: role, // MOCK ONLY: read by this mock's PostgREST emulation, never by app code
    ...claims,
  };
  return signJwt({ alg: "ES256", typ: "JWT", kid: TEST_KID, ...header }, payload);
}

/** Verify a token with the test key (mock-internal). Returns claims or null. */
export function readToken(token) {
  try {
    const [h, p, s] = String(token).split(".");
    const header = JSON.parse(Buffer.from(h, "base64url").toString("utf8"));
    if (header.alg !== "ES256" || header.kid !== TEST_KID) return null;
    const ok = cryptoVerify("sha256", Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"));
    if (!ok) return null;
    const c = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
    if (!Number.isFinite(c.exp) || c.exp <= Math.floor(Date.now() / 1000)) return null;
    return c;
  } catch { return null; }
}

// ---- state --------------------------------------------------------------------------------------
function sb(state) {
  state.supabase ??= {
    jwks: "ok",                 // ok | empty | down | html
    getUser: "ok",              // ok | down
    signupsClosed: false,
    totpRefreshesAmr: true,     // STEP-21: false = a second verify on an aal2 session keeps the old totp time
    profiles: {},               // sub -> role override (wins over the token hint)
    revokedSessions: [], sessionsBySub: {}, refresh: {}, challenges: {},
    counts: { jwks: 0, profiles: 0, user: 0, token: 0, verify: 0, logout: 0 },
  };
  return state.supabase;
}

const json = (status, body, headers = {}) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const bearer = (req) => /^Bearer ([A-Za-z0-9._-]+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? null;
async function body(req) { try { return await req.json(); } catch { return {}; } }

function issueSession(s, { sub, sessionId, aal, amr, role }) {
  const sid = sessionId ?? randomUUID();
  (s.sessionsBySub[sub] ??= []).includes(sid) || s.sessionsBySub[sub].push(sid);
  const access = mintToken({ sub, sessionId: sid, aal, amr, role });
  const refresh = `mock-refresh-${randomUUID()}`;
  s.refresh[refresh] = { sub, sessionId: sid, aal, amr, role };
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: access, token_type: "bearer", expires_in: ACCESS_TTL_SEC, expires_at: now + ACCESS_TTL_SEC, refresh_token: refresh,
    user: userObject({ sub, role, aal }),
  };
}
function userObject({ sub, role, aal }) {
  const email = Object.entries(MOCK_USERS).find(([, u]) => u.sub === sub)?.[0] ?? "someone@example.edu";
  return {
    id: sub, aud: "authenticated", role: "authenticated", email, app_metadata: { provider: "email" }, user_metadata: {},
    factors: role === "super_admin" || aal === "aal2" ? [{ id: "mock-totp-factor", factor_type: "totp", status: "verified" }] : [],
  };
}
const isRevoked = (s, c) => s.revokedSessions.includes(c.session_id);
const appRole = (s, c) => s.profiles[c.sub] ?? (c.x_mock_profile_role === "super_admin" ? "super_admin" : "user");

export async function handle(req, url, state) {
  const s = sb(state);
  const p = url.pathname;
  const m = req.method;

  if (p === "/__test/profile" && m === "POST") {
    const b = await body(req);
    if (typeof b.sub !== "string" || !["user", "super_admin", null].includes(b.role ?? null)) return json(400, { error: "bad" });
    if (b.role === null) delete s.profiles[b.sub]; else s.profiles[b.sub] = b.role;
    return json(200, { ok: true });
  }
  if (p === "/__test/config" && m === "POST") {
    const b = await body(req);
    for (const k of ["jwks", "getUser", "signupsClosed", "totpRefreshesAmr"]) if (k in b) s[k] = b[k];
    if (b.profiles && typeof b.profiles === "object") Object.assign(s.profiles, b.profiles);
    if (Array.isArray(b.revokedSessions)) s.revokedSessions.push(...b.revokedSessions);
    return json(200, { ok: true });
  }

  if (p === "/auth/v1/.well-known/jwks.json" && m === "GET") {
    s.counts.jwks++;
    if (s.jwks === "down") return json(503, { message: "unavailable" });
    if (s.jwks === "html") return new Response("<html>oops</html>", { status: 200, headers: { "content-type": "text/html" } });
    return json(200, s.jwks === "empty" ? { keys: [] } : jwks());
  }

  if (p === "/rest/v1/profiles" && m === "GET") {
    s.counts.profiles++;
    if (!req.headers.get("apikey")) return json(401, { message: "No API key found in request" });
    const c = readToken(bearer(req));
    if (!c) return json(401, { code: "PGRST301", message: "JWT invalid" });
    const id = /^eq\.([0-9a-f-]{36})$/i.exec(url.searchParams.get("id") ?? "")?.[1];
    // RLS: (select auth.uid()) = id. Another user's id -> [] (not an error), as PostgREST does.
    if (!id || id.toLowerCase() !== String(c.sub).toLowerCase()) return json(200, []);
    return json(200, [{ role: appRole(s, c) }]);
  }

  if (p === "/auth/v1/user" && m === "GET") {
    s.counts.user++;
    if (s.getUser === "down") return json(503, { message: "unavailable" });
    const c = readToken(bearer(req));
    if (!c) return json(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
    if (isRevoked(s, c)) return json(403, { code: 403, error_code: "session_not_found", msg: "Session from session_id claim in JWT does not exist" });
    return json(200, userObject({ sub: c.sub, role: appRole(s, c), aal: c.aal }));
  }

  if (p === "/auth/v1/token" && m === "POST") {
    s.counts.token++;
    const grant = url.searchParams.get("grant_type");
    const b = await body(req);
    const now = Math.floor(Date.now() / 1000);
    if (grant === "password") {
      const u = MOCK_USERS[String(b.email ?? "").toLowerCase()];
      if (!u || b.password !== MOCK_PASSWORD) return json(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
      return json(200, issueSession(s, { sub: u.sub, aal: "aal1", amr: [{ method: "password", timestamp: now }], role: u.role }));
    }
    if (grant === "refresh_token") {
      const r = s.refresh[b.refresh_token];
      if (!r || s.revokedSessions.includes(r.sessionId)) {
        return json(400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" });
      }
      delete s.refresh[b.refresh_token]; // single use
      return json(200, issueSession(s, r)); // same session_id, amr kept
    }
    if (grant === "pkce") {
      if (typeof b.auth_code !== "string" || !b.auth_code.startsWith("mock-code-") || typeof b.code_verifier !== "string" || !b.code_verifier) {
        return json(400, { code: 400, error_code: "bad_code_verifier", msg: "invalid flow state" });
      }
      const u = MOCK_USERS["super_admin@example.edu"];
      return json(200, issueSession(s, { sub: u.sub, aal: "aal1", amr: [{ method: "oauth", timestamp: now }], role: u.role }));
    }
    return json(400, { error_code: "unsupported_grant_type" });
  }

  if (p === "/auth/v1/authorize" && m === "GET") {
    const to = url.searchParams.get("redirect_to") ?? "";
    if (url.searchParams.get("provider") !== "google" || url.searchParams.get("code_challenge_method")?.toLowerCase() !== "s256") {
      return json(400, { error_code: "validation_failed" });
    }
    let target;
    try { target = new URL(to); } catch { return json(400, { error_code: "validation_failed" }); }
    target.search = `?code=mock-code-${randomUUID()}`;
    return new Response(null, { status: 302, headers: { location: target.href } });
  }

  if (p === "/auth/v1/factors" && m === "POST") {
    const c = readToken(bearer(req));
    if (!c) return json(401, { error_code: "bad_jwt" });
    // Text secret only (Ruby ruling (a) pending): the mock does not return a data: URL QR.
    return json(200, { id: "mock-totp-factor", type: "totp", totp: { secret: "JBSWY3DPEHPK3PXP", uri: "otpauth://totp/NewsPitchDesk:test?secret=JBSWY3DPEHPK3PXP&issuer=NewsPitchDesk" } });
  }
  const fm = /^\/auth\/v1\/factors\/([A-Za-z0-9-]+)\/(challenge|verify)$/.exec(p);
  if (fm && m === "POST") {
    const c = readToken(bearer(req));
    if (!c) return json(401, { error_code: "bad_jwt" });
    if (fm[2] === "challenge") {
      const id = randomUUID();
      s.challenges[id] = { factorId: fm[1], sub: c.sub };
      return json(200, { id, type: "totp", expires_at: Math.floor(Date.now() / 1000) + 300 });
    }
    s.counts.verify++;
    const b = await body(req);
    const ch = s.challenges[b.challenge_id];
    if (!ch || ch.sub !== c.sub || ch.factorId !== fm[1]) return json(422, { error_code: "mfa_challenge_expired", msg: "challenge not found" });
    delete s.challenges[b.challenge_id];
    if (b.code !== MOCK_TOTP_CODE) return json(422, { error_code: "mfa_verification_failed", msg: "Invalid TOTP code entered" });
    const now = Math.floor(Date.now() / 1000);
    const old = Array.isArray(c.amr) ? c.amr.filter((e) => e?.method !== "totp") : [];
    const prevTotp = Array.isArray(c.amr) ? c.amr.find((e) => e?.method === "totp") : null;
    const keepOld = c.aal === "aal2" && !s.totpRefreshesAmr && prevTotp;
    const amr = [keepOld ? prevTotp : { method: "totp", timestamp: now }, ...old];
    return json(200, issueSession(s, { sub: c.sub, sessionId: c.session_id, aal: "aal2", amr, role: appRole(s, c) }));
  }

  if (p === "/auth/v1/logout" && m === "POST") {
    s.counts.logout++;
    const c = readToken(bearer(req));
    if (!c) return json(401, { error_code: "bad_jwt" });
    const scope = url.searchParams.get("scope") ?? "global";
    // global: every session of this user known to the mock, plus the caller's; local: the caller's;
    // others: every other known session. Later sign-ins get new session ids and work again.
    const known = s.sessionsBySub[c.sub] ?? [];
    const ids = scope === "local" ? [c.session_id] : scope === "others" ? known.filter((x) => x !== c.session_id) : [...known, c.session_id];
    s.revokedSessions.push(...ids);
    return new Response(null, { status: 204 });
  }

  if (p === "/auth/v1/signup" && m === "POST") {
    if (s.signupsClosed) return json(422, { code: 422, error_code: "signup_disabled", msg: "Signups not allowed for this instance" });
    // Same answer for a new and an existing address (obfuscated user, no session).
    return json(200, { id: randomUUID(), aud: "authenticated", role: "", email: "", identities: [], confirmation_sent_at: new Date().toISOString() });
  }
  if (p === "/auth/v1/recover" && m === "POST") return json(200, {});
  if (p === "/auth/v1/resend" && m === "POST") return json(200, {});
  const del = /^\/auth\/v1\/factors\/([A-Za-z0-9-]+)$/.exec(p);
  if (del && m === "DELETE") { if (!readToken(bearer(req))) return json(401, { error_code: "bad_jwt" }); return json(200, { id: del[1] }); }

  return null;
}

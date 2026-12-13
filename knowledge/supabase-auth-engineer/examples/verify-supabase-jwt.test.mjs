// node --test knowledge/supabase-auth-engineer/examples/verify-supabase-jwt.test.mjs
// No network: JWKS and PostgREST are a mocked fetch; keys are generated per run; Blobs is an in-memory Map.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign as cryptoSign, createHmac, randomUUID } from "node:crypto";
import {
  createVerifier, authorize, gate, checkFreshAuth, checkSessionLimits, checkRequestOrigin, toAuthFailure, AuthError,
} from "./verify-supabase-jwt.mjs";

const URL_ = "https://abcdefghijklmnopqrst.supabase.co";
const SITE = "https://pitchdesk.example.netlify.app";
const PUB = "sb_publishable_TEST_not_a_secret";
const NOW = Date.parse("2026-12-13T15:00:00Z");
const T = NOW / 1000;
const MIN = 60_000;
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const KID = "key-2026-12";
const JWK = { ...publicKey.export({ format: "jwk" }), kid: KID, alg: "ES256", use: "sig" };
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const RSA_KID = "rsa-key";
const RSA_JWK = { ...rsa.publicKey.export({ format: "jwk" }), kid: RSA_KID, alg: "RS256", use: "sig" };
const SUB = randomUUID();

const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
function es256(payload, header = { alg: "ES256", kid: KID, typ: "JWT" }, key = privateKey) {
  const data = `${b64(header)}.${b64(payload)}`;
  return `${data}.${cryptoSign("sha256", Buffer.from(data), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}
// Signs any raw payload text (to test non-object claims that still carry a valid signature).
function es256Raw(payloadText) {
  const data = `${b64({ alg: "ES256", kid: KID })}.${b64(payloadText)}`;
  return `${data}.${cryptoSign("sha256", Buffer.from(data), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}
const SID = randomUUID();
const claims = (over = {}) => ({
  iss: `${URL_}/auth/v1`, aud: "authenticated", role: "authenticated", sub: SUB, session_id: SID,
  iat: T - 60, exp: T + 600, aal: "aal2", is_anonymous: false,
  amr: [{ method: "totp", timestamp: T - 120 }, { method: "password", timestamp: T - 180 }], ...over,
});

// Mock fetch: serves JWKS and PostgREST /profiles. Records calls.
function mockFetch({ profileRows = [{ role: "super_admin" }], jwks = { keys: [JWK, RSA_JWK] }, jwksStatus = 200, restStatus = 200, throwRest = false } = {}) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, headers: init.headers ?? {} });
    if (url === `${URL_}/auth/v1/.well-known/jwks.json`) return new Response(JSON.stringify(jwks), { status: jwksStatus });
    if (url.startsWith(`${URL_}/rest/v1/profiles?`)) {
      if (throwRest) throw new TypeError("fetch failed");
      return new Response(JSON.stringify(profileRows), { status: restStatus });
    }
    return new Response("not found", { status: 404 });
  };
  fn.calls = calls;
  return fn;
}
// In-memory stand-in for Blobs sessions/<session_id>; records writes.
function memStore(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    m, writes: [],
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async put(k, v) { this.writes.push([k, structuredClone(v)]); m.set(k, structuredClone(v)); },
  };
}
const seen = (over = {}) => ({ [SID]: { sub: SUB, firstSeen: NOW - 60 * MIN, lastSeen: NOW - 5 * MIN, ...over } });
const verifier = (f = mockFetch()) => createVerifier({ supabaseUrl: URL_, publishableKey: PUB, fetchImpl: f, now: () => NOW });
const req = (token, { method = "POST", site = "same-origin", origin = SITE, auth } = {}) => {
  const h = new Headers();
  if (site !== null) h.set("sec-fetch-site", site);
  if (origin !== null) h.set("origin", origin);
  if (auth !== undefined) h.set("authorization", auth); else if (token) h.set("authorization", `Bearer ${token}`);
  return new Request(`${SITE}/api/x`, { method, headers: h });
};
const opts = (over = {}) => ({ allowedOrigin: SITE, nowMs: NOW, sessionStore: memStore(seen()), ...over });
const rejectsWith = (p, reason, status) =>
  assert.rejects(p, (e) => e instanceof AuthError && e.reason === reason && (status === undefined || e.status === status));

// --- token verification ---
test("valid ES256 token verifies and returns claims", async () => {
  const c = await verifier().verifyAccessToken(es256(claims()));
  assert.equal(c.sub, SUB);
});
test("expired token is rejected, with no grace: exp == now fails, exp == now+1 passes", async () => {
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ exp: T - 1 }))), "expired");
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ exp: T }))), "expired");
  assert.equal((await verifier().verifyAccessToken(es256(claims({ exp: T + 1 })))).sub, SUB);
});
test("missing or non-numeric exp is rejected", async () => {
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ exp: undefined }))), "expired");
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ exp: String(T + 600) }))), "expired");
});
test("wrong issuer (other project) is rejected", () =>
  rejectsWith(verifier().verifyAccessToken(es256(claims({ iss: "https://zzzzzzzzzzzzzzzzzzzz.supabase.co/auth/v1" }))), "wrong_iss"));
test("wrong audience (anon) is rejected; array audience containing authenticated is accepted", async () => {
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ aud: "anon" }))), "wrong_aud");
  const c = await verifier().verifyAccessToken(es256(claims({ aud: ["authenticated"] })));
  assert.equal(c.sub, SUB);
});
test("alg none is rejected (empty or fake signature)", async () => {
  await rejectsWith(verifier().verifyAccessToken(`${b64({ alg: "none", kid: KID })}.${b64(claims())}.`), "alg_not_allowed");
  await rejectsWith(verifier().verifyAccessToken(`${b64({ alg: "none", kid: KID })}.${b64(claims())}.AAAA`), "alg_not_allowed");
});
test("HS256 key-confusion (HMAC with the public JWK as secret) is rejected", () => {
  const data = `${b64({ alg: "HS256", kid: KID })}.${b64(claims())}`;
  const sig = createHmac("sha256", JSON.stringify(JWK)).update(data).digest("base64url");
  return rejectsWith(verifier().verifyAccessToken(`${data}.${sig}`), "alg_not_allowed");
});
test("RS256 is refused even when properly signed by an RSA key that is in the JWKS (ES256 only)", () => {
  const data = `${b64({ alg: "RS256", kid: RSA_KID })}.${b64(claims())}`;
  const sig = cryptoSign("sha256", Buffer.from(data), rsa.privateKey).toString("base64url");
  return rejectsWith(verifier().verifyAccessToken(`${data}.${sig}`), "alg_not_allowed");
});
test("ES256 header pointing at the RSA key is refused (alg/key mismatch)", () =>
  rejectsWith(verifier().verifyAccessToken(es256(claims(), { alg: "ES256", kid: RSA_KID })), "alg_key_mismatch"));
test("unknown kid is rejected after one JWKS refetch", async () => {
  const f = mockFetch();
  await rejectsWith(verifier(f).verifyAccessToken(es256(claims(), { alg: "ES256", kid: "other" })), "unknown_kid");
  assert.equal(f.calls.filter((c) => c.url.endsWith("jwks.json")).length, 1); // refetch throttled within 30 s
});
test("token signed by a different key with the right kid is rejected", () => {
  const other = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
  return rejectsWith(verifier().verifyAccessToken(es256(claims(), undefined, other)), "bad_signature");
});
test("tampered payload (sub swapped, signature kept) is rejected", () => {
  const [h, , s] = es256(claims()).split(".");
  return rejectsWith(verifier().verifyAccessToken(`${h}.${b64(claims({ sub: randomUUID() }))}.${s}`), "bad_signature");
});
test("JWKS endpoint down or garbage → fail closed (503)", async () => {
  await rejectsWith(verifier(mockFetch({ jwksStatus: 500 })).verifyAccessToken(es256(claims())), "jwks_unavailable", 503);
  await rejectsWith(verifier(mockFetch({ jwks: null })).verifyAccessToken(es256(claims())), "jwks_unavailable", 503);
  await rejectsWith(verifier(mockFetch({ jwks: [JWK] })).verifyAccessToken(es256(claims())), "jwks_unavailable", 503);
});
test("empty JWKS (project still on HS256 legacy secret) → reject", () =>
  rejectsWith(verifier(mockFetch({ jwks: { keys: [] } })).verifyAccessToken(es256(claims())), "unknown_kid"));
test("claims: role must be authenticated; sub and session_id must be UUIDs", async () => {
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ role: "service_role" }))), "wrong_role_claim");
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ role: undefined }))), "wrong_role_claim");
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ sub: "not-a-uuid" }))), "bad_sub");
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ sub: 42 }))), "bad_sub");
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ session_id: undefined }))), "bad_session_id");
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ session_id: "abc" }))), "bad_session_id");
});
test("anonymous users are rejected (is_anonymous true/non-false, or an anonymous amr entry)", async () => {
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ is_anonymous: true }))), "anonymous");
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ is_anonymous: "true" }))), "anonymous");
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ amr: [{ method: "anonymous", timestamp: T - 10 }] }))), "anonymous");
});
test("non-object header or claims → AuthError 'malformed', never a TypeError", async () => {
  for (const bad of ["null", "42", '"x"', "[]", "true"]) {
    await rejectsWith(verifier().verifyAccessToken(`${b64(bad)}.${b64(claims())}.AAAA`), "malformed");
    await rejectsWith(verifier().verifyAccessToken(es256Raw(bad)), "malformed"); // validly signed, payload not an object
  }
});
test("garbage tokens are rejected with AuthError", async () => {
  for (const t of [undefined, null, 7, {}, "", "a.b", "a.b.c.d", "x".repeat(9000), "!!.!!.!!", "e30.e30.e30"]) {
    await assert.rejects(verifier().verifyAccessToken(t), AuthError);
  }
});
test("refuses to be configured with a secret key", () => {
  assert.throws(() => createVerifier({ supabaseUrl: URL_, publishableKey: "sb_secret_xxx" }), /publishable/);
  assert.throws(() => createVerifier({ supabaseUrl: URL_, publishableKey: undefined }), /publishable/);
});

// --- request origin (step 1) ---
test("Fetch-Metadata / Origin: same-origin passes; cross-site, wrong origin, or neither header on POST → 403", () => {
  assert.equal(checkRequestOrigin(req("x"), SITE), true);
  assert.equal(checkRequestOrigin(req("x", { site: null }), SITE), true); // older browser: Origin matches
  assert.throws(() => checkRequestOrigin(req("x", { site: "cross-site" }), SITE), (e) => e.reason === "bad_origin" && e.status === 403);
  assert.throws(() => checkRequestOrigin(req("x", { site: "same-site" }), SITE), (e) => e.reason === "bad_origin");
  assert.throws(() => checkRequestOrigin(req("x", { origin: "https://evil.example" }), SITE), (e) => e.reason === "bad_origin");
  assert.throws(() => checkRequestOrigin(req("x", { site: null, origin: null }), SITE), (e) => e.reason === "bad_origin");
  assert.equal(checkRequestOrigin(req("x", { method: "GET", site: null, origin: null }), SITE), true);
  assert.throws(() => checkRequestOrigin(req("x"), undefined), (e) => e.reason === "misconfigured" && e.status === 503);
});
test("authorize: bad origin is refused before any fetch", async () => {
  const f = mockFetch();
  await rejectsWith(authorize(verifier(f), req(es256(claims()), { site: "cross-site" }), opts()), "bad_origin", 403);
  assert.equal(f.calls.length, 0);
});

// --- role lookup through PostgREST ---
test("role lookup sends publishable key as apikey and the user's token as bearer", async () => {
  const f = mockFetch();
  const tok = es256(claims());
  const out = await authorize(verifier(f), req(tok), opts());
  assert.equal(out.role, "super_admin");
  const rest = f.calls.find((c) => c.url.includes("/rest/v1/profiles"));
  assert.equal(rest.url, `${URL_}/rest/v1/profiles?select=role&id=eq.${SUB}`);
  assert.equal(rest.headers.apikey, PUB);
  assert.equal(rest.headers.Authorization, `Bearer ${tok}`);
});
test("missing profile row → 403", () =>
  rejectsWith(authorize(verifier(mockFetch({ profileRows: [] })), req(es256(claims())), opts()), "no_profile", 403));
test("role 'user' → 403 for super_admin endpoints, allowed where requireRole is 'user'", async () => {
  const v = () => verifier(mockFetch({ profileRows: [{ role: "user" }] }));
  const aal1 = es256(claims({ aal: "aal1", amr: [{ method: "password", timestamp: T - 60 }] }));
  await rejectsWith(authorize(v(), req(aal1), opts()), "forbidden", 403);
  assert.equal((await authorize(v(), req(aal1), opts({ requireRole: "user" }))).role, "user");
  // requireRole cannot be switched off: null, "" or an unknown value refuses everyone
  for (const r of [null, "", "admin"]) await rejectsWith(authorize(verifier(), req(es256(claims())), opts({ requireRole: r })), "forbidden", 403);
});
test("unknown role value, non-object row, or PostgREST error/outage → deny", async () => {
  const tok = es256(claims());
  await rejectsWith(authorize(verifier(mockFetch({ profileRows: [{ role: "admin" }] })), req(tok), opts()), "no_profile");
  await rejectsWith(authorize(verifier(mockFetch({ profileRows: [null] })), req(tok), opts()), "no_profile");
  await rejectsWith(authorize(verifier(mockFetch({ restStatus: 401 })), req(tok), opts()), "profile_unavailable", 503);
  await rejectsWith(authorize(verifier(mockFetch({ throwRest: true })), req(tok), opts()), "profile_unavailable", 503);
});
test("no or malformed Authorization header → 401 before any fetch", async () => {
  const f = mockFetch();
  for (const a of ["", "Basic abc", "Bearer", `bearer ${es256(claims())}`, `Bearer ${es256(claims())} extra`]) {
    await rejectsWith(authorize(verifier(f), req(null, { auth: a }), opts()), "missing_token");
  }
  await rejectsWith(authorize(verifier(f), req(null), opts()), "missing_token");
  assert.equal(f.calls.length, 0);
});

// --- aal2 for super_admin (R1) ---
test("super_admin at aal1 is refused on every endpoint, even requireRole 'user'", async () => {
  const aal1 = es256(claims({ aal: "aal1", amr: [{ method: "password", timestamp: T - 60 }] }));
  await rejectsWith(authorize(verifier(), req(aal1), opts()), "need_aal2", 403);
  await rejectsWith(authorize(verifier(), req(aal1), opts({ requireRole: "user" })), "need_aal2", 403);
  await rejectsWith(authorize(verifier(), req(es256(claims({ aal: undefined }))), opts()), "need_aal2", 403);
});

// --- step-up freshness: totp only (R1) ---
test("step-up: aal2 + totp within 5 min passes; 301 s old, future, or aal1 fails", () => {
  assert.equal(checkFreshAuth(claims({ amr: [{ method: "totp", timestamp: T - 300 }, { method: "password", timestamp: T - 3600 }] }), { nowMs: NOW }), true);
  assert.throws(() => checkFreshAuth(claims({ amr: [{ method: "totp", timestamp: T - 301 }] }), { nowMs: NOW }), (e) => e.reason === "stale_auth");
  assert.throws(() => checkFreshAuth(claims({ amr: [{ method: "totp", timestamp: T + 600 }] }), { nowMs: NOW }), (e) => e.reason === "stale_auth");
  assert.throws(() => checkFreshAuth(claims({ aal: "aal1", amr: [{ method: "totp", timestamp: T - 10 }] }), { nowMs: NOW }), (e) => e.reason === "need_aal2");
});
test("step-up: a fresh recovery, magiclink, otp, password or oauth entry never counts (no sign-in fallback)", () => {
  for (const method of ["recovery", "magiclink", "otp", "password", "oauth", "token_refresh", "TOTP", "totp "]) {
    assert.throws(
      () => checkFreshAuth(claims({ amr: [{ method, timestamp: T - 5 }, { method: "totp", timestamp: T - 900 }] }), { nowMs: NOW }),
      (e) => e.reason === "stale_auth", method);
  }
  assert.throws(() => checkFreshAuth(claims({ amr: undefined }), { nowMs: NOW }), (e) => e.reason === "stale_auth");
  assert.throws(() => checkFreshAuth(claims({ amr: [null, 5, "totp"] }), { nowMs: NOW }), (e) => e.reason === "stale_auth");
});
test("step-up via authorize: 5 refused step-ups end the session", async () => {
  const store = memStore(seen());
  const stale = es256(claims({ amr: [{ method: "totp", timestamp: T - 900 }, { method: "password", timestamp: T - 1000 }] }));
  for (let i = 1; i <= 5; i++) await rejectsWith(authorize(verifier(), req(stale), opts({ sessionStore: store, stepUp: true })), "stale_auth", 403);
  assert.equal(store.m.get(SID).stepUpFailures, 5);
  assert.equal(store.m.get(SID).ended, true);
  // Even a fresh TOTP now is refused: ended is never revived.
  await rejectsWith(authorize(verifier(), req(es256(claims())), opts({ sessionStore: store, stepUp: true })), "session_ended", 401);
});

// --- session record: ended, not-before, absolute, idle (R5) ---
test("idle: 29 min since lastSeen passes, 31 min fails and marks the session ended", async () => {
  const c = claims({ amr: [{ method: "totp", timestamp: T - 3 * 3600 }, { method: "password", timestamp: T - 3 * 3600 }] });
  assert.equal(checkSessionLimits(c, { nowMs: NOW, record: { sub: SUB, firstSeen: NOW - 3 * 3600_000, lastSeen: NOW - 29 * MIN } }), true);
  const store = memStore(seen({ lastSeen: NOW - 31 * MIN }));
  await rejectsWith(authorize(verifier(), req(es256(c)), opts({ sessionStore: store })), "session_idle");
  assert.equal(store.m.get(SID).ended, true);
});
test("idle with no record falls back to sign-in time", () => {
  const c = claims({ amr: [{ method: "password", timestamp: T - 40 * 60 }] });
  assert.throws(() => checkSessionLimits(c, { nowMs: NOW, record: null }), (e) => e.reason === "session_idle");
});
test("absolute: earlier of oldest primary amr and firstSeen + 12 h", () => {
  const fresh = claims({ amr: [{ method: "totp", timestamp: T - 60 }, { method: "password", timestamp: T - 3600 }] });
  const rec = (firstSeen) => ({ sub: SUB, firstSeen, lastSeen: NOW - MIN });
  assert.equal(checkSessionLimits(fresh, { nowMs: NOW, record: rec(NOW - 11 * 3600_000) }), true);
  // amr looks fresh (e.g. refreshed), but firstSeen is 12 h 1 min ago → refused
  assert.throws(() => checkSessionLimits(fresh, { nowMs: NOW, record: rec(NOW - (12 * 3600_000 + MIN)) }), (e) => e.reason === "session_too_old");
  // firstSeen is recent, but the oldest primary amr entry is 12 h 1 min ago → refused
  const old = claims({ amr: [{ method: "token_refresh", timestamp: T - 60 }, { method: "oauth", timestamp: T - (12 * 3600 + 60) }] });
  assert.throws(() => checkSessionLimits(old, { nowMs: NOW, record: rec(NOW - MIN) }), (e) => e.reason === "session_too_old");
});
test("no primary sign-in entry in amr → fail closed", () => {
  assert.throws(() => checkSessionLimits(claims({ amr: [{ method: "token_refresh", timestamp: T }] }), { nowMs: NOW }), (e) => e.reason === "no_sign_in_time");
  assert.throws(() => checkSessionLimits(claims({ amr: "password" }), { nowMs: NOW }), (e) => e.reason === "no_sign_in_time");
});
test("ended session is never revived; record for another user is refused", async () => {
  await rejectsWith(authorize(verifier(), req(es256(claims())), opts({ sessionStore: memStore(seen({ ended: true })) })), "session_ended", 401);
  await rejectsWith(authorize(verifier(), req(es256(claims())), opts({ sessionStore: memStore(seen({ sub: randomUUID() })) })), "session_mismatch", 401);
});
test("not-before: refused if firstSeen OR amr sign-in time is earlier; passes if both are later", async () => {
  const nb = NOW - 10 * MIN;
  const c = (signInAgoSec) => claims({ amr: [{ method: "totp", timestamp: T - 30 }, { method: "password", timestamp: T - signInAgoSec }] });
  const rec = (firstSeen) => ({ sub: SUB, firstSeen, lastSeen: NOW - MIN });
  // firstSeen before not-before, sign-in after → refused
  assert.throws(() => checkSessionLimits(c(5 * 60), { nowMs: NOW, record: rec(NOW - 20 * MIN), notBeforeMs: nb }), (e) => e.reason === "not_before");
  // firstSeen after not-before (new record), sign-in before → refused
  assert.throws(() => checkSessionLimits(c(20 * 60), { nowMs: NOW, record: rec(NOW - 5 * MIN), notBeforeMs: nb }), (e) => e.reason === "not_before");
  // no record yet, sign-in before → refused
  assert.throws(() => checkSessionLimits(c(20 * 60), { nowMs: NOW, record: null, notBeforeMs: nb }), (e) => e.reason === "not_before");
  // both after → ok
  assert.equal(checkSessionLimits(c(5 * 60), { nowMs: NOW, record: rec(NOW - 5 * MIN), notBeforeMs: nb }), true);
  // via authorize: refused and marked ended
  const store = memStore(seen({ firstSeen: NOW - 20 * MIN }));
  await rejectsWith(authorize(verifier(), req(es256(c(5 * 60))), opts({ sessionStore: store, notBeforeMs: nb })), "not_before", 401);
  assert.equal(store.m.get(SID).ended, true);
});
test("session limits are checked before the role lookup", async () => {
  const f = mockFetch();
  const tok = es256(claims({ amr: [{ method: "password", timestamp: T - 13 * 3600 }] }));
  await rejectsWith(authorize(verifier(f), req(tok), opts()), "session_too_old");
  assert.equal(f.calls.some((c) => c.url.includes("/rest/v1/")), false);
});
test("session store outage or missing store → 503, fail closed", async () => {
  const broken = { async get() { throw new Error("blobs down"); }, async put() {} };
  await rejectsWith(authorize(verifier(), req(es256(claims())), opts({ sessionStore: broken })), "session_store_unavailable", 503);
  await rejectsWith(authorize(verifier(), req(es256(claims())), opts({ sessionStore: undefined })), "misconfigured", 503);
});

// --- getUser() and lastSeen ordering (R3) ---
test("confirmUser (getUser) runs after the role check; revoked → 401, outage → 503", async () => {
  const order = [];
  const f = mockFetch();
  const wrapped = async (u, i) => { order.push(u.includes("/rest/") ? "role" : "jwks"); return f(u, i); };
  await authorize(verifier(wrapped), req(es256(claims())), opts({ confirmUser: async () => { order.push("getUser"); } }));
  assert.deepEqual(order, ["jwks", "role", "getUser"]);
  await rejectsWith(authorize(verifier(), req(es256(claims())), opts({ confirmUser: async () => { throw new AuthError("session_revoked", 401); } })), "session_revoked", 401);
  await rejectsWith(authorize(verifier(), req(es256(claims())), opts({ confirmUser: async () => { throw new TypeError("fetch failed"); } })), "user_check_unavailable", 503);
});
test("lastSeen is written only after every check passes", async () => {
  const cases = [
    ["role user on super_admin endpoint", verifier(mockFetch({ profileRows: [{ role: "user" }] })), {}],
    ["profile outage", verifier(mockFetch({ restStatus: 500 })), {}],
    ["getUser revoked", verifier(), { confirmUser: async () => { throw new AuthError("session_revoked"); } }],
    ["stale step-up", verifier(), { stepUp: true }],
  ];
  const stale = es256(claims({ amr: [{ method: "totp", timestamp: T - 900 }, { method: "password", timestamp: T - 1000 }] }));
  for (const [name, v, extra] of cases) {
    const store = memStore(seen({ lastSeen: NOW - 10 * MIN }));
    await assert.rejects(authorize(v, req(name === "stale step-up" ? stale : es256(claims())), opts({ sessionStore: store, ...extra })), AuthError, name);
    assert.equal(store.m.get(SID).lastSeen, NOW - 10 * MIN, name);
  }
  const store = memStore(seen({ lastSeen: NOW - 10 * MIN }));
  await authorize(verifier(), req(es256(claims())), opts({ sessionStore: store }));
  assert.equal(store.m.get(SID).lastSeen, NOW);
});
test("first request creates the record (firstSeen = lastSeen = now); writes throttled to once per minute", async () => {
  const store = memStore();
  await authorize(verifier(), req(es256(claims())), opts({ sessionStore: store }));
  assert.deepEqual(store.m.get(SID), { sub: SUB, firstSeen: NOW, lastSeen: NOW });
  const s2 = memStore(seen({ lastSeen: NOW - 30_000 }));
  await authorize(verifier(), req(es256(claims())), opts({ sessionStore: s2 }));
  assert.equal(s2.writes.length, 0);
});

// --- wrapper: every error becomes a fail-closed response ---
test("toAuthFailure: AuthError keeps 401/403/503; any other error (TypeError, odd status) → 401", () => {
  assert.deepEqual(toAuthFailure(new AuthError("forbidden", 403)), { status: 403, reason: "forbidden" });
  assert.deepEqual(toAuthFailure(new AuthError("jwks_unavailable", 503)), { status: 503, reason: "jwks_unavailable" });
  assert.deepEqual(toAuthFailure(new TypeError("x is null")), { status: 401, reason: "internal_error" });
  assert.deepEqual(toAuthFailure(new AuthError("weird", 500)), { status: 401, reason: "internal_error" });
  assert.deepEqual(toAuthFailure("thrown string"), { status: 401, reason: "internal_error" });
});
test("gate(): a verifier that throws a TypeError yields a generic 401 response, no reason leaked", async () => {
  const boom = { verifyAccessToken: async () => { throw new TypeError("Cannot read properties of null"); }, lookupRole: async () => "super_admin" };
  const out = await gate(boom, req(es256(claims())), opts());
  assert.equal(out.ok, false);
  assert.equal(out.response.status, 401);
  assert.equal(out.response.headers.get("cache-control"), "no-store");
  const body = await out.response.text();
  assert.doesNotMatch(body, /Cannot read|TypeError|internal_error/);
  const ok = await gate(verifier(), req(es256(claims())), opts());
  assert.equal(ok.ok, true);
  assert.equal(ok.auth.role, "super_admin");
  const down = await gate(verifier(mockFetch({ jwksStatus: 502 })), req(es256(claims())), opts());
  assert.equal(down.response.status, 503);
});

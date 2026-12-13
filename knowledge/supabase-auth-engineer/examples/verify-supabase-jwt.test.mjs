// node --test knowledge/supabase-auth-engineer/examples/verify-supabase-jwt.test.mjs
// No network: JWKS and PostgREST are a mocked fetch; keys are generated per run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign as cryptoSign, createHmac, randomUUID } from "node:crypto";
import { createVerifier, authorize, checkFreshAuth, checkSessionLimits, AuthError } from "./verify-supabase-jwt.mjs";

const URL_ = "https://abcdefghijklmnopqrst.supabase.co";
const PUB = "sb_publishable_TEST_not_a_secret";
const NOW = Date.parse("2026-12-13T15:00:00Z");
const T = NOW / 1000;
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const KID = "key-2026-12";
const JWK = { ...publicKey.export({ format: "jwk" }), kid: KID, alg: "ES256", use: "sig" };
const SUB = randomUUID();

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function es256(payload, header = { alg: "ES256", kid: KID, typ: "JWT" }, key = privateKey) {
  const data = `${b64(header)}.${b64(payload)}`;
  return `${data}.${cryptoSign("sha256", Buffer.from(data), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}
const claims = (over = {}) => ({
  iss: `${URL_}/auth/v1`, aud: "authenticated", role: "authenticated", sub: SUB, session_id: randomUUID(),
  iat: T - 60, exp: T + 600, aal: "aal1", is_anonymous: false,
  amr: [{ method: "password", timestamp: T - 120 }], ...over,
});

// Mock fetch: serves JWKS and PostgREST /profiles. Records calls.
function mockFetch({ profileRows = [{ role: "super_admin" }], jwks = { keys: [JWK] }, jwksStatus = 200, restStatus = 200, throwRest = false } = {}) {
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
const verifier = (f = mockFetch()) => createVerifier({ supabaseUrl: URL_, publishableKey: PUB, fetchImpl: f, now: () => NOW });
const rejectsWith = (p, reason) => assert.rejects(p, (e) => e instanceof AuthError && e.reason === reason);

// --- token verification ---
test("valid ES256 token verifies and returns claims", async () => {
  const c = await verifier().verifyAccessToken(es256(claims()));
  assert.equal(c.sub, SUB);
});
test("expired token is rejected", () => rejectsWith(verifier().verifyAccessToken(es256(claims({ exp: T - 1 }))), "expired"));
test("missing exp is rejected", () => rejectsWith(verifier().verifyAccessToken(es256(claims({ exp: undefined }))), "expired"));
test("wrong issuer (other project) is rejected", () =>
  rejectsWith(verifier().verifyAccessToken(es256(claims({ iss: "https://zzzzzzzzzzzzzzzzzzzz.supabase.co/auth/v1" }))), "wrong_iss"));
test("wrong audience (anon) is rejected; array audience containing authenticated is accepted", async () => {
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ aud: "anon" }))), "wrong_aud");
  const c = await verifier().verifyAccessToken(es256(claims({ aud: ["authenticated"] })));
  assert.equal(c.sub, SUB);
});
test("alg none is rejected", () => {
  const tok = `${b64({ alg: "none", kid: KID })}.${b64(claims())}.`;
  return rejectsWith(verifier().verifyAccessToken(tok), "alg_not_allowed");
});
test("alg none with a fake signature segment is rejected by the alg allow-list", () => {
  const tok = `${b64({ alg: "none", kid: KID })}.${b64(claims())}.AAAA`;
  return rejectsWith(verifier().verifyAccessToken(tok), "alg_not_allowed");
});
test("HS256 key-confusion (HMAC with the public JWK as secret) is rejected", () => {
  const data = `${b64({ alg: "HS256", kid: KID })}.${b64(claims())}`;
  const sig = createHmac("sha256", JSON.stringify(JWK)).update(data).digest("base64url");
  return rejectsWith(verifier().verifyAccessToken(`${data}.${sig}`), "alg_not_allowed");
});
test("RS256 header against an EC key is rejected (alg not allowed)", () =>
  rejectsWith(verifier().verifyAccessToken(es256(claims(), { alg: "RS256", kid: KID })), "alg_not_allowed"));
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
test("JWKS endpoint down → fail closed (503)", async () => {
  await assert.rejects(verifier(mockFetch({ jwksStatus: 500 })).verifyAccessToken(es256(claims())), (e) => e.reason === "jwks_unavailable" && e.status === 503);
});
test("empty JWKS (project still on HS256 legacy secret) → reject", () =>
  rejectsWith(verifier(mockFetch({ jwks: { keys: [] } })).verifyAccessToken(es256(claims())), "unknown_kid"));
test("anonymous-user token and service_role-style claims are rejected", async () => {
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ is_anonymous: true }))), "anonymous");
  await rejectsWith(verifier().verifyAccessToken(es256(claims({ role: "service_role" }))), "wrong_role_claim");
});
test("garbage tokens are rejected", async () => {
  for (const t of [undefined, "", "a.b", "a.b.c.d", "x".repeat(9000), "!!.!!.!!"]) {
    await assert.rejects(verifier().verifyAccessToken(t), AuthError);
  }
});
test("refuses to be configured with a secret key", () => {
  assert.throws(() => createVerifier({ supabaseUrl: URL_, publishableKey: "sb_secret_xxx" }), /publishable/);
});

// --- role lookup through PostgREST ---
test("role lookup sends publishable key as apikey and the user's token as bearer", async () => {
  const f = mockFetch();
  const tok = es256(claims());
  const out = await authorize(verifier(f), `Bearer ${tok}`, { nowMs: NOW });
  assert.equal(out.role, "super_admin");
  const rest = f.calls.find((c) => c.url.includes("/rest/v1/profiles"));
  assert.equal(rest.url, `${URL_}/rest/v1/profiles?select=role&id=eq.${SUB}`);
  assert.equal(rest.headers.apikey, PUB);
  assert.equal(rest.headers.Authorization, `Bearer ${tok}`);
});
test("missing profile row → 403", () =>
  assert.rejects(authorize(verifier(mockFetch({ profileRows: [] })), `Bearer ${es256(claims())}`, { nowMs: NOW }), (e) => e.reason === "no_profile" && e.status === 403));
test("role 'user' → 403 for super_admin endpoints, allowed where requireRole is 'user'", async () => {
  const v = () => verifier(mockFetch({ profileRows: [{ role: "user" }] }));
  await assert.rejects(authorize(v(), `Bearer ${es256(claims())}`, { nowMs: NOW }), (e) => e.reason === "forbidden" && e.status === 403);
  assert.equal((await authorize(v(), `Bearer ${es256(claims())}`, { nowMs: NOW, requireRole: "user" })).role, "user");
});
test("unknown role value or PostgREST error/outage → deny", async () => {
  await rejectsWith(authorize(verifier(mockFetch({ profileRows: [{ role: "admin" }] })), `Bearer ${es256(claims())}`, { nowMs: NOW }), "no_profile");
  await rejectsWith(authorize(verifier(mockFetch({ restStatus: 401 })), `Bearer ${es256(claims())}`, { nowMs: NOW }), "profile_unavailable");
  await rejectsWith(authorize(verifier(mockFetch({ throwRest: true })), `Bearer ${es256(claims())}`, { nowMs: NOW }), "profile_unavailable");
});
test("no or malformed Authorization header → 401 before any fetch", async () => {
  const f = mockFetch();
  for (const h of [undefined, "", "Basic abc", "Bearer", `bearer ${es256(claims())}`]) await rejectsWith(authorize(verifier(f), h, { nowMs: NOW }), "missing_token");
  assert.equal(f.calls.length, 0);
});

// --- fresh auth (step-up) ---
test("step-up TOTP: aal2 + totp within 5 min passes; older or aal1 fails", () => {
  const ok = claims({ aal: "aal2", amr: [{ method: "totp", timestamp: T - 200 }, { method: "password", timestamp: T - 3600 }] });
  assert.equal(checkFreshAuth(ok, { nowMs: NOW, mode: "totp" }), true);
  assert.throws(() => checkFreshAuth(claims({ aal: "aal2", amr: [{ method: "totp", timestamp: T - 301 }] }), { nowMs: NOW }), (e) => e.reason === "stale_auth");
  assert.throws(() => checkFreshAuth(claims({ aal: "aal1", amr: [{ method: "totp", timestamp: T - 10 }] }), { nowMs: NOW }), (e) => e.reason === "need_aal2");
  assert.throws(() => checkFreshAuth(claims({ aal: "aal2", amr: [{ method: "totp", timestamp: T + 600 }] }), { nowMs: NOW }), (e) => e.reason === "stale_auth");
});
test("step-up fallback: fresh password/oauth sign-in within 5 min; token_refresh does not count", () => {
  assert.equal(checkFreshAuth(claims({ amr: [{ method: "oauth", timestamp: T - 100 }] }), { nowMs: NOW, mode: "signin" }), true);
  assert.throws(() => checkFreshAuth(claims({ amr: [{ method: "token_refresh", timestamp: T - 5 }, { method: "password", timestamp: T - 900 }] }), { nowMs: NOW, mode: "signin" }), (e) => e.reason === "stale_auth");
  assert.throws(() => checkFreshAuth(claims({ amr: undefined }), { nowMs: NOW, mode: "signin" }), (e) => e.reason === "stale_auth");
});

// --- idle and absolute limits ---
test("idle: 29 min since last seen passes, 31 min fails", () => {
  const c = claims({ amr: [{ method: "password", timestamp: T - 3 * 3600 }] });
  assert.equal(checkSessionLimits(c, { nowMs: NOW, lastSeenMs: NOW - 29 * 60_000 }), true);
  assert.throws(() => checkSessionLimits(c, { nowMs: NOW, lastSeenMs: NOW - 31 * 60_000 }), (e) => e.reason === "session_idle");
  assert.throws(() => checkSessionLimits(c, { nowMs: NOW }), (e) => e.reason === "session_idle"); // no lastSeen: falls back to sign-in time
});
test("absolute: 11h59 passes, 12h01 fails even if active; oldest primary amr entry counts", () => {
  const ok = claims({ amr: [{ method: "totp", timestamp: T - 60 }, { method: "password", timestamp: T - (12 * 3600 - 60) }] });
  assert.equal(checkSessionLimits(ok, { nowMs: NOW, lastSeenMs: NOW - 60_000 }), true);
  const old = claims({ amr: [{ method: "token_refresh", timestamp: T - 60 }, { method: "oauth", timestamp: T - (12 * 3600 + 60) }] });
  assert.throws(() => checkSessionLimits(old, { nowMs: NOW, lastSeenMs: NOW - 60_000 }), (e) => e.reason === "session_too_old");
});
test("no primary sign-in entry in amr → fail closed", () => {
  assert.throws(() => checkSessionLimits(claims({ amr: [{ method: "token_refresh", timestamp: T }] }), { nowMs: NOW, lastSeenMs: NOW }), (e) => e.reason === "no_sign_in_time");
  assert.throws(() => checkSessionLimits(claims({ amr: "password" }), { nowMs: NOW, lastSeenMs: NOW }), (e) => e.reason === "no_sign_in_time");
});
test("authorize() applies session limits and step-up before the role lookup", async () => {
  const f = mockFetch();
  const tok = es256(claims({ amr: [{ method: "password", timestamp: T - 13 * 3600 }] }));
  await rejectsWith(authorize(verifier(f), `Bearer ${tok}`, { nowMs: NOW, lastSeenMs: NOW }), "session_too_old");
  assert.equal(f.calls.some((c) => c.url.includes("/rest/v1/")), false);
  const tok2 = es256(claims());
  await rejectsWith(authorize(verifier(f), `Bearer ${tok2}`, { nowMs: NOW, lastSeenMs: NOW, stepUp: { mode: "totp" } }), "need_aal2");
});

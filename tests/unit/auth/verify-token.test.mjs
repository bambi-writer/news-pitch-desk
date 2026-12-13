// Test plan docs/test-plans/supabase-auth.md §2 (TOK-1..16): local ES256-only verifier, node:crypto, no grace.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createHmac, sign as cryptoSign } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { createVerifier, requireAuth, authFailureResponse, LIMITS, assertPublishableKey } from "../../../netlify/functions/_lib/supabase-auth.mts";
import { signJwt, publicJwk, TEST_KID, MOCK_SUPABASE_URL, jwks } from "../../mocks/supabase.mjs";
import { setup, request, refused, ADMIN } from "./helpers.mjs";

const b64u = (x) => Buffer.from(typeof x === "string" ? x : JSON.stringify(x)).toString("base64url");
function base(clock, extra = {}) {
  return { iss: `${MOCK_SUPABASE_URL}/auth/v1`, aud: "authenticated", role: "authenticated", sub: ADMIN,
    session_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", iat: clock.sec, exp: clock.sec + 600, aal: "aal2",
    amr: [{ method: "password", timestamp: clock.sec }], is_anonymous: false, ...extra };
}
const HDR = { alg: "ES256", typ: "JWT", kid: TEST_KID };
const reason = async (v, tok) => (await refused(() => v.verifyAccessToken(tok))).reason;

test("TOK-1 valid token accepted; claims returned", async () => {
  const { deps, clock } = setup();
  const c = await createVerifier(deps).verifyAccessToken(signJwt(HDR, base(clock)));
  assert.equal(c.sub, ADMIN); assert.equal(c.aal, "aal2"); assert.equal(c.session_id, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
});

test("TOK-2 no exp leeway: past and equal refused, future accepted", async () => {
  const { deps, clock } = setup();
  const v = createVerifier(deps);
  assert.equal(await reason(v, signJwt(HDR, base(clock, { exp: clock.sec - 1 }))), "expired");
  assert.equal(await reason(v, signJwt(HDR, base(clock, { exp: clock.sec }))), "expired");
  assert.equal(await reason(v, signJwt(HDR, base(clock, { exp: clock.sec - 2 }))), "expired");
  await v.verifyAccessToken(signJwt(HDR, base(clock, { exp: clock.sec + 1 })));
  const src = await readFile(new URL("../../../netlify/functions/_lib/supabase-auth.mts", import.meta.url), "utf8");
  assert.ok(!/(leeway|clockSkew|clock_skew|grace)\s*[:=]/i.test(src), "no leeway / skew constant in the verifier");
});

test("TOK-3 nbf in the future, missing exp, missing sub → refused", async () => {
  const { deps, clock } = setup();
  const v = createVerifier(deps);
  assert.equal(await reason(v, signJwt(HDR, base(clock, { nbf: clock.sec + 60 }))), "not_yet_valid");
  const noExp = base(clock); delete noExp.exp;
  assert.equal(await reason(v, signJwt(HDR, noExp)), "expired");
  const noSub = base(clock); delete noSub.sub;
  assert.equal(await reason(v, signJwt(HDR, noSub)), "bad_sub");
  assert.equal(await reason(v, signJwt(HDR, base(clock, { iat: clock.sec + 60 }))), "issued_in_future");
});

test("TOK-4 wrong iss variants refused", async () => {
  const { deps, clock } = setup();
  const v = createVerifier(deps);
  for (const iss of ["https://otherref00000000000.supabase.co/auth/v1", `${MOCK_SUPABASE_URL}/auth/v1/`, MOCK_SUPABASE_URL.replace("https:", "http:") + "/auth/v1", "https://evil.example/auth/v1", MOCK_SUPABASE_URL, undefined]) {
    assert.equal(await reason(v, signJwt(HDR, base(clock, { iss }))), "wrong_iss", String(iss));
  }
});

test("TOK-5 aud must be exactly the string 'authenticated' (arrays refused)", async () => {
  const { deps, clock } = setup();
  const v = createVerifier(deps);
  for (const aud of ["anon", "service_role", undefined, ["authenticated", "other"], ["authenticated"], ""]) {
    assert.equal(await reason(v, signJwt(HDR, base(clock, { aud }))), "wrong_aud", JSON.stringify(aud));
  }
});

test("TOK-6 ES256 only: every other alg refused; an RS256 key in the JWKS is ignored", async () => {
  const { deps, clock } = setup();
  const v = createVerifier(deps);
  for (const alg of ["none", "NONE", "HS256", "HS384", "RS256", "ES384", "ES256K", "es256", undefined, 256, null]) {
    assert.equal(await reason(v, signJwt({ ...HDR, alg }, base(clock))), "alg_not_allowed", String(alg));
  }
  // A valid RS256 token whose RSA key IS published in the JWKS.
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const rsaJwk = { ...rsa.publicKey.export({ format: "jwk" }), kid: "rsa-1", alg: "RS256", use: "sig" };
  const s2 = setup({ override: (p) => p.endsWith("jwks.json") ? Response.json({ keys: [publicJwk, rsaJwk] }) : null });
  const h = b64u({ alg: "RS256", kid: "rsa-1" }), p = b64u(base(s2.clock));
  const sig = cryptoSign("sha256", Buffer.from(`${h}.${p}`), rsa.privateKey).toString("base64url");
  assert.equal(await reason(createVerifier(s2.deps), `${h}.${p}.${sig}`), "alg_not_allowed");
  // Same RSA kid but header lies "ES256": key filtered out of the JWKS → unknown kid.
  const h2 = b64u({ alg: "ES256", kid: "rsa-1" });
  assert.equal(await reason(createVerifier(s2.deps), `${h2}.${p}.${Buffer.alloc(64).toString("base64url")}`), "unknown_kid");
});

test("TOK-7 HS256 confusion (public key bytes or a legacy secret as HMAC key) refused: no HMAC path", async () => {
  const { deps, clock } = setup();
  const v = createVerifier(deps);
  for (const secret of [JSON.stringify(publicJwk), "super-secret-jwt-token-with-at-least-32-characters-long"]) {
    for (const kid of [TEST_KID, undefined]) {
      const h = b64u({ alg: "HS256", typ: "JWT", ...(kid ? { kid } : {}) }), p = b64u(base(clock));
      const sig = createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
      assert.equal(await reason(v, `${h}.${p}.${sig}`), "alg_not_allowed");
    }
  }
});

test("TOK-8 implementation guard: no getClaims / jose / JWT library in Functions; DER and wrong-length signatures refused; unknown kid ≤ 1 refetch", async () => {
  const dir = new URL("../../../netlify/functions/", import.meta.url);
  const files = await readdir(dir, { recursive: true });
  for (const f of files.filter((f) => /\.(m?[jt]s)$/.test(f))) {
    const src = await readFile(new URL(f, dir), "utf8");
    assert.ok(!/getClaims\s*\(/.test(src), `${f}: getClaims`);
    assert.ok(!/from\s+["'](jose|jsonwebtoken|jwt-decode|fast-jwt)["']/.test(src), `${f}: JWT library import`);
  }
  const auth = await readFile(new URL("_lib/supabase-auth.mts", dir), "utf8");
  assert.match(auth, /dsaEncoding: "ieee-p1363"/);
  assert.match(auth, /createPublicKey\(/);

  const { deps, clock, calls } = setup();
  const v = createVerifier(deps);
  const good = signJwt(HDR, base(clock));
  const [h, p] = good.split(".");
  assert.equal(await reason(v, `${h}.${p}.${Buffer.alloc(70).toString("base64url")}`), "bad_signature"); // DER-ish length
  assert.equal(await reason(v, `${h}.${p}.${Buffer.alloc(63).toString("base64url")}`), "bad_signature");
  calls.length = 0;
  for (let i = 0; i < 10; i++) {
    assert.equal(await reason(v, signJwt({ ...HDR, kid: `nope-${i}` }, base(clock))), "unknown_kid");
  }
  assert.ok(calls.filter((c) => c.endsWith("jwks.json")).length <= 1, `refetch storm: ${calls.length}`);
});

test("TOK-9 JWKS empty / down / HTML-200 / malformed → refused; a cached good set keeps working", async () => {
  for (const mode of ["empty", "down", "html"]) {
    const s = setup();
    s.state.supabase = undefined;
    const v = createVerifier(s.deps);
    await (await import("../../mocks/supabase.mjs")).handle(new Request("http://x/__test/config", { method: "POST", body: JSON.stringify({ jwks: mode }) }), new URL("http://x/__test/config"), s.state);
    const r = await reason(v, signJwt(HDR, base(s.clock)));
    assert.equal(r, mode === "empty" ? "jwks_empty" : "jwks_unavailable", mode);
  }
  const s = setup();
  const v = createVerifier(s.deps);
  await v.verifyAccessToken(signJwt(HDR, base(s.clock)));
  s.state.supabase.jwks = "down";
  s.clock.advance(5 * 60 * 1000);
  await v.verifyAccessToken(signJwt(HDR, base(s.clock))); // still within the cache lifetime
  s.clock.advance(LIMITS.jwksTtlMs);
  assert.equal(await reason(v, signJwt(HDR, base(s.clock))), "jwks_unavailable");
});

test("TOK-10 bearer only: missing, Basic, empty, two values, query/cookie tokens → 401", async () => {
  const s = setup();
  const good = s.token();
  const variants = [
    request(null),
    request(null, { headers: { authorization: "Basic dXNlcjpwYXNz" } }),
    request(null, { headers: { authorization: "Bearer " } }),
    request(null, { headers: { authorization: `Bearer ${good}, Bearer ${good}` } }),
    request(null, { url: `https://news-pitch-desk.netlify.app/api/stories?access_token=${good}` }),
    request(null, { headers: { cookie: `sb-access-token=${good}` } }),
    request(null, { headers: { authorization: `bearer ${good}` } }),
  ];
  for (const r of variants) {
    const e = await refused(() => requireAuth(r, {}, { need: "super_admin", store: s.store, deps: s.deps }));
    assert.equal(e.status, 401); assert.equal(e.reason, "missing_token");
  }
});

test("TOK-11 tampered signature / payload, truncated, extra segment → refused", async () => {
  const { deps, clock } = setup();
  const v = createVerifier(deps);
  const t = signJwt(HDR, base(clock));
  const [h, p, s] = t.split(".");
  const sig = Buffer.from(s, "base64url"); sig[10] ^= 1;
  assert.equal(await reason(v, `${h}.${p}.${sig.toString("base64url")}`), "bad_signature");
  assert.equal(await reason(v, `${h}.${b64u(base(clock, { sub: "00000000-0000-4000-8000-000000000009" }))}.${s}`), "bad_signature");
  assert.equal(await reason(v, `${h}.${p}`), "malformed");
  assert.equal(await reason(v, `${t}.extra`), "malformed");
  assert.equal(await reason(v, t.slice(0, -5)), "bad_signature");
});

test("TOK-12 attacker key reusing a real kid → refused", async () => {
  const { deps, clock } = setup();
  const evil = generateKeyPairSync("ec", { namedCurve: "P-256" });
  assert.equal(await reason(createVerifier(deps), signJwt(HDR, base(clock), evil.privateKey)), "bad_signature");
});

test("TOK-13 publishable key or legacy anon JWT as bearer → refused", async () => {
  const { deps, clock } = setup();
  const v = createVerifier(deps);
  assert.equal(await reason(v, "sb_publishable_test"), "malformed");
  const anon = `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u({ iss: "supabase", role: "anon", exp: clock.sec + 1e6 })}.${b64u("x")}`;
  assert.equal(await reason(v, anon), "alg_not_allowed");
  assert.equal(await reason(v, signJwt(HDR, base(clock, { role: "anon", aud: "authenticated" }))), "wrong_role_claim");
});

test("TOK-14 every 401 cause gives the same status and body; no reason or token leaks", async () => {
  const bodies = new Set();
  for (const r of ["expired", "wrong_iss", "bad_signature", "alg_not_allowed", "jwks_empty", "missing_token"]) {
    const { AuthFailure } = await import("../../../netlify/functions/_lib/supabase-auth.mts");
    const res = authFailureResponse(new AuthFailure(r, 401));
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const text = await res.text();
    assert.ok(!text.includes(r));
    bodies.add(text);
  }
  assert.equal(bodies.size, 1);
  const bug = authFailureResponse(new TypeError("boom at line 3"));
  assert.equal(bug.status, 401);
  assert.ok(!(await bug.text()).includes("boom"));
});

test("TOK-15 JWKS cached per instance for 10 min (doc 11 §3e), then one refetch; a rotated kid is accepted after one refresh", async () => {
  const s = setup();
  const v = createVerifier(s.deps);
  const count = () => s.calls.filter((c) => c.endsWith("jwks.json")).length;
  await v.verifyAccessToken(signJwt(HDR, base(s.clock)));
  assert.equal(count(), 1);
  s.clock.advance(9 * 60 * 1000);
  await v.verifyAccessToken(signJwt(HDR, base(s.clock)));
  assert.equal(count(), 1);
  s.clock.advance(2 * 60 * 1000);
  await v.verifyAccessToken(signJwt(HDR, base(s.clock)));
  assert.equal(count(), 2);
  // rotation: the JWKS now also publishes a new kid
  const next = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const nextJwk = { ...next.publicKey.export({ format: "jwk" }), kid: "rotated-2", alg: "ES256", use: "sig" };
  const s2 = setup({ override: (p) => p.endsWith("jwks.json") ? Response.json({ keys: [...jwks().keys, ...(s2.rotated ? [nextJwk] : [])] }) : null });
  const v2 = createVerifier(s2.deps);
  await v2.verifyAccessToken(signJwt(HDR, base(s2.clock)));
  s2.rotated = true;
  s2.clock.advance(LIMITS.jwksMinRefetchMs);
  await v2.verifyAccessToken(signJwt({ ...HDR, kid: "rotated-2" }, base(s2.clock), next.privateKey));
});

test("TOK-16 claim hardening: role claim, UUIDs, anonymous, amr present", async () => {
  const { deps, clock } = setup();
  const v = createVerifier(deps);
  const cases = [
    [{ role: "service_role" }, "wrong_role_claim"], [{ role: "super_admin" }, "wrong_role_claim"],
    [{ sub: "not-a-uuid" }, "bad_sub"], [{ session_id: "123" }, "bad_session_id"], [{ session_id: undefined }, "bad_session_id"],
    [{ is_anonymous: true }, "anonymous"], [{ is_anonymous: "false" }, "anonymous"],
    [{ amr: [{ method: "anonymous", timestamp: clock.sec }] }, "anonymous"], [{ amr: [] }, "no_amr"], [{ amr: undefined }, "no_amr"],
    [{ aal: "aal3" }, "bad_aal"],
  ];
  for (const [extra, r] of cases) assert.equal(await reason(v, signJwt(HDR, base(clock, extra))), r, JSON.stringify(extra));
});

test("Config guard: never a secret or service_role key as the 'publishable' key; SUPABASE_URL must be the bare project URL", () => {
  assert.throws(() => assertPublishableKey("sb_secret_abc"));
  const svc = `${b64u({ alg: "HS256" })}.${b64u({ role: "service_role" })}.x`;
  assert.throws(() => assertPublishableKey(svc));
  assertPublishableKey(`${b64u({ alg: "HS256" })}.${b64u({ role: "anon" })}.x`);
  assertPublishableKey("sb_publishable_test");
  const { deps } = setup();
  assert.throws(() => createVerifier({ ...deps, publishableKey: "sb_secret_x" }));
  assert.throws(() => createVerifier({ ...deps, supabaseUrl: "https://evil.example" }));
  assert.throws(() => createVerifier({ ...deps, supabaseUrl: `${MOCK_SUPABASE_URL}/` }));
});

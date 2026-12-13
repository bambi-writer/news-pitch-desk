// tests/mocks/supabase.mjs contract (Quartz's e2e helpers and the dev mock server depend on it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { handle, mintToken, readToken, publicJwk, MOCK_SUPABASE_URL, MOCK_PASSWORD, MOCK_TOTP_CODE, MOCK_USERS } from "../../mocks/supabase.mjs";
import { startMockServer } from "../../mocks/server.mjs";
import { createVerifier } from "../../../netlify/functions/_lib/supabase-auth.mts";

const ADMIN = MOCK_USERS["super_admin@example.edu"].sub;
const call = async (state, method, path, { token, body, apikey = "sb_publishable_test" } = {}) => {
  const url = new URL(`http://mock${path}`);
  const headers = { apikey, "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await handle(new Request(url, { method, headers, body: body ? JSON.stringify(body) : undefined }), url, state);
  return res;
};

test("mintToken returns an ES256 token our verifier accepts; same key in every process (derived, no private key in repo)", async () => {
  const t = mintToken({ sub: ADMIN, sessionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", aal: "aal2", amr: [{ method: "totp", timestamp: Math.floor(Date.now() / 1000) }, { method: "password", timestamp: Math.floor(Date.now() / 1000) }], role: "super_admin" });
  assert.equal(typeof t, "string");
  const c = readToken(t);
  assert.deepEqual([c.role, c.aud, c.iss, c.aal], ["authenticated", "authenticated", `${MOCK_SUPABASE_URL}/auth/v1`, "aal2"]);
  const state = {};
  const v = createVerifier({ supabaseUrl: MOCK_SUPABASE_URL, supabaseBase: "http://mock", publishableKey: "sb_publishable_test",
    allowedOrigin: "https://x.example", fetchImpl: async (u) => handle(new Request(u), new URL(u.replace("http://mock", "http://mock")), state) });
  assert.equal((await v.verifyAccessToken(t)).sub, ADMIN);
  assert.match(publicJwk.x, /^[A-Za-z0-9_-]{43}$/);
});

test("profiles: RLS emulation (own row only), app role from the token hint, overridable; needs apikey + valid bearer", async () => {
  const state = {};
  const t = mintToken({ sub: ADMIN, role: "super_admin" });
  assert.deepEqual(await (await call(state, "GET", `/rest/v1/profiles?select=role&id=eq.${ADMIN}`, { token: t })).json(), [{ role: "super_admin" }]);
  assert.deepEqual(await (await call(state, "GET", `/rest/v1/profiles?select=role&id=eq.${MOCK_USERS["user@example.edu"].sub}`, { token: t })).json(), []);
  assert.equal((await call(state, "GET", `/rest/v1/profiles?select=role&id=eq.${ADMIN}`, { token: "bad" })).status, 401);
  assert.equal((await call(state, "GET", `/rest/v1/profiles?select=role&id=eq.${ADMIN}`, { token: t, apikey: "" })).status, 401);
  await call(state, "POST", "/__test/profile", { body: { sub: ADMIN, role: "user" } });
  assert.deepEqual(await (await call(state, "GET", `/rest/v1/profiles?select=role&id=eq.${ADMIN}`, { token: t })).json(), [{ role: "user" }]);
});

test("password sign-in → aal1; MFA challenge + verify → aal2 with a fresh totp amr on the same session; logout revokes for getUser", async () => {
  const state = {};
  assert.equal((await call(state, "POST", "/auth/v1/token?grant_type=password", { body: { email: "super_admin@example.edu", password: "nope" } })).status, 400);
  const s1 = await (await call(state, "POST", "/auth/v1/token?grant_type=password", { body: { email: "super_admin@example.edu", password: MOCK_PASSWORD } })).json();
  const c1 = readToken(s1.access_token);
  assert.equal(c1.aal, "aal1");
  const ch = await (await call(state, "POST", "/auth/v1/factors/mock-totp-factor/challenge", { token: s1.access_token })).json();
  assert.equal((await call(state, "POST", "/auth/v1/factors/mock-totp-factor/verify", { token: s1.access_token, body: { challenge_id: ch.id, code: "000000" } })).status, 422);
  const ch2 = await (await call(state, "POST", "/auth/v1/factors/mock-totp-factor/challenge", { token: s1.access_token })).json();
  const s2 = await (await call(state, "POST", "/auth/v1/factors/mock-totp-factor/verify", { token: s1.access_token, body: { challenge_id: ch2.id, code: MOCK_TOTP_CODE } })).json();
  const c2 = readToken(s2.access_token);
  assert.deepEqual([c2.aal, c2.session_id, c2.amr[0].method], ["aal2", c1.session_id, "totp"]);
  assert.equal((await call(state, "GET", "/auth/v1/user", { token: s2.access_token })).status, 200);
  assert.equal((await call(state, "POST", "/auth/v1/logout?scope=global", { token: s2.access_token })).status, 204);
  assert.equal((await call(state, "GET", "/auth/v1/user", { token: s2.access_token })).status, 403);
  // a new sign-in after logout works again
  const s3 = await (await call(state, "POST", "/auth/v1/token?grant_type=password", { body: { email: "super_admin@example.edu", password: MOCK_PASSWORD } })).json();
  assert.equal((await call(state, "GET", "/auth/v1/user", { token: s3.access_token })).status, 200);
});

test("switches: jwks empty, signups closed, totp re-verify keeps the old timestamp (STEP-21b)", async () => {
  const state = {};
  await call(state, "POST", "/__test/config", { body: { jwks: "empty", signupsClosed: true, totpRefreshesAmr: false } });
  assert.deepEqual(await (await call(state, "GET", "/auth/v1/.well-known/jwks.json")).json(), { keys: [] });
  const su = await call(state, "POST", "/auth/v1/signup", { body: { email: "a@example.edu", password: "x" } });
  assert.equal((await su.json()).error_code, "signup_disabled");
  const old = Math.floor(Date.now() / 1000) - 900;
  const t = mintToken({ sub: ADMIN, role: "super_admin", aal: "aal2", amr: [{ method: "totp", timestamp: old }, { method: "password", timestamp: old }] });
  const ch = await (await call(state, "POST", "/auth/v1/factors/mock-totp-factor/challenge", { token: t })).json();
  const s = await (await call(state, "POST", "/auth/v1/factors/mock-totp-factor/verify", { token: t, body: { challenge_id: ch.id, code: MOCK_TOTP_CODE } })).json();
  assert.equal(readToken(s.access_token).amr[0].timestamp, old);
});

test("served by tests/mocks/server.mjs under /supabase", async () => {
  const srv = await startMockServer({ port: 0 });
  try {
    const r = await fetch(`${srv.base}/supabase/auth/v1/.well-known/jwks.json`);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).keys[0].kid, publicJwk.kid);
    const g = await fetch(`${srv.base}/supabase/auth/v1/authorize?provider=google&code_challenge=abc&code_challenge_method=s256&redirect_to=${encodeURIComponent("http://localhost:8888/auth/callback")}`, { redirect: "manual" });
    assert.equal(g.status, 302);
    assert.match(g.headers.get("location"), /^http:\/\/localhost:8888\/auth\/callback\?code=mock-code-/);
  } finally { await srv.stop(); }
});

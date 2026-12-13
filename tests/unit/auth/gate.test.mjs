// docs/test-plans/supabase-auth.md §3 (ROLE), §6 (FM), §7 (REV), §11 (LOG-1): requireAuth / withAuth.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { requireAuth, withAuth, authFailureResponse, endSession, ipHash, SESSION_KEY } from "../../../netlify/functions/_lib/supabase-auth.mts";
import { setup, request, refused, ORIGIN, ADMIN, USER, SECRET } from "./helpers.mjs";

const gate = (s, r, opts) => requireAuth(r, { ip: "203.0.113.7" }, { store: s.store, deps: s.deps, ...opts });

test("ROLE-1 /api/me shape: need any + allowAal1 → none 401, user 200, admin aal1 and aal2 pass", async () => {
  const s = setup();
  assert.equal((await refused(() => gate(s, request(null), { need: "any", allowAal1: true }))).status, 401);
  const u = await gate(s, request(s.token({ sub: USER, aal: "aal1", sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" })), { need: "any", allowAal1: true });
  assert.equal(u.role, "user");
  const a1 = await gate(s, request(s.token({ aal: "aal1", sessionId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" })), { need: "any", allowAal1: true });
  assert.deepEqual([a1.role, a1.aal], ["super_admin", "aal1"]);
  const a2 = await gate(s, request(s.token()), { need: "any", allowAal1: true });
  assert.deepEqual([a2.role, a2.aal], ["super_admin", "aal2"]);
});

test("ROLE-2..11 need super_admin: none 401, user 403, super_admin aal2 passes", async () => {
  const s = setup();
  assert.equal((await refused(() => gate(s, request(null), { need: "super_admin" }))).status, 401);
  const e = await refused(() => gate(s, request(s.token({ sub: USER, sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" })), { need: "super_admin" }));
  assert.deepEqual([e.status, e.reason], [403, "forbidden"]);
  const res = authFailureResponse(e);
  assert.deepEqual(await res.json(), { error: "You don't have access to this.", code: "no_access" });
  const ok = await gate(s, request(s.token()), { need: "super_admin" });
  assert.deepEqual([ok.userId, ok.role, ok.aal], [ADMIN, "super_admin", "aal2"]);
});

test("ROLE-22 aal1 super_admin → 403 need_totp on every super_admin route and on need:any without allowAal1", async () => {
  const s = setup();
  for (const opts of [{ need: "super_admin" }, { need: "super_admin", highRisk: true }, { need: "any" }]) {
    const e = await refused(() => gate(s, request(s.token({ aal: "aal1" })), opts));
    assert.deepEqual([e.status, e.reason], [403, "need_aal2"]);
    assert.equal((await authFailureResponse(e).json()).code, "need_totp");
  }
  // a plain user at aal1 still reaches /api/me
  assert.equal((await gate(s, request(s.token({ sub: USER, aal: "aal1", sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" })), { need: "any" })).role, "user");
});

test("ROLE-12 edge profiles: missing row, unknown/empty/null role → 403; PostgREST 5xx, network error, non-array → 503", async () => {
  const cases = [
    [() => Response.json([]), 403], [() => Response.json([{ role: "admin" }]), 403], [() => Response.json([{ role: "" }]), 403],
    [() => Response.json([{ role: null }]), 403], [() => Response.json([{ role: "super_admin" }, { role: "super_admin" }]), 403],
    [() => new Response("x", { status: 500 }), 503], [() => { throw new TypeError("network"); }, 503],
    [() => Response.json({ role: "super_admin" }), 503], [() => new Response("<html>", { status: 200 }), 503],
  ];
  for (const [make, status] of cases) {
    const s = setup({ override: (p) => (p === "/rest/v1/profiles" ? make() : null) });
    const e = await refused(() => gate(s, request(s.token()), { need: "super_admin" }));
    assert.equal(e.status, status, String(make));
  }
});

test("ROLE-13 role read on every request: demotion applies to the next call with the same token", async () => {
  const s = setup();
  const t = s.token();
  await gate(s, request(t), { need: "super_admin" });
  s.state.supabase.profiles[ADMIN] = "user";
  assert.equal((await refused(() => gate(s, request(t), { need: "super_admin" }))).status, 403);
  assert.equal(s.calls.filter((c) => c === "/rest/v1/profiles").length, 2);
});

test("ROLE-14 app_metadata.role / user_metadata.role = super_admin on a 'user' profile → 403", async () => {
  const s = setup();
  const t = s.token({ sub: USER, role: "user", claims: { app_metadata: { role: "super_admin" }, user_metadata: { role: "super_admin" } } });
  assert.equal((await refused(() => gate(s, request(t), { need: "super_admin" }))).status, 403);
});

test("ROLE-23 check order: a failure at step k means no later step ran; no lastSeen on any refusal", async () => {
  // 1 origin → nothing else
  let s = setup();
  await refused(() => gate(s, request(s.token(), { method: "POST", site: "cross-site" }), { need: "super_admin", highRisk: true }));
  assert.deepEqual(s.calls, []); assert.equal(s.writes.length, 0);
  // 2 bearer → nothing
  s = setup();
  await refused(() => gate(s, request(null, { method: "POST" }), { need: "super_admin", highRisk: true }));
  assert.deepEqual(s.calls, []); assert.equal(s.writes.length, 0);
  // 3 verify → only JWKS, no store access
  s = setup();
  await refused(() => gate(s, request(s.token({ claims: { iss: "https://x.supabase.co/auth/v1" } })), { need: "super_admin", highRisk: true }));
  assert.deepEqual(s.calls, ["/auth/v1/.well-known/jwks.json"]); assert.equal(s.writes.length, 0);
  // 4 ended session → no PostgREST, no getUser
  s = setup();
  await endSession(s.store, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", ADMIN, "logout", s.clock.ms);
  await refused(() => gate(s, request(s.token()), { need: "super_admin", highRisk: true }));
  assert.ok(!s.calls.includes("/rest/v1/profiles") && !s.calls.includes("/auth/v1/user"));
  // 5 role refused → no getUser; record created (L5) but no lastSeen
  s = setup();
  await refused(() => gate(s, request(s.token({ sub: USER })), { need: "super_admin", highRisk: true }));
  assert.ok(s.calls.includes("/rest/v1/profiles") && !s.calls.includes("/auth/v1/user"));
  assert.ok(s.writes.every((w) => w.value.lastSeen === undefined));
  // 6 aal1 admin → no getUser
  s = setup();
  await refused(() => gate(s, request(s.token({ aal: "aal1" })), { need: "super_admin", highRisk: true }));
  assert.ok(!s.calls.includes("/auth/v1/user"));
  // all pass → order of upstream calls, and lastSeen only via markSeen
  s = setup();
  const a = await gate(s, request(s.token()), { need: "super_admin", highRisk: true });
  assert.deepEqual(s.calls, ["/auth/v1/.well-known/jwks.json", "/rest/v1/profiles", "/auth/v1/user"]);
  assert.ok(s.writes.every((w) => w.value.lastSeen === undefined));
  s.clock.advance(61_000);
  await a.markSeen();
  assert.equal(s.writes.at(-1).value.lastSeen, s.clock.ms);
});

test("ROLE-24 / L4 logout (need:'session'): steps 1-4 + 7 only; user and aal1 admin may log out; no role read", async () => {
  for (const tok of [{ sub: USER, aal: "aal1", sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }, { aal: "aal1" }]) {
    const s = setup();
    const a = await gate(s, request(s.token(tok), { method: "POST" }), { need: "session", highRisk: true });
    assert.equal(a.role, null);
    assert.ok(!s.calls.includes("/rest/v1/profiles"));
    assert.ok(s.calls.includes("/auth/v1/user"));
  }
  const s = setup();
  assert.equal((await refused(() => gate(s, request(null, { method: "POST" }), { need: "session", highRisk: true }))).status, 401);
  assert.equal((await refused(() => gate(s, request(s.token(), { method: "POST", site: "cross-site" }), { need: "session" }))).status, 403);
});

test("FM-1..7 Fetch-Metadata / Origin on state-changing requests; fixed origin, never Host", async () => {
  const s = setup();
  const t = s.token();
  const post = (o) => gate(s, request(t, { method: "POST", ...o }), { need: "super_admin" });
  for (const site of ["cross-site", "same-site", "none"]) assert.equal((await refused(() => post({ site }))).status, 403, site);
  await post({ site: "same-origin" });
  await post({ site: null, origin: ORIGIN });
  for (const origin of ["https://evil.example", "null", ORIGIN.replace("https", "http"), `${ORIGIN}:443`, `${ORIGIN}.evil.test`, `${ORIGIN}/`]) {
    assert.equal((await refused(() => post({ site: null, origin }))).status, 403, origin);
  }
  assert.equal((await refused(() => post({ site: null }))).status, 403); // FM-6 both absent
  assert.equal((await refused(() => post({ site: "same-origin", origin: "https://evil.example" }))).status, 403);
  // FM-7: Host spoofed to match a foreign Origin
  const r = request(t, { method: "POST", site: null, origin: "https://evil.example", headers: { host: "evil.example", "x-forwarded-host": "evil.example" } });
  assert.equal((await refused(() => gate(s, r, { need: "super_admin" }))).status, 403);
  // FM-3: GET with "none" (typed URL) and same-origin pass; GET cross-site refused
  await gate(s, request(t, { site: "none" }), { need: "super_admin" });
  await gate(s, request(t, { site: null }), { need: "super_admin" });
  assert.equal((await refused(() => gate(s, request(t, { site: "cross-site" }), { need: "super_admin" }))).status, 403);
  // misconfigured origin constant → 503
  const bad = setup(); bad.deps.allowedOrigin = "*";
  assert.equal((await refused(() => gate(bad, request(bad.token(), { method: "POST" }), { need: "super_admin" }))).status, 503);
});

test("REV-1/2/3/4/5 getUser only on highRisk; revoked/deleted → 401; id mismatch → 401; outage → 503", async () => {
  let s = setup();
  const t = s.token();
  await gate(s, request(t), { need: "super_admin" });
  assert.ok(!s.calls.includes("/auth/v1/user"), "REV-5: no getUser on ordinary routes");
  s.state.supabase.revokedSessions.push("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  await gate(s, request(t), { need: "super_admin" }); // data route: local check only until exp (documented)
  const e = await refused(() => gate(s, request(t, { method: "POST" }), { need: "super_admin", highRisk: true }));
  assert.deepEqual([e.status, e.reason], [401, "session_revoked"]);
  assert.equal(s.calls.filter((c) => c === "/auth/v1/user").length, 1);
  for (const [make, status, why] of [
    [() => Response.json({ code: 403, error_code: "user_not_found" }, { status: 403 }), 401, "REV-2"],
    [() => Response.json({ id: USER, factors: [] }), 401, "REV-3"],
    [() => new Response("", { status: 502 }), 503, "REV-4 5xx"],
    [() => { throw new Error("timeout"); }, 503, "REV-4 network"],
  ]) {
    s = setup({ override: (p) => (p === "/auth/v1/user" ? make() : null) });
    assert.equal((await refused(() => gate(s, request(s.token(), { method: "POST" }), { need: "super_admin", highRisk: true }))).status, status, why);
  }
});

test("C15 verifiedFactorCount from getUser when factors are returned [U live]", async () => {
  const s = setup();
  const a = await gate(s, request(s.token(), { method: "POST" }), { need: "super_admin", highRisk: true });
  assert.equal(a.verifiedFactorCount, 1);
  const b = await gate(s, request(s.token()), { need: "super_admin" });
  assert.equal(b.verifiedFactorCount, null);
});

test("REV-8 ended tombstone refuses every route at once (no getUser needed)", async () => {
  const s = setup();
  const t = s.token();
  await gate(s, request(t), { need: "super_admin" });
  assert.equal(await endSession(s.store, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", ADMIN, "logout", s.clock.ms), true);
  const e = await refused(() => gate(s, request(t), { need: "super_admin" }));
  assert.deepEqual([e.status, e.reason], [401, "session_ended"]);
});

test("withAuth: refusal → generic JSON; handler < 400 writes lastSeen; handler ≥ 400 does not", async () => {
  const s = setup();
  let seen = 0;
  const h = withAuth(async (_req, _ctx, auth) => { seen++; return Response.json({ role: auth.role }, { status: auth.role ? 200 : 500 }); }, { need: "super_admin", store: s.store, deps: s.deps });
  const denied = await h(request(null), {});
  assert.equal(denied.status, 401); assert.equal(seen, 0);
  assert.deepEqual(await denied.json(), { error: "Please sign in again.", code: "sign_in_again" });
  const ok = await h(request(s.token()), {});
  assert.equal(ok.status, 200);
  const rec = (await s.inner.getWithMetadata(SESSION_KEY("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"))).data;
  assert.ok(Number.isFinite(rec.lastSeen));
  const s2 = setup();
  const h2 = withAuth(async () => new Response("no", { status: 409 }), { need: "super_admin", store: () => s2.store, deps: s2.deps });
  assert.equal((await h2(request(s2.token()), {})).status, 409);
  assert.ok(s2.writes.every((w) => w.value.lastSeen === undefined));
});

test("Misconfiguration fails closed: missing store / bad need / missing env → 503", async () => {
  const s = setup();
  assert.equal((await refused(() => requireAuth(request(s.token()), {}, { need: "super_admin", store: null, deps: s.deps }))).status, 503);
  assert.equal((await refused(() => requireAuth(request(s.token()), {}, { need: "admin", store: s.store, deps: s.deps }))).status, 503);
  const saved = { u: process.env.SUPABASE_URL, k: process.env.SUPABASE_PUBLISHABLE_KEY };
  delete process.env.SUPABASE_URL;
  try { assert.equal((await refused(() => requireAuth(request(s.token()), {}, { need: "super_admin", store: s.store }))).status, 503); }
  finally { if (saved.u !== undefined) process.env.SUPABASE_URL = saved.u; }
});

test("L3 IP hash = HMAC-SHA256(SESSION_SECRET, 'ip:'+ip); null without a usable secret", () => {
  assert.equal(ipHash("203.0.113.7", SECRET), createHmac("sha256", SECRET).update("ip:203.0.113.7").digest("hex"));
  assert.equal(ipHash("203.0.113.7", "short"), null);
  assert.equal(ipHash(null, SECRET), null);
});

test("LOG-1 audit entries: UUID + role + reason + IP hash only; never a token, email, header or the raw IP", async () => {
  const s = setup();
  const entries = [];
  const audit = (e) => { entries.push(e); };
  const ut = s.token({ sub: USER, sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" });
  await refused(() => gate(s, request(ut), { need: "super_admin", audit }));
  const old = s.token({ sessionId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" });
  await gate(s, request(old), { need: "super_admin", audit });
  s.clock.advance(31 * 60 * 1000);
  await refused(() => gate(s, request(s.token({ sessionId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" })), { need: "super_admin", audit }));
  assert.deepEqual(entries.map((e) => [e.event, e.reason]), [["auth_refused", "forbidden"], ["session_ended", "session_idle"]]);
  const dump = JSON.stringify(entries);
  for (const bad of [ut, old, "@example.edu", "203.0.113.7", "Bearer", "authorization"]) assert.ok(!dump.includes(bad), bad);
  assert.match(entries[0].ipHash, /^[0-9a-f]{64}$/);
  // a throwing audit sink never changes the outcome
  await gate(s, request(s.token({ sessionId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" })), { need: "super_admin", audit: () => { throw new Error("x"); } });
});

// me.mts and auth-stepup.mts (Wave 2), plus the B17 / Q3 changes in supabase-auth.mts.
// Plan rows: ROLE-1, ROLE-11, ROLE-19, ROLE-24, STEP-1/2/6/13/15/16/18/19, REV-1/9, LIM-14/15, L2, B11, B17.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHandler as meHandler } from "../../../netlify/functions/me.mts";
import { makeHandler as stepHandler, config as stepConfig } from "../../../netlify/functions/auth-stepup.mts";
import { requireAuth, SESSION_KEY, NOT_BEFORE_KEY } from "../../../netlify/functions/_lib/supabase-auth.mts";
import { consumeStepUp } from "../../../netlify/functions/_lib/stepup.mts";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import { setup, request, refused, ORIGIN, ADMIN, USER } from "./helpers.mjs";

const SID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PID = "p_ABCDEFGHIJKLMNOPQRST";
const HASH = "ab".repeat(32);

async function world({ override, consoleOn = true } = {}) {
  const s = setup({ override });
  const proposals = fakeStore();
  const audit = fakeStore();
  await proposals.setJSON(`proposals/${PID}`, { id: PID, status: "pending", contentHash: HASH, createdAt: s.clock.ms, path: "docs/x.md" });
  const env = { CONSOLE_ENABLED: consoleOn ? "true" : "false", SESSION_SECRET: "0".repeat(64) };
  const deps = { sessions: s.store, proposals, audit, env, authDeps: s.deps, now: () => s.clock.ms };
  return { s, proposals, audit, env, step: stepHandler(deps), me: meHandler({ store: s.store, authDeps: s.deps }) };
}

function postReq(tok, path, body, extra = {}) {
  const h = new Headers({ "content-type": "application/json", "sec-fetch-site": "same-origin", ...(extra.headers ?? {}) });
  if (tok) h.set("authorization", `Bearer ${tok}`);
  return new Request(`${ORIGIN}${path}`, { method: extra.method ?? "POST", headers: h, body: extra.method === "GET" ? undefined : JSON.stringify(body ?? {}) });
}
const ctx = { ip: "203.0.113.9", requestId: "req123" };
const auditEntries = async (audit) => ((await audit.getWithMetadata("recent"))?.data?.entries ?? []);
const totpAgo = (s, sec, extra = {}) => s.token({ amr: [{ method: "totp", timestamp: s.clock.sec - sec }, { method: "password", timestamp: s.clock.sec - 600 }], ...extra });

test("me.mts ROLE-1: none 401; user {role:user}; aal1 admin needsTotp:true; aal2 admin needsTotp:false; B11 headers; no getUser", async () => {
  const w = await world();
  const none = await w.me(request(null, { url: `${ORIGIN}/api/me` }), ctx);
  assert.equal(none.status, 401);
  assert.equal((await none.json()).requestId, "req123");
  const u = await w.me(request(w.s.token({ sub: USER, aal: "aal1", sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }), { url: `${ORIGIN}/api/me` }), ctx);
  assert.deepEqual(await u.json(), { role: "user" });
  for (const [k, v] of [["cache-control", "no-store"], ["x-content-type-options", "nosniff"]]) assert.equal(u.headers.get(k), v);
  assert.ok(u.headers.get("content-type").startsWith("application/json"));
  assert.equal(u.headers.get("access-control-allow-origin"), null);
  const a1 = await w.me(request(w.s.token({ aal: "aal1", sessionId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }), { url: `${ORIGIN}/api/me` }), ctx);
  assert.deepEqual(await a1.json(), { role: "super_admin", needsTotp: true });
  const a2 = await w.me(request(w.s.token(), { url: `${ORIGIN}/api/me` }), ctx);
  assert.deepEqual(await a2.json(), { role: "super_admin", needsTotp: false });
  assert.ok(!w.s.calls.includes("/auth/v1/user"), "REV-5: /api/me never calls getUser");
  // ROLE-19: wrong method → 401 without token, 405 with one
  assert.equal((await w.me(postReq(null, "/api/me", {}), ctx)).status, 401);
  assert.equal((await w.me(postReq(w.s.token(), "/api/me", {}), ctx)).status, 405);
});

test("step-up STEP-1/15/19: fresh TOTP → token bound to the STORED contentHash; one getUser; audit without secrets; approve can consume it", async () => {
  const w = await world();
  const tok = totpAgo(w.s, 30);
  const res = await w.step(postReq(tok, "/api/auth/step-up", { proposalId: PID, contentHash: "ff".repeat(32), code: "123456" }), ctx);
  assert.equal(res.status, 200);
  const b = await res.json();
  assert.match(b.stepUpToken, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(w.s.calls.filter((c) => c === "/auth/v1/user").length, 1);
  assert.equal(await consumeStepUp({ token: b.stepUpToken, userId: ADMIN, sessionId: SID, proposalId: PID, contentHash: HASH, store: w.s.store, nowMs: w.s.clock.ms }), true);
  const entries = await auditEntries(w.audit);
  assert.equal(entries[0].event, "step-up"); assert.equal(entries[0].outcome, "ok");
  assert.deepEqual(entries[0].actor, { userId: ADMIN, role: "super_admin" });
  assert.equal(entries[0].mfaVerifiedFactors, 1);
  const dump = JSON.stringify(entries);
  for (const bad of [b.stepUpToken, tok, "123456", "203.0.113.9", SID]) assert.ok(!dump.includes(bad), "audit leaks");
});

test("step-up STEP-2/16 + L2: stale TOTP → 403 stale_totp, counted; 5th → 401 and the session is ended", async () => {
  const w = await world();
  for (let i = 1; i <= 4; i++) {
    const r = await w.step(postReq(totpAgo(w.s, 600), "/api/auth/step-up", { proposalId: PID }), ctx);
    assert.equal(r.status, 403); assert.equal((await r.json()).code, "stale_totp");
  }
  const last = await w.step(postReq(totpAgo(w.s, 600), "/api/auth/step-up", { proposalId: PID }), ctx);
  assert.equal(last.status, 401);
  assert.equal((await w.s.inner.getWithMetadata(SESSION_KEY(SID))).data.ended, true);
});

test("step-up STEP-6/13/18 and ROLE-11: user 403; aal1 admin 403; not-pending 409; unknown 404; kill switch 503; bad body 400 (none count as TOTP failures)", async () => {
  const w = await world();
  assert.equal((await w.step(postReq(w.s.token({ sub: USER, sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }), "/api/auth/step-up", { proposalId: PID }), ctx)).status, 403);
  assert.equal((await w.step(postReq(w.s.token({ aal: "aal1", sessionId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }), "/api/auth/step-up", { proposalId: PID }), ctx)).status, 403);
  await w.proposals.setJSON(`proposals/${PID}`, { id: PID, status: "committed", contentHash: HASH, createdAt: w.s.clock.ms });
  assert.equal((await w.step(postReq(totpAgo(w.s, 10), "/api/auth/step-up", { proposalId: PID }), ctx)).status, 409);
  assert.equal((await w.step(postReq(totpAgo(w.s, 10), "/api/auth/step-up", { proposalId: "p_ZZZZZZZZZZZZZZZZZZZZ" }), ctx)).status, 404);
  assert.equal((await w.step(postReq(totpAgo(w.s, 10), "/api/auth/step-up", { proposalId: "../etc" }), ctx)).status, 400);
  assert.equal((await w.s.inner.getWithMetadata(SESSION_KEY(SID))).data.failedStepUps, 0);
  const off = await world({ consoleOn: false });
  const r = await off.step(postReq(totpAgo(off.s, 10), "/api/auth/step-up", { proposalId: PID }), ctx);
  assert.equal(r.status, 503); assert.equal((await r.json()).code, "console_off");
  // cross-site POST refused before anything else
  const x = await w.step(postReq(totpAgo(w.s, 10), "/api/auth/step-up", { proposalId: PID }, { headers: { "sec-fetch-site": "cross-site" } }), ctx);
  assert.equal(x.status, 403);
  assert.equal(stepConfig.rateLimit.windowLimit, 10);
  assert.deepEqual(stepConfig.path, ["/api/auth/step-up", "/api/auth/logout", "/api/auth/console-switch"]);
});

test("logout ROLE-24 / L4 / REV-9: user and aal1 admin may log out; tombstone written; no role read; not blocked by the kill switch", async () => {
  const w = await world({ consoleOn: false });
  for (const t of [w.s.token({ sub: USER, aal: "aal1", sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }), w.s.token({ aal: "aal1" })]) {
    const r = await w.step(postReq(t, "/api/auth/logout", {}), ctx);
    assert.equal(r.status, 200);
  }
  assert.ok(!w.s.calls.includes("/rest/v1/profiles"));
  assert.equal((await w.s.inner.getWithMetadata(SESSION_KEY(SID))).data.ended, true);
  assert.equal((await w.s.inner.getWithMetadata(SESSION_KEY("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"))).data.ended, true);
  assert.equal((await w.step(postReq(null, "/api/auth/logout", {}), ctx)).status, 401);
});

test("logout REV-9: a session Supabase already revoked still gets the tombstone and 200", async () => {
  const w = await world();
  w.s.state.supabase = undefined;
  const t = w.s.token();
  await w.me(request(t, { url: `${ORIGIN}/api/me` }), ctx); // creates state + record
  w.s.state.supabase.revokedSessions.push(SID);
  const r = await w.step(postReq(t, "/api/auth/logout", {}), ctx);
  assert.equal(r.status, 200);
  assert.equal((await w.s.inner.getWithMetadata(SESSION_KEY(SID))).data.ended, true);
});

test("logout {everywhere:true} (Q4): super_admin aal2 sets not-before; a user or aal1 admin cannot; LIM-14 never backwards", async () => {
  const w = await world();
  const ur = await w.step(postReq(w.s.token({ sub: USER, sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }), "/api/auth/logout", { everywhere: true }), ctx);
  assert.equal(ur.status, 403);
  assert.equal(await w.s.inner.getWithMetadata(NOT_BEFORE_KEY), null);
  const a1 = await w.step(postReq(w.s.token({ aal: "aal1", sessionId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }), "/api/auth/logout", { everywhere: true }), ctx);
  assert.equal(a1.status, 403);
  w.s.clock.advance(1000);
  const ok = await w.step(postReq(w.s.token(), "/api/auth/logout", { everywhere: true }), ctx);
  assert.equal(ok.status, 200);
  assert.equal((await w.s.inner.getWithMetadata(NOT_BEFORE_KEY)).data.at, w.s.clock.ms);
  // every earlier session is now refused
  const e = await refused(() => requireAuth(request(w.s.token({ sessionId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", amr: [{ method: "totp", timestamp: w.s.clock.sec - 5 }, { method: "password", timestamp: w.s.clock.sec - 5 }] })), {}, { need: "super_admin", store: w.s.store, deps: w.s.deps }));
  assert.equal(e.reason, "not_before");
});

test("console-switch L2: off is one call; on needs a fresh TOTP; user refused", async () => {
  const w = await world();
  const off = await w.step(postReq(totpAgo(w.s, 900), "/api/auth/console-switch", { enabled: false }), ctx);
  assert.equal(off.status, 200);
  assert.deepEqual(await off.json(), { enabled: false, effective: false });
  const stale = await w.step(postReq(totpAgo(w.s, 900), "/api/auth/console-switch", { enabled: true }), ctx);
  assert.equal(stale.status, 403);
  const on = await w.step(postReq(totpAgo(w.s, 30), "/api/auth/console-switch", { enabled: true }), ctx);
  assert.deepEqual(await on.json(), { enabled: true, effective: true });
  assert.equal((await w.step(postReq(w.s.token({ sub: USER, sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }), "/api/auth/console-switch", { enabled: false }), ctx)).status, 403);
  assert.equal((await w.step(postReq(totpAgo(w.s, 30), "/api/auth/console-switch", { enabled: "yes" }), ctx)).status, 400);
});

test("Q3: empty or unreachable JWKS → 503 code 'unavailable'; session not ended", async () => {
  for (const mode of ["empty", "down"]) {
    const s = setup();
    s.state.supabase = undefined;
    await (await import("../../mocks/supabase.mjs")).handle(new Request("http://x/__test/config", { method: "POST", body: JSON.stringify({ jwks: mode }) }), new URL("http://x/__test/config"), s.state);
    const h = meHandler({ store: s.store, authDeps: s.deps });
    const r = await h(request(s.token(), { url: `${ORIGIN}/api/me` }), ctx);
    assert.equal(r.status, 503); assert.equal((await r.json()).code, "unavailable");
    assert.equal(s.writes.length, 0);
  }
});

test("B17: chat getUser at most once per 5 min via userCheckedAt (written with lastSeen); 429 → 503 busy, session not ended", async () => {
  const s = setup();
  const chat = () => requireAuth(request(s.token(), { method: "POST" }), {}, { need: "super_admin", highRisk: true, userCheckEveryMs: 5 * 60 * 1000, store: s.store, deps: s.deps });
  const n = () => s.calls.filter((c) => c === "/auth/v1/user").length;
  await (await chat()).markSeen();
  assert.equal(n(), 1);
  assert.equal((await s.inner.getWithMetadata(SESSION_KEY(SID))).data.userCheckedAt, s.clock.ms);
  s.clock.advance(2 * 60 * 1000);
  await (await chat()).markSeen();
  assert.equal(n(), 1);
  s.clock.advance(3 * 60 * 1000 + 1);
  await (await chat()).markSeen();
  assert.equal(n(), 2);
  // a refused request never records userCheckedAt
  const s2 = setup({ override: (p) => (p === "/auth/v1/user" ? new Response("{}", { status: 429 }) : null) });
  const e = await refused(() => requireAuth(request(s2.token(), { method: "POST" }), {}, { need: "super_admin", highRisk: true, store: s2.store, deps: s2.deps }));
  assert.deepEqual([e.status, e.reason], [503, "user_check_busy"]);
  const { authFailureResponse } = await import("../../../netlify/functions/_lib/supabase-auth.mts");
  assert.deepEqual(await authFailureResponse(e).json(), { error: "Sign-in check busy, try again in a minute.", code: "busy" });
  const rec = (await s2.inner.getWithMetadata(SESSION_KEY(SID))).data;
  assert.equal(rec.ended, undefined); assert.equal(rec.userCheckedAt, undefined);
  // without userCheckEveryMs (step-up, approve, reject, logout) getUser runs every time
  const s3 = setup();
  for (let i = 0; i < 3; i++) await (await requireAuth(request(s3.token(), { method: "POST" }), {}, { need: "super_admin", highRisk: true, store: s3.store, deps: s3.deps })).markSeen();
  assert.equal(s3.calls.filter((c) => c === "/auth/v1/user").length, 3);
});

// ---- Wave 4 (G3-1, G3-3, G3-4, G3-2 mapping) ----
import { STEP_UP_REFUSALS } from "../../../netlify/functions/auth-stepup.mts";

test("W4 G3-3/G3-4: step-up refusals use the explicit table; expired → 410 'expired'; unknown reasons fail closed as 409", async () => {
  assert.deepEqual(STEP_UP_REFUSALS["not-found"], [404, "not_found"]);
  assert.deepEqual(STEP_UP_REFUSALS["not-pending"], [409, "not_pending"]);
  assert.deepEqual(STEP_UP_REFUSALS["expired"], [410, "expired"]);
  assert.deepEqual(STEP_UP_REFUSALS["cap-full"], [429, "monthly_limit"]);
  assert.deepEqual(STEP_UP_REFUSALS["refused"], [409, "refused"]);
  assert.ok(Object.isFrozen(STEP_UP_REFUSALS));
  const w = await world();
  await w.proposals.setJSON(`proposals/${PID}`, { id: PID, status: "pending", contentHash: HASH, createdAt: w.s.clock.ms - 25 * 3600_000, path: "docs/x.md" });
  const r = await w.step(postReq(totpAgo(w.s, 10), "/api/auth/step-up", { proposalId: PID }), ctx);
  assert.equal(r.status, 410);
  assert.equal((await r.json()).code, "expired");
  const nf = await w.step(postReq(totpAgo(w.s, 10), "/api/auth/step-up", { proposalId: "p_ZZZZZZZZZZZZZZZZZZZZ" }), ctx);
  assert.equal((await nf.json()).code, "not_found"); // every hyphen replaced (no "not_found" vs "not-found" drift)
  // an unknown reason from proposalForStepUp (e.g. a new one Topaz adds later) never mints a token
  const odd = stepHandler({ ...{ sessions: w.s.store, proposals: { getWithMetadata: async () => ({ data: { id: PID, status: "weird-new-state", contentHash: HASH, createdAt: w.s.clock.ms }, etag: "1" }) }, audit: w.audit, env: w.env, authDeps: w.s.deps, now: () => w.s.clock.ms } });
  const o = await odd(postReq(totpAgo(w.s, 10), "/api/auth/step-up", { proposalId: PID }), ctx);
  assert.ok([409, 404].includes(o.status), `status ${o.status}`);
  assert.equal((await o.json()).stepUpToken, undefined);
});

test("W4 G3-1: GET console-switch returns {enabled, effective, envEnabled}; user refused; follows the T3-7 flag rule", async () => {
  const w = await world();
  const get = async (tok) => w.step(postReq(tok, "/api/auth/console-switch", undefined, { method: "GET" }), ctx);
  const first = await get(totpAgo(w.s, 900)); // no fresh code needed to read
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { enabled: true, effective: true, envEnabled: true });
  await w.step(postReq(totpAgo(w.s, 900), "/api/auth/console-switch", { enabled: false }), ctx);
  assert.deepEqual(await (await get(totpAgo(w.s, 900))).json(), { enabled: false, effective: false, envEnabled: true });
  await w.s.store.setJSON("console-enabled", { enabled: "yes" }); // malformed flag counts as off
  assert.equal((await (await get(totpAgo(w.s, 900))).json()).enabled, false);
  assert.equal((await get(w.s.token({ sub: USER, sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }))).status, 403);
  assert.equal((await get(null)).status, 401);
  const envOff = await world({ consoleOn: false });
  const r = await envOff.step(postReq(totpAgo(envOff.s, 900), "/api/auth/console-switch", undefined, { method: "GET" }), ctx);
  assert.deepEqual(await r.json(), { enabled: true, effective: false, envEnabled: false });
  const del = await w.step(postReq(totpAgo(w.s, 900), "/api/auth/console-switch", {}, { method: "DELETE" }), ctx);
  assert.equal(del.status, 405);
});

test("W4 G3-2: a full monthly cap (10 approvals this ET month) refuses step-up with 429 monthly_limit before minting; a disallowed path → 409 refused", async () => {
  const { capKey } = await import("../../../netlify/functions/_lib/approve-cap.mts");
  const w = await world();
  const ids = Array.from({ length: 10 }, (_, i) => `p_${String(i).padStart(20, "X")}`);
  await w.s.store.setJSON(capKey(w.s.clock.ms), { ids });
  const written = [];
  const origSet = w.s.store.setJSON.bind(w.s.store);
  w.s.store.setJSON = (k, ...rest) => { written.push(k); return origSet(k, ...rest); };
  const r = await w.step(postReq(totpAgo(w.s, 10), "/api/auth/step-up", { proposalId: PID }), ctx);
  assert.equal(r.status, 429);
  const b = await r.json();
  assert.equal(b.code, "monthly_limit");
  assert.equal(b.stepUpToken, undefined);
  assert.ok(!written.some((k) => String(k).startsWith("sessions/stepup/")), "no step-up token stored");
  assert.equal((await w.s.inner.getWithMetadata(SESSION_KEY(SID))).data.failedStepUps, 0, "cap refusal is not a TOTP failure");
  // a proposal already in this month's slots still gets its token (retry after a GitHub hiccup)
  await w.s.store.setJSON(capKey(w.s.clock.ms), { ids: [...ids.slice(0, 9), PID] });
  assert.equal((await w.step(postReq(totpAgo(w.s, 10), "/api/auth/step-up", { proposalId: PID }), ctx)).status, 200);
  assert.ok(written.some((k) => String(k).startsWith("sessions/stepup/")), "spy sees the token write when minting is allowed");
  // stored path no longer allow-listed → refused, no token
  await w.proposals.setJSON(`proposals/${PID}`, { id: PID, status: "pending", contentHash: HASH, createdAt: w.s.clock.ms, path: "netlify.toml" });
  const ref = await w.step(postReq(totpAgo(w.s, 10), "/api/auth/step-up", { proposalId: PID }), ctx);
  assert.equal(ref.status, 409);
  assert.equal((await ref.json()).code, "refused");
});

test("R5-1: GET console-switch skips getUser (still super_admin + aal2); POST keeps getUser", async () => {
  const w = await world();
  const userCalls = () => w.s.calls.filter((c) => c === "/auth/v1/user").length;
  const n0 = userCalls();
  const g = await w.step(postReq(totpAgo(w.s, 900), "/api/auth/console-switch", undefined, { method: "GET" }), ctx);
  assert.equal(g.status, 200);
  assert.equal(userCalls(), n0, "GET makes no getUser call");
  assert.equal((await w.step(postReq(w.s.token({ aal: "aal1", sessionId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }), "/api/auth/console-switch", undefined, { method: "GET" }), ctx)).status, 403, "aal1 refused");
  assert.equal((await w.step(postReq(w.s.token({ sub: USER, sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }), "/api/auth/console-switch", undefined, { method: "GET" }), ctx)).status, 403, "user refused");
  const n1 = userCalls();
  const p = await w.step(postReq(totpAgo(w.s, 900), "/api/auth/console-switch", { enabled: false }), ctx);
  assert.equal(p.status, 200);
  assert.equal(userCalls(), n1 + 1, "POST runs getUser");
  // a revoked Supabase session can still read the state (no getUser) but cannot switch
  w.s.state.supabase.revokedSessions.push(SID);
  assert.equal((await w.step(postReq(totpAgo(w.s, 900), "/api/auth/console-switch", { enabled: false }), ctx)).status, 401);
});

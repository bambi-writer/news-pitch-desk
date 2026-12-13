// Production diagnostic (2026-12-13): every refused request writes ONE warn line with fixed code words only, so the
// Netlify function log says why (e.g. {"at":"auth","route":"/api/me","status":401,"reason":"unknown_kid"}).
// Audit-safe: never the token, Authorization header, claims, sub, session id, email or IP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { requireAuth, authFailureResponse, authLogLine } from "../../../netlify/functions/_lib/supabase-auth.mts";
import { setup, request, refused, ORIGIN, ADMIN } from "./helpers.mjs";

async function captureWarn(fn) {
  const lines = [];
  const orig = console.warn;
  console.warn = (...a) => { lines.push(a.map(String).join(" ")); };
  try { await fn(); } finally { console.warn = orig; }
  return lines;
}
const SID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function assertSafe(line, token) {
  for (const bad of [token, token.split(".")[1], token.split(".")[2], ADMIN, SID, "Bearer", "@", "203.0.113"]) assert.ok(!line.includes(bad), `log leaked ${String(bad).slice(0, 12)}`);
}

test("diagnostic: each refusal logs {at, route, status, reason, need}; no token, sub, session id, email or IP", async () => {
  const s = setup();
  const cases = [
    { name: "unknown_kid", tok: s.token({ header: { kid: "not-a-real-kid" } }), status: 401 },
    { name: "wrong_iss", tok: s.token({ claims: { iss: "https://evil.supabase.co/auth/v1" } }), status: 401 },
    { name: "no_sign_in_time", tok: s.token({ amr: [{ method: "otp", timestamp: s.clock.sec }], sessionId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" }), status: 401 },
    { name: "expired", tok: s.token({ exp: s.clock.sec - 1 }), status: 401 },
  ];
  for (const c of cases) {
    let err;
    const lines = await captureWarn(async () => {
      err = await refused(() => requireAuth(request(c.tok, { url: `${ORIGIN}/api/me?email=owner@example.edu` }), { ip: "203.0.113.9" }, { need: "any", allowAal1: true, store: s.store, deps: s.deps }));
    });
    assert.equal(err.reason, c.name);
    assert.equal(lines.length, 1, `${c.name}: exactly one line`);
    const o = JSON.parse(lines[0]);
    assert.deepEqual(o, { at: "auth", route: "/api/me", status: c.status, reason: c.name, need: "any" });
    assertSafe(lines[0], c.tok);
  }
});

test("diagnostic: missing token and wrong role are logged too (403s keep their reason)", async () => {
  const s = setup();
  const l1 = await captureWarn(() => refused(() => requireAuth(request(null), {}, { need: "super_admin", store: s.store, deps: s.deps })));
  assert.deepEqual(JSON.parse(l1[0]), { at: "auth", route: "/api/stories", status: 401, reason: "missing_token", need: "super_admin" });
  const tok = s.token({ sub: "00000000-0000-4000-8000-000000000002", sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" });
  const l2 = await captureWarn(() => refused(() => requireAuth(request(tok), {}, { need: "super_admin", store: s.store, deps: s.deps })));
  assert.equal(JSON.parse(l2[0]).reason, "forbidden");
  assert.equal(JSON.parse(l2[0]).status, 403);
  assertSafe(l2[0], tok);
});

test("diagnostic: a raw error outside requireAuth logs only its class name; odd reason words become 'other'", async () => {
  const lines = await captureWarn(async () => {
    const r = authFailureResponse(new TypeError("secret eyJabc.def.ghi owner@example.edu"));
    assert.equal(r.status, 401);
  });
  assert.equal(lines.length, 1);
  assert.deepEqual(JSON.parse(lines[0]), { at: "auth", route: "?", status: 401, reason: "internal_error", error: "TypeError" });
  assert.ok(!lines[0].includes("eyJ") && !lines[0].includes("@"));
  assert.equal(authLogLine(null, 401, "Bearer eyJ.x.y").reason, "other");
  assert.equal(authLogLine(new Request("https://x.test/api/a%0Ab?t=eyJ.x.y"), 401, "malformed").route, "/api/a0Ab");
  assert.equal(authLogLine(null, 401, "malformed", "any", { name: "Error: has spaces" }).error, "unknown");
});

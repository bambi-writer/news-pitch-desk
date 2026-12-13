import { test } from "node:test";
import assert from "node:assert/strict";
import { newSessionId, sessionCookie, sessionState, newStepUp, checkStepUp } from "./session-cookie.mjs";

test("ids are 256-bit and unique", () => {
  const a = newSessionId(), b = newSessionId();
  assert.equal(Buffer.from(a, "base64url").length, 32);
  assert.notEqual(a, b);
});
test("cookie meets __Host- rules: Secure, Path=/, no Domain, HttpOnly, SameSite=Strict", () => {
  const c = sessionCookie("abc");
  assert.match(c, /^__Host-/);
  for (const attr of ["Secure", "HttpOnly", "SameSite=Strict", "Path=/"]) assert.ok(c.includes(attr), attr);
  assert.ok(!/Domain=/i.test(c));
});
test("idle 30 min and absolute 12 h are enforced server-side", () => {
  const t0 = Date.UTC(2026, 11, 10, 12);
  const s = { createdAt: t0, lastSeen: t0 };
  assert.equal(sessionState(s, t0 + 5 * 60e3), "valid");
  assert.equal(sessionState({ ...s, lastSeen: t0 + 20 * 60e3 }, t0 + 45 * 60e3), "valid");
  assert.equal(sessionState(s, t0 + 31 * 60e3), "expired");
  assert.equal(sessionState({ ...s, lastSeen: t0 + 13 * 3600e3 }, t0 + 13 * 3600e3), "expired");
  assert.equal(sessionState(null), "none");
});
test("step-up token is 256-bit, single-use, ≤5 min, bound to session + proposal + content hash", () => {
  const t0 = Date.UTC(2026, 11, 13, 12);
  const bind = { sessionId: "s1", proposalId: "p1", contentHash: "h1" };
  const rec = newStepUp(bind, t0);
  assert.equal(Buffer.from(rec.token, "base64url").length, 32);
  const req = { token: rec.token, ...bind };
  assert.equal(checkStepUp(rec, req, t0 + 60e3), "ok");
  assert.equal(checkStepUp(rec, req, t0 + 5 * 60e3 + 1), "expired");
  assert.equal(checkStepUp({ ...rec, used: true }, req, t0), "invalid");
  assert.equal(checkStepUp(rec, { ...req, proposalId: "p2" }, t0), "invalid");
  assert.equal(checkStepUp(rec, { ...req, contentHash: "other" }, t0), "invalid");
  assert.equal(checkStepUp(rec, { ...req, sessionId: "s2" }, t0), "invalid");
  assert.equal(checkStepUp(rec, { ...req, token: newSessionId() }, t0), "invalid");
});

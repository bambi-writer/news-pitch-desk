import { test } from "node:test";
import assert from "node:assert/strict";
import { newSessionId, sessionCookie, sessionState } from "./session-cookie.mjs";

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
test("idle, absolute and fresh-for-Approve windows", () => {
  const t0 = Date.UTC(2026, 11, 10, 12);
  const s = { createdAt: t0, lastSeen: t0, authAt: t0 };
  assert.equal(sessionState(s, t0 + 5 * 60e3), "fresh");
  assert.equal(sessionState({ ...s, lastSeen: t0 + 20 * 60e3 }, t0 + 25 * 60e3), "valid");
  assert.equal(sessionState(s, t0 + 31 * 60e3), "expired");
  assert.equal(sessionState({ ...s, lastSeen: t0 + 13 * 3600e3 }, t0 + 13 * 3600e3), "expired");
});

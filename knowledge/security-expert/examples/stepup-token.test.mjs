import { test } from "node:test";
import assert from "node:assert/strict";
import { newStepUp, checkStepUp } from "./stepup-token.mjs";

test("token is 256-bit, single-use, <=5 min, bound to user + session + proposal + content hash", () => {
  const t0 = Date.UTC(2026, 11, 13, 12);
  const bind = { userId: "u1", sessionId: "s1", proposalId: "p1", contentHash: "h1" };
  const rec = newStepUp(bind, t0);
  assert.equal(Buffer.from(rec.token, "base64url").length, 32);
  const req = { token: rec.token, ...bind };
  assert.equal(checkStepUp(rec, req, t0 + 60e3), "ok");
  assert.equal(checkStepUp(rec, req, t0 + 5 * 60e3 + 1), "expired");
  assert.equal(checkStepUp({ ...rec, used: true }, req, t0), "invalid");
  for (const k of ["userId", "sessionId", "proposalId", "contentHash"]) assert.equal(checkStepUp(rec, { ...req, [k]: "other" }, t0), "invalid", k);
  assert.equal(checkStepUp(rec, { ...req, token: "x" }, t0), "invalid");
  assert.equal(checkStepUp(null, req, t0), "invalid");
});

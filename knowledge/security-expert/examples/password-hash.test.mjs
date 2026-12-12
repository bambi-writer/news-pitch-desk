import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword, OWASP_MIN } from "./password-hash.mjs";

const stored = hashPassword("correct horse battery staple 🐎");

test("stored format records algorithm and OWASP-minimum params", () => {
  assert.match(stored, /^scrypt\$131072\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
});
test("right password verifies, including Unicode", () => {
  assert.deepEqual(verifyPassword("correct horse battery staple 🐎", stored), { ok: true });
});
test("wrong password fails", () => {
  assert.equal(verifyPassword("correct horse battery staple", stored).ok, false);
});
test("two hashes of the same password differ (unique salt)", () => {
  assert.notEqual(hashPassword("same"), hashPassword("same"));
});
test("hashes made with Node's weak default cost are rejected", () => {
  const weak = hashPassword("pw", { N: 16384, r: 8, p: 1 });
  assert.deepEqual(verifyPassword("pw", weak), { ok: false, reason: "weak-params" });
  assert.equal(OWASP_MIN.N, 2 ** 17);
});
test("garbage input is rejected, not thrown", () => {
  assert.deepEqual(verifyPassword("pw", "sha256$abc"), { ok: false, reason: "bad-format" });
});

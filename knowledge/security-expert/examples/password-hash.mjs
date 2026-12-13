// HISTORICAL (superseded 2026-12-13 by docs/11-supabase-auth.md): old single-password login design. Kept for reference only; do not copy. Current: fetch-metadata.mjs and stepup-token.mjs.
// Owner password hashing with Node's built-in scrypt at OWASP minimums.
// Format: scrypt$N$r$p$saltB64$hashB64. No dependencies.
import { scryptSync, randomBytes, timingSafeEqual } from "node:crypto";

export const OWASP_MIN = { N: 2 ** 17, r: 8, p: 1 }; // 128 MiB, per OWASP Password Storage cheat sheet
const KEYLEN = 32;
const maxmemFor = ({ N, r }) => 128 * N * r + 32 * 1024 * 1024; // Node's default maxmem (32 MiB) is too small

export function hashPassword(password, params = OWASP_MIN) {
  const salt = randomBytes(16);
  const hash = scryptSync(password.normalize("NFC"), salt, KEYLEN, { ...params, maxmem: maxmemFor(params) });
  return ["scrypt", params.N, params.r, params.p, salt.toString("base64"), hash.toString("base64")].join("$");
}

export function verifyPassword(password, stored, { minimum = OWASP_MIN } = {}) {
  const parts = String(stored).split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return { ok: false, reason: "bad-format" };
  const [N, r, p] = parts.slice(1, 4).map(Number);
  if (N < minimum.N || r < minimum.r || p < minimum.p) return { ok: false, reason: "weak-params" };
  const salt = Buffer.from(parts[4], "base64");
  const expected = Buffer.from(parts[5], "base64");
  const actual = scryptSync(String(password).normalize("NFC"), salt, expected.length, { N, r, p, maxmem: maxmemFor({ N, r }) });
  return { ok: actual.length === expected.length && timingSafeEqual(actual, expected) };
}

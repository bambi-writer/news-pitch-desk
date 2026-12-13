import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

// The README env table must match the variable names the code reads (Free plan: UI-set variables only).
const root = new URL("../../../", import.meta.url).pathname;
const readme = readFileSync(path.join(root, "README.md"), "utf8");
const section = readme.split("### Environment variables")[1].split("## Rollback")[0];
const documented = new Set([...section.matchAll(/^\|\s*`([A-Z][A-Z0-9_]+)`\s*\|/gm)].map((m) => m[1]));

// Names that only select dev mock mode / are set by Netlify itself, not by the owner.
const PLATFORM = new Set(["NETLIFY_DEV", "CONTEXT", "NPD_LOCAL_MOCKS", "MOCK_UPSTREAM_BASE", "NAME"]);
const OPTIONAL_UNUSED = new Set(["OPENALEX_API_KEY"]); // unused in v1

function* walk(dir) {
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) yield* walk(p); else if (/\.(m?ts|m?js)$/.test(p) && !p.endsWith("agents.generated.json")) yield p;
  }
}
const read = new Set();
for (const f of walk(path.join(root, "netlify/functions"))) {
  const t = readFileSync(f, "utf8");
  for (const m of t.matchAll(/(?:process\.env\.|Netlify\.env\.get\(\s*["'])([A-Z][A-Z0-9_]+)/g)) read.add(m[1]);
  for (const m of t.matchAll(/\benv(?:\.|\[\s*["'])([A-Z][A-Z0-9_]{3,})/g)) read.add(m[1]);
}
for (const n of PLATFORM) read.delete(n);

test("every variable the Functions read is in the README table", () => {
  const missing = [...read].filter((n) => !documented.has(n));
  assert.deepEqual(missing, [], "add to README env table");
});

test("every README variable is read by code (or is the documented optional one)", () => {
  const unused = [...documented].filter((n) => !read.has(n) && !OPTIONAL_UNUSED.has(n));
  assert.deepEqual(unused, [], "documented but never read: remove or wire up (final gate; may be pending Wave 2 functions)");
});

test("README never lists dropped or forbidden variables as settable", () => {
  for (const bad of ["APP_PASSWORD_HASH", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY"]) assert.ok(!documented.has(bad));
  assert.ok(documented.has("SESSION_SECRET") && documented.has("CONSOLE_ENABLED"));
});

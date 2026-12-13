import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseEnvFile } from "../../../scripts/parse-env.mjs";

// B14: tests/mocks/dev.env holds fake values only.
const env = parseEnvFile(readFileSync(new URL("../../mocks/dev.env", import.meta.url), "utf8"));
// Structural, non-secret values that cannot carry "test": URLs, booleans, flags, example.edu addresses.
const STRUCTURAL = new Set(["GITHUB_BRANCH", "CONSOLE_ENABLED", "NPD_LOCAL_MOCKS", "MOCK_UPSTREAM_BASE", "SUPABASE_URL", "ALERT_EMAIL_TO", "ALERT_EMAIL_FROM"]);

test("every secret-like dev.env value contains 'test' or 'not-real'", () => {
  for (const [k, v] of Object.entries(env)) {
    if (STRUCTURAL.has(k)) continue;
    assert.ok(/test|not-real/.test(v), `${k} must look fake`);
  }
});

test("structural values are placeholders only", () => {
  assert.equal(env.GITHUB_REPO, "test-owner/test-repo");
  assert.match(env.ALERT_EMAIL_TO, /@example\.edu$/);
  assert.match(env.ALERT_EMAIL_FROM, /@example\.edu$/);
  assert.equal(env.SUPABASE_URL, "https://localmockref000000000.supabase.co");
  assert.match(env.MOCK_UPSTREAM_BASE, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(env.NPD_LOCAL_MOCKS, "1");
  assert.equal(env.FRED_API_KEY, "test-key-not-real");
  assert.ok(env.SESSION_SECRET.length >= 32);
});

test("dev.env has no real-key shapes and no service role key", () => {
  const text = readFileSync(new URL("../../mocks/dev.env", import.meta.url), "utf8");
  assert.ok(!/sk-ant-|ghp_|github_pat_|sb_secret_|service_role|BEGIN/.test(text));
  assert.ok(!("SUPABASE_SERVICE_ROLE_KEY" in env) && !("APP_PASSWORD_HASH" in env));
});

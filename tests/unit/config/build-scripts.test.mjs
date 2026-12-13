import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkSupabaseUrl, tomlConnectOrigin } from "../../../scripts/check-build-env.mjs";
import { scanDir } from "../../../scripts/scan-public.mjs";

const toml = readFileSync(new URL("../../../netlify.toml", import.meta.url), "utf8");
const origin = tomlConnectOrigin(toml);

test("B7: SUPABASE_URL env must match the toml connect-src origin", () => {
  assert.match(origin, /^https:\/\/.+\.supabase\.co$/);
  assert.equal(checkSupabaseUrl({ SUPABASE_URL: origin }, toml).ok, true);
  assert.equal(checkSupabaseUrl({ SUPABASE_URL: origin + "/" }, toml).ok, true);
  assert.equal(checkSupabaseUrl({ SUPABASE_URL: "https://other.supabase.co" }, toml).ok, false);
  assert.equal(checkSupabaseUrl({ SUPABASE_URL: "http://localmockref000000000.supabase.co" }, toml).ok, false);
  assert.equal(checkSupabaseUrl({ SUPABASE_URL: "nope" }, toml).ok, false);
  const unset = checkSupabaseUrl({}, toml);
  assert.ok(unset.ok && unset.warn);
});

test("B7: post-build scan finds secret patterns and secret env values, and stays quiet otherwise", () => {
  const d = mkdtempSync(path.join(tmpdir(), "npd-scan-"));
  mkdirSync(path.join(d, "x"));
  writeFileSync(path.join(d, "ok.js"), "const url='https://abc.supabase.co'; // sb_publishable_ok");
  assert.deepEqual(scanDir(d, {}), []);
  writeFileSync(path.join(d, "x", "bad.js"), "k='sk-ant-api03-xyz'; r='service_role'");
  writeFileSync(path.join(d, "val.txt"), "token=abcdefgh12345678");
  const hits = scanDir(d, { GITHUB_TOKEN: "abcdefgh12345678" });
  const whats = hits.map((h) => h.what);
  assert.ok(whats.includes("sk-ant-") && whats.includes("service_role") && whats.includes("value of GITHUB_TOKEN"));
  assert.ok(!JSON.stringify(hits).includes("abcdefgh12345678"), "values are never reported");
});

test("package.json: build order and pinned versions", () => {
  const pkg = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8"));
  const b = pkg.scripts.build;
  const order = ["check-build-env", "build-agents", "build-pages", "bundle", "scan-public"].map((n) => b.indexOf(n));
  assert.ok(order.every((i) => i >= 0) && [...order].sort((a, c) => a - c).join() === order.join());
  for (const v of Object.values({ ...pkg.dependencies, ...pkg.devDependencies })) assert.match(v, /^\d+\.\d+\.\d+$/);
  assert.ok(!/printenv|\benv\b|set -x/.test(b));
});

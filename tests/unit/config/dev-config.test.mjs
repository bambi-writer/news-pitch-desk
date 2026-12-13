import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, lstatSync, readFileSync as rf, rmSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { shadowToml, makeShadowSite, PROD_HOST, MOCK_HOST } from "../../../scripts/dev-config.mjs";
import { SUPABASE_URL_PRODUCTION, SUPABASE_URL_PLACEHOLDER } from "../../../netlify/functions/_lib/site.mts";

const toml = readFileSync(new URL("../../../netlify.toml", import.meta.url), "utf8");

test("constants agree with site.mts", () => {
  assert.equal(PROD_HOST, SUPABASE_URL_PRODUCTION);
  assert.equal(MOCK_HOST, SUPABASE_URL_PLACEHOLDER);
});

test("shadow toml differs from netlify.toml only by the CSP host", () => {
  const out = shadowToml(toml);
  assert.ok(out.includes(MOCK_HOST) && !out.includes(PROD_HOST));
  assert.equal(out.replace(MOCK_HOST, PROD_HOST), toml);
});

test("shadow toml refuses to run if the host is missing or repeated", () => {
  assert.throws(() => shadowToml("nothing here"));
  assert.throws(() => shadowToml(PROD_HOST + " " + PROD_HOST));
});

test("shadow site: symlinks to the repo, own netlify.toml, real file untouched", () => {
  const root = mkdtempSync(path.join(tmpdir(), "npd-shadow-"));
  mkdirSync(path.join(root, "public")); mkdirSync(path.join(root, "node_modules")); mkdirSync(path.join(root, ".git"));
  writeFileSync(path.join(root, "netlify.toml"), toml);
  const dir = makeShadowSite(root);
  assert.ok(lstatSync(path.join(dir, "public")).isSymbolicLink());
  assert.ok(lstatSync(path.join(dir, "node_modules")).isSymbolicLink());
  assert.throws(() => lstatSync(path.join(dir, ".git")));
  assert.ok(rf(path.join(dir, "netlify.toml"), "utf8").includes(MOCK_HOST));
  assert.equal(rf(path.join(root, "netlify.toml"), "utf8"), toml);
  rmSync(root, { recursive: true, force: true });
});

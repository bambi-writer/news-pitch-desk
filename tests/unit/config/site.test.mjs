import { test } from "node:test";
import assert from "node:assert/strict";
import { isLocalDev, allowedOrigin, upstreamBase, PRODUCTION_ORIGIN, ConfigError } from "../../../netlify/functions/_lib/site.mts";
import { openStore, STORE_NAMES } from "../../../netlify/functions/_lib/stores.mts";

const dev = { NPD_LOCAL_MOCKS: "1", NETLIFY_DEV: "true", MOCK_UPSTREAM_BASE: "http://127.0.0.1:9999" };
const names = ["supabase", "anthropic", "github", "gdelt", "fred", "resend", "articles"];

test("all three dev conditions: mocks used", () => {
  assert.equal(isLocalDev(dev), true);
  for (const n of names) assert.equal(upstreamBase(n, dev), `http://127.0.0.1:9999/${n}`);
  assert.equal(allowedOrigin(dev), "http://localhost:8888");
  assert.equal(isLocalDev({ ...dev, MOCK_UPSTREAM_BASE: "http://localhost:9999/" }), true);
});

test("any missing or bad condition fails closed to real URLs", () => {
  const bad = [
    { ...dev, NPD_LOCAL_MOCKS: undefined },
    { ...dev, NPD_LOCAL_MOCKS: "true" },
    { ...dev, NETLIFY_DEV: undefined },
    { ...dev, NETLIFY_DEV: "false" },
    { ...dev, MOCK_UPSTREAM_BASE: undefined },
    { ...dev, MOCK_UPSTREAM_BASE: "https://127.0.0.1:9999" },
    { ...dev, MOCK_UPSTREAM_BASE: "http://evil.example.com" },
    { ...dev, MOCK_UPSTREAM_BASE: "http://127.0.0.1.evil.com" },
    { ...dev, MOCK_UPSTREAM_BASE: "http://user:pw@127.0.0.1:9999" },
    { ...dev, MOCK_UPSTREAM_BASE: "not a url" },
    {},
  ];
  for (const env of bad) {
    assert.equal(isLocalDev(env), false, JSON.stringify(env));
    assert.equal(upstreamBase("github", env), "https://api.github.com");
    assert.equal(upstreamBase("anthropic", env), "https://api.anthropic.com");
    assert.equal(allowedOrigin(env), PRODUCTION_ORIGIN);
  }
});

test("real bases and supabase from env", () => {
  assert.equal(upstreamBase("gdelt", {}), "https://api.gdeltproject.org");
  assert.equal(upstreamBase("fred", {}), "https://api.stlouisfed.org");
  assert.equal(upstreamBase("resend", {}), "https://api.resend.com");
  assert.equal(upstreamBase("articles", {}), "");
  assert.equal(upstreamBase("supabase", { SUPABASE_URL: "https://abc.supabase.co/" }), "https://abc.supabase.co");
  assert.throws(() => upstreamBase("nope", {}));
});

test("B16: a deployed CONTEXT fails closed even with all dev variables set", () => {
  for (const CONTEXT of ["production", "deploy-preview", "branch-deploy", "", "Dev"]) {
    const env = { ...dev, CONTEXT };
    assert.equal(isLocalDev(env), false, CONTEXT);
    assert.equal(upstreamBase("github", env), "https://api.github.com");
    assert.equal(allowedOrigin(env), PRODUCTION_ORIGIN);
  }
  assert.equal(isLocalDev({ ...dev, CONTEXT: "dev" }), true);
});

test("B16: Netlify.context deploy context also fails closed", () => {
  globalThis.Netlify = { context: { deploy: { context: "production" } } };
  try { assert.equal(isLocalDev(dev), false); } finally { delete globalThis.Netlify; }
  globalThis.Netlify = { context: { deploy: { context: "" } } }; // what `netlify dev` really reports
  try { assert.equal(isLocalDev(dev), true); } finally { delete globalThis.Netlify; }
  globalThis.Netlify = { context: { deploy: { context: "dev" } } };
  try { assert.equal(isLocalDev(dev), true); } finally { delete globalThis.Netlify; }
});

test("B16: outside local dev, SUPABASE_URL must be set and https (ConfigError names the variable only)", () => {
  for (const bad of [undefined, "", "not a url", "http://abc.supabase.co", "https://u:p@abc.supabase.co"]) {
    assert.throws(() => upstreamBase("supabase", { SUPABASE_URL: bad }), (e) => e instanceof ConfigError && e.varName === "SUPABASE_URL" && !String(e.message).includes("u:p"));
  }
  assert.equal(upstreamBase("supabase", { SUPABASE_URL: "https://abc.supabase.co" }), "https://abc.supabase.co");
  // local dev still reaches the mock without SUPABASE_URL
  assert.equal(upstreamBase("supabase", dev), "http://127.0.0.1:9999/supabase");
});

test("stores: strong reads where doc 05 says so", () => {
  const calls = [];
  const gs = (o) => (calls.push(o), o);
  openStore(gs, "proposals"); openStore(gs, "stories");
  assert.equal(calls[0].consistency, "strong");
  assert.equal(calls[1].consistency, undefined);
  assert.throws(() => openStore(gs, "nope"));
  assert.ok(STORE_NAMES.includes("audit"));
  assert.ok(!STORE_NAMES.includes("push"));
});

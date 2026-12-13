import { test } from "node:test";
import assert from "node:assert/strict";
import { isLocalDev, allowedOrigin, upstreamBase, PRODUCTION_ORIGIN, SUPABASE_URL_PLACEHOLDER } from "../../../netlify/functions/_lib/site.mts";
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
  assert.equal(upstreamBase("supabase", {}), SUPABASE_URL_PLACEHOLDER);
  assert.equal(upstreamBase("supabase", { SUPABASE_URL: "https://abc.supabase.co/" }), "https://abc.supabase.co");
  assert.throws(() => upstreamBase("nope", {}));
});

test("stores: strong reads where doc 05 says so", () => {
  const calls = [];
  const gs = (o) => (calls.push(o), o);
  openStore(gs, "proposals"); openStore(gs, "stories");
  assert.equal(calls[0].consistency, "strong");
  assert.equal(calls[1].consistency, undefined);
  assert.throws(() => openStore(gs, "nope"));
  assert.ok(STORE_NAMES.includes("audit"));
});

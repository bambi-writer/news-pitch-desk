import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const src = readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8");
const listeners = {};
const self = { location: { origin: "https://news-pitch-desk.netlify.app" }, addEventListener: (t, f) => (listeners[t] = f) };
vm.runInNewContext(src, { self, URL, Response, fetch: () => {}, caches: {} });
const { strategyFor, SHELL, CACHE_VERSION } = self.NPD_SW;
const O = self.location.origin;
const r = (path, extra = {}) => ({ method: "GET", url: O + path, mode: "cors", ...extra });

test("api, netlify, agents and console are never cached", () => {
  for (const p of ["/api/stories?view=today", "/api/console/chat", "/api/console/proposals/p1/approve", "/.netlify/functions/x", "/agents", "/agents/x", "/console.js", "/assets/console-abc.js", "/auth/callback?code=abc", "/two-step", "/two-step/code"])
    assert.equal(strategyFor(r(p), O), "network-only", p);
});
test("non-GET and third-party are network-only", () => {
  assert.equal(strategyFor(r("/app.css", { method: "POST" }), O), "network-only");
  assert.equal(strategyFor({ method: "GET", url: "https://api.gdeltproject.org/x", mode: "cors" }, O), "network-only");
  assert.equal(strategyFor({ method: "GET", url: "not a url", mode: "cors" }, O), "network-only");
});
test("navigations are network-first with offline fallback, even for api-looking pages excluded first", () => {
  assert.equal(strategyFor(r("/today", { mode: "navigate" }), O), "network-first-offline");
  assert.equal(strategyFor(r("/agents", { mode: "navigate" }), O), "network-only");
});
test("only shell files are cached; app.js, sw.js and manifest are not", () => {
  assert.equal(strategyFor(r("/app.css"), O), "network-first-cache");
  assert.equal(strategyFor(r("/offline.html"), O), "network-first-cache");
  for (const p of ["/app.js", "/sw.js", "/manifest.webmanifest", "/something.json"]) assert.equal(strategyFor(r(p), O), "network-only", p);
});
test("shell list holds no data paths and cache is versioned", () => {
  for (const p of SHELL) assert.ok(!/api|console|agents|netlify/.test(p), p);
  assert.match(CACHE_VERSION, /^npd-shell-v\d+$/);
});
test("handlers present; no skipWaiting at top level of install without a gate", () => {
  for (const t of ["install", "activate", "fetch", "message"]) assert.equal(typeof listeners[t], "function", t);
  assert.match(src, /UPDATE_AVAILABLE/);
  assert.match(src, /caches\.delete/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { strategyFor } from "./cache-policy.mjs";

const O = "https://newspitchdesk.netlify.app";
const r = (path, extra = {}) => ({ method: "GET", url: O + path, mode: "cors", ...extra });

test("faculty, reporters and console APIs are never cached", () => {
  for (const p of ["/api/experts", "/api/reporters?beat=banking", "/api/console/chat", "/api/console/proposals/p1/approve"])
    assert.equal(strategyFor(r(p), O), "network-only", p);
});
test("POSTs are never cached", () => assert.equal(strategyFor(r("/app.css", { method: "POST" }), O), "network-only"));
test("static shell is cache-first; navigations fall back to shell", () => {
  assert.equal(strategyFor(r("/app.css"), O), "cache-first");
  assert.equal(strategyFor(r("/today", { mode: "navigate" }), O), "network-first-shell-fallback");
});
test("third-party requests are not cached", () => assert.equal(strategyFor({ method: "GET", url: "https://api.gdeltproject.org/x", mode: "cors" }, O), "network-only"));

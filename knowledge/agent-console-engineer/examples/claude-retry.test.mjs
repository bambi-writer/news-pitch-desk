import { test } from "node:test";
import assert from "node:assert/strict";
import { retryDecision } from "./claude-retry.mjs";

test("429 with retry-after waits that long", () => {
  assert.deepEqual(retryDecision({ status: 429, headers: { "Retry-After": "3" } }), { retry: true, waitMs: 3000, ownerMessage: null });
});
test("429 without retry-after is never retry-looped", () => {
  const d = retryDecision({ status: 429, headers: {} });
  assert.equal(d.retry, false);
  assert.match(d.ownerMessage, /busy/);
});
test("400 own spend cap ($10/month) is not retried and shows the owner's wording", () => {
  const d = retryDecision({ status: 400, errorType: "invalid_request_error", message: "You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC." });
  assert.deepEqual(d, { retry: false, waitMs: 0, ownerMessage: "AI paused: monthly limit reached" });
  for (let attempt = 1; attempt <= 3; attempt++) assert.equal(retryDecision({ status: 400, message: "You have reached your specified API usage limits" }, { attempt, maxAttempts: 5 }).retry, false);
});
test("529 overloaded backs off exponentially from 0.5 s", () => {
  assert.equal(retryDecision({ status: 529 }, { attempt: 1, maxAttempts: 3 }).waitMs, 500);
  assert.equal(retryDecision({ status: 529 }, { attempt: 2, maxAttempts: 3 }).waitMs, 1000);
});
test("x-should-retry false is obeyed", () => {
  assert.equal(retryDecision({ status: 500, headers: { "x-should-retry": "false" } }).retry, false);
});
test("never waits past the function's time budget", () => {
  assert.equal(retryDecision({ status: 429, headers: { "retry-after": "30" } }, { msLeft: 20_000 }).retry, false);
});
test("ordinary 400 bad request is not retried", () => {
  assert.equal(retryDecision({ status: 400, errorType: "invalid_request_error", message: "bad" }).retry, false);
});
test("gives up after max attempts", () => {
  assert.equal(retryDecision({ status: 529 }, { attempt: 2, maxAttempts: 2 }).retry, false);
});

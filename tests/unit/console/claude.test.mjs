// claude.mts: CAP-1, CAP-4..CAP-7 (spend cap 400 never retried), retry rule, budget wiring, streaming, model
// allow-list, dev guard. Claude is a fake fetch; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import { callClaude, retryDecision, trimHistory, AiPausedError, ClaudeError, MAX_TOKENS_CAP } from "../../../netlify/functions/_lib/claude.mts";
import { budgetStatus, reserveBudget, aiPausedGate, AI_PAUSED_PROBE_MS } from "../../../netlify/functions/_lib/budget.mts";

const ENV = { ANTHROPIC_API_KEY: "test-key-not-real" };
const T = Date.parse("2026-12-13T15:00:00Z");
const fixture = readFileSync(new URL("../../../knowledge/agent-console-engineer/examples/fixtures/stream.sse", import.meta.url), "utf8");
const ok = (text = "hi", usage = { input_tokens: 100, output_tokens: 10 }) => new Response(JSON.stringify({ content: [{ type: "text", text }], stop_reason: "end_turn", usage }), { status: 200, headers: { "request-id": "req_1" } });
const err = (status, type, message, headers = {}) => new Response(JSON.stringify({ type: "error", error: { type, message } }), { status, headers });
const CAP_MSG = "You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.";
function deps(replies, extra = {}) {
  const calls = [];
  const logs = [];
  return { calls, logs, d: { env: ENV, now: () => T, sleep: async () => {}, log: (o) => logs.push(o), fetchImpl: async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); const r = replies[Math.min(calls.length - 1, replies.length - 1)]; return typeof r === "function" ? r() : r.clone(); }, ...extra } };
}
const base = (store, o = {}) => ({ model: "sonnet", system: "sys", messages: [{ role: "user", content: "hello" }], maxTokens: 500, purpose: "chat", store, ...o });

test("happy path: one POST with key, version, model ID, max_tokens; budget settled to the real cost", async () => {
  const store = fakeStore();
  const { calls, d } = deps([ok()]);
  const r = await callClaude(base(store), d);
  assert.equal(r.content[0].text, "hi");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.anthropic.com/v1/messages");
  assert.equal(calls[0].init.headers["x-api-key"], "test-key-not-real");
  assert.equal(calls[0].init.headers["anthropic-version"], "2023-06-01");
  assert.equal(calls[0].body.model, "claude-sonnet-5-5");
  assert.equal(calls[0].body.max_tokens, 500);
  assert.equal((await budgetStatus(store, T)).spentMicros, 100 * 2 + 10 * 10);
});
test("CAP-1: the $10 spend-cap 400 is never retried; AiPausedError (name for Jade's ingest) with the owner's wording", async () => {
  const store = fakeStore();
  const { calls, logs, d } = deps([err(400, "invalid_request_error", CAP_MSG)]);
  await assert.rejects(callClaude(base(store), d), (e) => e instanceof AiPausedError && e.name === "AiPausedError" && e.reason === "monthly-cap" && e.ownerMessage === "AI paused: monthly limit reached");
  assert.equal(calls.length, 1);
  assert.equal((await budgetStatus(store, T)).spentMicros, 0, "reservation released");
  assert.ok(!JSON.stringify(logs).includes("hello") && !JSON.stringify(logs).includes("test-key"), "no prompt or key in logs");
});
test("CAP-7: after the cap is seen, the next call makes no request until the hourly probe", async () => {
  const store = fakeStore();
  await assert.rejects(callClaude(base(store), deps([err(400, "invalid_request_error", CAP_MSG)]).d), AiPausedError);
  const second = deps([ok()]);
  await assert.rejects(callClaude(base(store), second.d), AiPausedError);
  assert.equal(second.calls.length, 0);
  const probe = deps([ok()], { now: () => T + AI_PAUSED_PROBE_MS + 1 });
  await callClaude(base(store), probe.d);
  assert.equal(probe.calls.length, 1);
  assert.deepEqual(await aiPausedGate(store, T + AI_PAUSED_PROBE_MS + 2), { allowed: true, probe: false }, "success cleared the flag");
});
test("daily budget used up: AiPausedError reason daily-budget, no request", async () => {
  const store = fakeStore();
  await reserveBudget(store, 1_499_990, { now: T });
  const { calls, d } = deps([ok()]);
  await assert.rejects(callClaude(base(store), d), (e) => e.name === "AiPausedError" && e.reason === "daily-budget");
  assert.equal(calls.length, 0);
});
test("CAP-4: an ordinary 400 is not retried and says 'Something went wrong'", async () => {
  const { calls, d } = deps([err(400, "invalid_request_error", "messages: bad")]);
  await assert.rejects(callClaude(base(fakeStore()), d), (e) => e instanceof ClaudeError && !(e instanceof AiPausedError) && /Something went wrong/.test(e.ownerMessage));
  assert.equal(calls.length, 1);
});
test("CAP-5: 429 with retry-after retries once; CAP-6: without retry-after no retry", async () => {
  const a = deps([err(429, "rate_limit_error", "x", { "retry-after": "3" }), ok()]);
  assert.equal((await callClaude(base(fakeStore()), a.d)).content[0].text, "hi");
  assert.equal(a.calls.length, 2);
  const b = deps([err(429, "rate_limit_error", "x")]);
  await assert.rejects(callClaude(base(fakeStore()), b.d), /busy/);
  assert.equal(b.calls.length, 1);
});
test("529 overloaded: at most 2 attempts in total", async () => {
  const { calls, d } = deps([err(529, "overloaded_error", "o")]);
  await assert.rejects(callClaude(base(fakeStore()), d), (e) => /busy/.test(e.ownerMessage));
  assert.equal(calls.length, 2);
});
test("retryDecision table (port of the knowledge example)", () => {
  assert.deepEqual(retryDecision({ status: 429, headers: { "Retry-After": "3" } }), { retry: true, waitMs: 3000, ownerMessage: null });
  assert.equal(retryDecision({ status: 500, headers: { "x-should-retry": "false" } }).retry, false);
  assert.equal(retryDecision({ status: 429, headers: { "retry-after": "30" } }, { msLeft: 20_000 }).retry, false);
  assert.equal(retryDecision({ status: 529 }, { attempt: 2 }).retry, false);
  for (let attempt = 1; attempt <= 3; attempt++) assert.equal(retryDecision({ status: 400, message: CAP_MSG }, { attempt, maxAttempts: 5 }).retry, false);
});
test("streaming: text arrives through onText; tool input parsed; usage settled", async () => {
  const store = fakeStore();
  const seen = [];
  const { calls, d } = deps([() => new Response(fixture, { status: 200 })]);
  const r = await callClaude(base(store, { stream: true, onText: (t) => seen.push(t), tools: [{ name: "x" }] }), d);
  assert.equal(calls[0].body.stream, true);
  assert.equal(seen.join(""), "Port volumes are a strong hook.");
  assert.equal(r.stopReason, "tool_use");
  assert.deepEqual(r.content[1].input, { beat: "ports" });
  assert.equal((await budgetStatus(store, T)).spentMicros, 25 * 2 + 42 * 10);
});
test("streaming: a mid-stream error is never returned as an answer and never retried", async () => {
  const partial = fixture.split("event: content_block_stop")[0] + 'event: error\ndata: {"type":"error","error":{"type":"overloaded_error"}}\n\n';
  const { calls, d } = deps([() => new Response(partial, { status: 200 })]);
  await assert.rejects(callClaude(base(fakeStore(), { stream: true }), d), (e) => e.code === "busy");
  assert.equal(calls.length, 1);
});
test("model allow-list: fable and unknown IDs refused before any request; opus allowed", async () => {
  for (const model of ["fable", "claude-fable-5-2", "gpt-4", ""]) {
    const { calls, d } = deps([ok()]);
    await assert.rejects(callClaude(base(fakeStore(), { model }), d), (e) => e.code === "model-not-allowed");
    assert.equal(calls.length, 0);
  }
  const { calls, d } = deps([ok()]);
  await callClaude(base(fakeStore(), { model: "claude-opus-5-5" }), d);
  assert.equal(calls[0].body.model, "claude-opus-5-5");
});
test("max_tokens is required and clamped to the purpose cap; store is required", async () => {
  const { calls, d } = deps([ok()]);
  await callClaude(base(fakeStore(), { maxTokens: 99_999, purpose: "pitch" }), d);
  assert.equal(calls[0].body.max_tokens, MAX_TOKENS_CAP.pitch);
  await assert.rejects(callClaude(base(fakeStore(), { maxTokens: 0 }), d), /bad-max-tokens/);
  await assert.rejects(callClaude(base(undefined), d), /no-budget-store/);
});
test("system prompt can be marked for prompt caching", async () => {
  const { calls, d } = deps([ok()]);
  await callClaude(base(fakeStore(), { cacheSystem: true }), d);
  assert.deepEqual(calls[0].body.system, [{ type: "text", text: "sys", cache_control: { type: "ephemeral" } }]);
});
test("dev without mocks never calls the real API; dev with mocks calls the mock base; missing key refuses", async () => {
  const a = deps([ok()], { env: { ...ENV, NETLIFY_DEV: "true" } });
  await assert.rejects(callClaude(base(fakeStore()), a.d), /dev-without-mocks/);
  assert.equal(a.calls.length, 0);
  const b = deps([ok()], { env: { ...ENV, NETLIFY_DEV: "true", NPD_LOCAL_MOCKS: "1", MOCK_UPSTREAM_BASE: "http://127.0.0.1:9999" } });
  await callClaude(base(fakeStore()), b.d);
  assert.equal(b.calls[0].url, "http://127.0.0.1:9999/anthropic/v1/messages");
  await assert.rejects(callClaude(base(fakeStore()), deps([ok()], { env: {} }).d), /not-configured/);
});
test("trimHistory: last 20, starts on a plain user turn, never an orphan tool_result", () => {
  const msgs = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}` }));
  const t = trimHistory(msgs);
  assert.ok(t.length <= 20 && t[0].role === "user");
  const withTool = [{ role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: "r" }] }, { role: "assistant", content: "a" }, { role: "user", content: "q" }];
  assert.deepEqual(trimHistory(withTool), [{ role: "user", content: "q" }]);
  assert.equal(trimHistory([{ role: "user", content: "x".repeat(200_000) }]).length, 0);
});

test("A11 wiring: at 80% spent, chat is refused (daily-budget) but scoring still runs", async () => {
  const store = fakeStore();
  await reserveBudget(store, 1_199_000, { now: T });
  const chat = deps([ok()]);
  await assert.rejects(callClaude(base(store), chat.d), (e) => e.name === "AiPausedError" && e.reason === "daily-budget");
  assert.equal(chat.calls.length, 0);
  const score = deps([ok()]);
  await callClaude(base(store, { purpose: "score", model: "haiku", maxTokens: 300 }), score.d);
  assert.equal(score.calls.length, 1);
});

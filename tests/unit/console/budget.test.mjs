// Shared daily AI budget (~$1.50 per ET day), pitch-draft cap (10/day) and the "AI paused" flag (CAP-7).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import * as B from "../../../netlify/functions/_lib/budget.mts";

const T = Date.parse("2026-12-13T15:00:00Z");

test("constants live in code: $1.50/day and 10 pitch drafts/day", () => {
  assert.equal(B.DAILY_BUDGET_USD, 1.5);
  assert.equal(B.DAILY_BUDGET_MICROS, 1_500_000);
  assert.equal(B.PITCH_DRAFT_DAILY_CAP, 10);
});
test("ET day rolls at ET midnight, not UTC", () => {
  assert.equal(B.etDay(Date.parse("2026-12-14T04:59:59Z")), "2026-12-13");
  assert.equal(B.etDay(Date.parse("2026-12-14T05:00:00Z")), "2026-12-14");
  assert.equal(B.etDay(Date.parse("2027-07-01T03:59:59Z")), "2027-06-30");
});
test("cost maths in micro-dollars", () => {
  assert.equal(B.costMicros("claude-sonnet-5-5", { input_tokens: 1000, output_tokens: 100 }), 3000); // $0.002 + $0.001
  assert.equal(B.costMicros("claude-opus-5-5", { input_tokens: 1000, output_tokens: 100 }), 6000);   // twice Sonnet
  assert.equal(B.costMicros("claude-haiku-5-5", { input_tokens: 1000, output_tokens: 100 }), 150);
  assert.throws(() => B.costMicros("claude-fable-5-2", {}), /model-not-allowed/);
  assert.ok(B.maxCostMicros("claude-sonnet-5-5", 1000, 100) >= 3000);
});
test("reserve refuses past the daily budget; settle replaces the reservation by the real cost", async () => {
  const s = fakeStore();
  const r1 = await B.reserveBudget(s, 1_450_000, { now: T });
  assert.equal(r1.ok, true);
  assert.deepEqual(await B.reserveBudget(s, 60_000, { now: T }), { ok: false, reason: "daily-budget" });
  await B.settleBudget(s, r1.reservation, 10_000);
  assert.equal((await B.budgetStatus(s, T)).spentMicros, 10_000);
  assert.equal((await B.reserveBudget(s, 60_000, { now: T })).ok, true);
  assert.equal((await B.budgetStatus(s, T + 86_400_000)).spentMicros, 0, "a new ET day starts fresh");
});
test("budget is shared: concurrent reservations never pass the limit", async () => {
  const s = fakeStore();
  const rs = await Promise.all(Array.from({ length: 20 }, () => B.reserveBudget(s, 50_000, { now: T, maxTries: 100 })));
  assert.equal(rs.filter((r) => r.ok).length, 20); // 20 x 50,000 = 1,000,000 (all fit)
  const more = await Promise.all(Array.from({ length: 20 }, () => B.reserveBudget(s, 50_000, { now: T, maxTries: 100 })));
  assert.equal(more.filter((r) => r.ok).length, 10); // 10 more x 50,000 reaches 1,500,000
  assert.equal((await B.budgetStatus(s, T)).spentMicros, 1_500_000);
});
test("pitch-draft cap: 10 per ET day, idempotent per job, releasable", async () => {
  const s = fakeStore();
  for (let i = 0; i < 10; i++) assert.equal((await B.reservePitchDraft(s, `j${i}`, { now: T })).ok, true);
  assert.deepEqual(await B.reservePitchDraft(s, "j10", { now: T }), { ok: false, reason: "pitch-cap" });
  assert.equal((await B.reservePitchDraft(s, "j3", { now: T })).ok, true, "retry of a job holding a slot");
  assert.equal(await B.releasePitchDraft(s, B.pitchKey(T), "j3"), true);
  assert.equal((await B.reservePitchDraft(s, "j10", { now: T })).ok, true);
  assert.match(B.PITCH_CAP_MESSAGE, /10 pitch drafts/);
});
test("CAP-7: while paused, no calls except one probe per hour; a success clears the flag", async () => {
  const s = fakeStore();
  assert.deepEqual(await B.aiPausedGate(s, T), { allowed: true, probe: false });
  await B.markAiPaused(s, T);
  assert.deepEqual(await B.aiPausedGate(s, T + 60_000), { allowed: false, probe: false });
  const probes = await Promise.all([B.aiPausedGate(s, T + B.AI_PAUSED_PROBE_MS + 1), B.aiPausedGate(s, T + B.AI_PAUSED_PROBE_MS + 1)]);
  assert.equal(probes.filter((p) => p.probe).length, 1, "only one concurrent probe");
  await B.clearAiPaused(s);
  assert.deepEqual(await B.aiPausedGate(s, T + B.AI_PAUSED_PROBE_MS + 2), { allowed: true, probe: false });
});

test("A11: chat, pitch drafts and angles stop at 80% of the day budget; scoring and the Wrap-up may use the rest", () => {
  assert.equal(B.budgetLimitFor("chat"), 1_200_000);
  assert.equal(B.budgetLimitFor("pitch"), 1_200_000);
  assert.equal(B.budgetLimitFor("angles"), 1_200_000);
  assert.equal(B.budgetLimitFor("score"), 1_500_000);
  assert.equal(B.budgetLimitFor("wrapup"), 1_500_000);
  assert.equal(B.budgetLimitFor("anything-else"), 1_200_000);
});

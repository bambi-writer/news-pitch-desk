// docs/test-plans/supabase-auth.md §4 (STEP rows that are library-level) and Ruby L1, L2.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { requireAuth, authFailureResponse, SESSION_KEY } from "../../../netlify/functions/_lib/supabase-auth.mts";
import { checkFreshTotp, requireFreshTotp, issueStepUp, consumeStepUp, STEP_UP_KEY, STEP_UP_TTL_MS, MAX_FAILED_STEP_UPS } from "../../../netlify/functions/_lib/stepup.mts";
import { setup, request, refused, ADMIN, USER } from "./helpers.mjs";

const SID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SID2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const HASH = "sha256:" + "ab".repeat(32);
const P1 = "prop_0001";
const stepAuth = (s, tok) => requireAuth(request(tok, { method: "POST" }), {}, { need: "super_admin", highRisk: true, store: s.store, deps: s.deps });
const totpAgo = (s, sec, extra = {}) => s.token({ amr: [{ method: "totp", timestamp: s.clock.sec - sec }, { method: "password", timestamp: s.clock.sec - 600 }], ...extra });
const bind = (o = {}) => ({ userId: ADMIN, sessionId: SID, proposalId: P1, contentHash: HASH, ...o });

test("STEP-1 fresh TOTP (1 min) → token minted (256-bit), stored only under its SHA-256, consumable once", async () => {
  const s = setup();
  const auth = await stepAuth(s, totpAgo(s, 60));
  await requireFreshTotp({ auth, store: s.store, nowMs: s.clock.ms });
  const { token, expiresAt } = await issueStepUp({ ...bind(), store: s.store, nowMs: s.clock.ms });
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(Buffer.from(token, "base64url").length, 32);
  assert.equal(expiresAt, s.clock.ms + STEP_UP_TTL_MS);
  assert.ok(STEP_UP_TTL_MS <= 5 * 60 * 1000);
  const w = s.writes.find((x) => x.key.startsWith("sessions/stepup/"));
  assert.equal(w.key, STEP_UP_KEY(token)); assert.ok(!w.key.includes(token)); assert.ok(!JSON.stringify(w.value).includes(token));
  assert.equal(w.opts.onlyIfNew, true);
  assert.equal(await consumeStepUp({ token, ...bind(), store: s.store, nowMs: s.clock.ms + 1000 }), true);
});

test("STEP-2 / L2 freshness strictly under 5 min: 4:59 ok, 5:00 and 5:01 → 403 stale_totp", async () => {
  const s = setup();
  checkFreshTotp({ aal: "aal2", amr: [{ method: "totp", timestamp: s.clock.sec - 299 }] }, s.clock.ms);
  for (const age of [300, 301]) {
    const e = await refused(async () => checkFreshTotp({ aal: "aal2", amr: [{ method: "totp", timestamp: s.clock.sec - age }] }, s.clock.ms));
    assert.deepEqual([e.status, e.reason], [403, "stale_auth"]);
    assert.equal((await authFailureResponse(e).json()).code, "stale_totp");
  }
  // a totp timestamp far in the future is not "fresh"
  await refused(async () => checkFreshTotp({ aal: "aal2", amr: [{ method: "totp", timestamp: s.clock.sec + 60 }] }, s.clock.ms));
});

test("STEP-3/4 aal1 → 403 need_aal2; totp listed but aal1 → refused; aal2 with old totp → refused", async () => {
  const s = setup();
  for (const claims of [
    { aal: "aal1", amr: [{ method: "password", timestamp: s.clock.sec }] },
    { aal: "aal1", amr: [{ method: "totp", timestamp: s.clock.sec }] },
    { aal: undefined, amr: [{ method: "totp", timestamp: s.clock.sec }] },
  ]) assert.equal((await refused(async () => checkFreshTotp(claims, s.clock.ms))).reason, "need_aal2");
  assert.equal((await refused(async () => checkFreshTotp({ aal: "aal2", amr: [{ method: "totp", timestamp: s.clock.sec - 3600 }] }, s.clock.ms))).reason, "stale_auth");
});

test("STEP-5/22 a fresh sign-in never counts: fresh password/oauth/otp/recovery with old totp → refused; no such branch in code", async () => {
  const s = setup();
  for (const method of ["password", "oauth", "otp", "recovery", "magiclink", "TOTP", "token_refresh"]) {
    const e = await refused(async () => checkFreshTotp({ aal: "aal2", amr: [{ method, timestamp: s.clock.sec - 10 }, { method: "totp", timestamp: s.clock.sec - 900 }] }, s.clock.ms));
    assert.equal(e.reason, "stale_auth", method);
  }
  const src = await readFile(new URL("../../../netlify/functions/_lib/stepup.mts", import.meta.url), "utf8");
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*")).join("\n");
  assert.ok(!/["'](password|oauth)["']/.test(code), "no password/oauth branch in the step-up code");
  assert.ok(!/reauthenticate/.test(code));
});

test("STEP-6 a 'user' cannot reach step-up (403 at the role gate, before any TOTP check)", async () => {
  const s = setup();
  const e = await refused(() => stepAuth(s, s.token({ sub: USER, sessionId: SID2 })));
  assert.deepEqual([e.status, e.reason], [403, "forbidden"]);
});

test("STEP-7 single use: second consume fails; a refused (mismatched) attempt also burns it", async () => {
  const s = setup();
  const { token } = await issueStepUp({ ...bind(), store: s.store, nowMs: s.clock.ms });
  assert.equal(await consumeStepUp({ token, ...bind(), store: s.store, nowMs: s.clock.ms }), true);
  assert.equal(await consumeStepUp({ token, ...bind(), store: s.store, nowMs: s.clock.ms }), false);
  const t2 = (await issueStepUp({ ...bind(), store: s.store, nowMs: s.clock.ms })).token;
  assert.equal(await consumeStepUp({ token: t2, ...bind({ proposalId: "other" }), store: s.store, nowMs: s.clock.ms }), false);
  assert.equal(await consumeStepUp({ token: t2, ...bind(), store: s.store, nowMs: s.clock.ms }), false);
});

test("STEP-7 concurrency: two simultaneous consumes → exactly one true", async () => {
  const s = setup();
  const { token } = await issueStepUp({ ...bind(), store: s.store, nowMs: s.clock.ms });
  const r = await Promise.all(Array.from({ length: 5 }, () => consumeStepUp({ token, ...bind(), store: s.store, nowMs: s.clock.ms })));
  assert.equal(r.filter(Boolean).length, 1);
});

test("STEP-8 expiry: at 5:00 and 5:00+1 s refused; 4:59 accepted", async () => {
  const s = setup();
  const mk = async () => (await issueStepUp({ ...bind(), store: s.store, nowMs: s.clock.ms })).token;
  assert.equal(await consumeStepUp({ token: await mk(), ...bind(), store: s.store, nowMs: s.clock.ms + STEP_UP_TTL_MS + 1000 }), false);
  assert.equal(await consumeStepUp({ token: await mk(), ...bind(), store: s.store, nowMs: s.clock.ms + STEP_UP_TTL_MS }), false);
  assert.equal(await consumeStepUp({ token: await mk(), ...bind(), store: s.store, nowMs: s.clock.ms + STEP_UP_TTL_MS - 1000 }), true);
});

test("STEP-9/10/11/12 binding: wrong proposal, content hash, session or user → refused", async () => {
  const s = setup();
  for (const wrong of [{ proposalId: "prop_0002" }, { contentHash: "sha256:" + "cd".repeat(32) }, { sessionId: SID2 }, { userId: USER }]) {
    const { token } = await issueStepUp({ ...bind(), store: s.store, nowMs: s.clock.ms });
    assert.equal(await consumeStepUp({ token, ...bind(wrong), store: s.store, nowMs: s.clock.ms }), false, JSON.stringify(wrong));
  }
});

test("consume fails closed: malformed / unknown token, store errors → false (never throws)", async () => {
  const s = setup();
  for (const token of [undefined, null, 42, "", "x".repeat(42), "x".repeat(44), "a/b+c=".padEnd(43, "a")]) {
    assert.equal(await consumeStepUp({ token, ...bind(), store: s.store, nowMs: s.clock.ms }), false);
  }
  assert.equal(await consumeStepUp({ token: "A".repeat(43), ...bind(), store: s.store, nowMs: s.clock.ms }), false);
  const broken = { getWithMetadata: async () => { throw new Error("down"); }, setJSON: async () => { throw new Error("down"); } };
  assert.equal(await consumeStepUp({ token: "A".repeat(43), ...bind(), store: broken, nowMs: s.clock.ms }), false);
  await assert.rejects(issueStepUp({ ...bind(), store: broken, nowMs: s.clock.ms }), (e) => e.status === 503);
  await assert.rejects(issueStepUp({ ...bind({ contentHash: "" }), store: s.store, nowMs: s.clock.ms }), (e) => e.status === 403);
});

test("STEP-16 / L1 / L2: refused TOTP step-ups count in failedStepUps (403 each); the 5th ends the session (401); next request refused", async () => {
  const s = setup();
  for (let i = 1; i < MAX_FAILED_STEP_UPS; i++) {
    const auth = await stepAuth(s, totpAgo(s, 900));
    const e = await refused(() => requireFreshTotp({ auth, store: s.store, nowMs: s.clock.ms }));
    assert.deepEqual([e.status, e.reason], [403, "stale_auth"]);
    assert.equal((await s.inner.getWithMetadata(SESSION_KEY(SID))).data.failedStepUps, i);
  }
  const auth = await stepAuth(s, totpAgo(s, 900));
  const last = await refused(() => requireFreshTotp({ auth, store: s.store, nowMs: s.clock.ms }));
  assert.deepEqual([last.status, last.reason], [401, "step_up_limit"]);
  const r = (await s.inner.getWithMetadata(SESSION_KEY(SID))).data;
  assert.deepEqual([r.failedStepUps, r.ended], [5, true]);
  assert.equal((await refused(() => stepAuth(s, totpAgo(s, 10)))).reason, "session_ended");
});

test("STEP-21 [U live] when a re-verify does not refresh the totp time, step-up refuses with stale_totp (the UI then asks to sign out, sign in, enter a code)", async () => {
  const s = setup();
  const t = totpAgo(s, 400); // aal2, totp 6+ min old, Supabase kept the old timestamp
  const auth = await stepAuth(s, t);
  const e = await refused(() => requireFreshTotp({ auth, store: s.store, nowMs: s.clock.ms }));
  assert.equal((await authFailureResponse(e).json()).code, "stale_totp");
});

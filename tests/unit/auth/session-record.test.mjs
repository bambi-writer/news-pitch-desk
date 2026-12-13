// docs/test-plans/supabase-auth.md §5 (LIM-1..17) and Ruby L1, L3, L5: the session record rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { requireAuth, setNotBefore, PRIMARY_METHODS, SESSION_KEY, NOT_BEFORE_KEY, LIMITS } from "../../../netlify/functions/_lib/supabase-auth.mts";
import { setup, request, refused, ADMIN, USER } from "./helpers.mjs";

const SID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MIN = 60 * 1000;
const gate = (s, tok, opts = {}) => requireAuth(request(tok), {}, { need: "super_admin", store: s.store, deps: s.deps, ...opts });
const rec = async (s, sid = SID) => (await s.inner.getWithMetadata(SESSION_KEY(sid)))?.data ?? null;
/** A token minted "now" on the fake clock but keeping the original sign-in amr time (like a refresh). */
const tokAt = (s, signInSec, extra = {}) => s.token({ amr: [{ method: "totp", timestamp: signInSec }, { method: "password", timestamp: signInSec }], ...extra });

test("L5 rule: record created at step 4 with onlyIfNew as {sub, firstSeen, failedStepUps:0}, no lastSeen; also when a later step refuses", async () => {
  const s = setup();
  await refused(() => gate(s, s.token({ sub: USER, sessionId: SID }))); // role refused at step 5
  const r = await rec(s);
  assert.deepEqual(r, { sub: USER, firstSeen: s.clock.ms, failedStepUps: 0 });
  const create = s.writes.find((w) => w.key === SESSION_KEY(SID));
  assert.equal(create.opts.onlyIfNew, true);
  const src = await readFile(new URL("../../../netlify/functions/_lib/supabase-auth.mts", import.meta.url), "utf8");
  assert.match(src, /SESSION RECORD RULE \(Ruby L5/);
  assert.match(src, /IDLE is measured from `lastSeen \?\? firstSeen`/);
});

test("L5 rule: idle is measured from lastSeen ?? firstSeen (no lastSeen yet → from firstSeen)", async () => {
  const s = setup();
  const a = await gate(s, s.token()); // created, markSeen NOT called
  void a;
  s.clock.advance(30 * MIN + 1000);
  const e = await refused(() => gate(s, tokAt(s, s.clock.sec - 1900)));
  assert.equal(e.reason, "session_idle");
  assert.equal((await rec(s)).ended, true);
});

test("L1 one field name: failedStepUps (never stepUpFailures) across the auth library", async () => {
  for (const f of ["supabase-auth.mts", "stepup.mts"]) {
    const src = await readFile(new URL(`../../../netlify/functions/_lib/${f}`, import.meta.url), "utf8");
    assert.ok(!src.includes("stepUpFailures"), f);
  }
});

test("L3 PRIMARY_METHODS = {password, oauth} as docs/11 §6 and doc 07 §3.2; an otp/recovery-only session is refused and ended", async () => {
  assert.deepEqual([...PRIMARY_METHODS].sort(), ["oauth", "password"]);
  for (const method of ["otp", "recovery", "magiclink", "email/signup", "token_refresh", "totp"]) {
    const s = setup();
    const e = await refused(() => gate(s, s.token({ amr: [{ method, timestamp: s.clock.sec }] })));
    assert.equal(e.reason, "no_sign_in_time", method);
    assert.equal((await rec(s)).ended, true);
  }
  const s = setup();
  await gate(s, s.token({ amr: [{ method: "totp", timestamp: s.clock.sec }, { method: "oauth", timestamp: s.clock.sec }] }));
});

test("LIM-1/2 idle 29:59 accepted (lastSeen updated); 30:01 → 401 and ended (Blobs, not token exp)", async () => {
  const s = setup();
  const signIn = s.clock.sec;
  await (await gate(s, s.token())).markSeen();
  s.clock.advance(29 * MIN + 59_000);
  const a = await gate(s, tokAt(s, signIn));
  await a.markSeen();
  assert.equal((await rec(s)).lastSeen, s.clock.ms);
  s.clock.advance(30 * MIN + 1000);
  const e = await refused(() => gate(s, tokAt(s, signIn)));
  assert.deepEqual([e.status, e.reason], [401, "session_idle"]);
  assert.equal((await rec(s)).ended, true);
});

test("LIM-3 activity (e.g. chat) resets idle; 31 min of silence ends it", async () => {
  const s = setup();
  const signIn = s.clock.sec;
  await (await gate(s, s.token())).markSeen();
  s.clock.advance(29 * MIN);
  await (await gate(s, tokAt(s, signIn), { highRisk: true })).markSeen();
  s.clock.advance(29 * MIN);
  await (await gate(s, tokAt(s, signIn))).markSeen();
  s.clock.advance(31 * MIN);
  assert.equal((await refused(() => gate(s, tokAt(s, signIn)))).reason, "session_idle");
});

test("LIM-4 absolute 12 h with activity every 10 min: 11:59 ok, 12:01 refused", async () => {
  const s = setup();
  const signIn = s.clock.sec;
  for (let i = 0; i < 71; i++) { await (await gate(s, tokAt(s, signIn))).markSeen(); s.clock.advance(10 * MIN); }
  s.clock.advance(9 * MIN); // 11 h 59 min
  await (await gate(s, tokAt(s, signIn))).markSeen();
  s.clock.advance(2 * MIN);
  const e = await refused(() => gate(s, tokAt(s, signIn)));
  assert.equal(e.reason, "session_too_old");
  assert.equal((await rec(s)).ended, true);
});

test("LIM-5 refresh never restarts 12 h: absolute = min(oldest primary amr, firstSeen)", async () => {
  // amr sign-in 11 h ago, first request now (firstSeen = now): the amr time decides
  const s = setup();
  const signIn = s.clock.sec - 11 * 3600;
  await (await gate(s, tokAt(s, signIn))).markSeen();
  s.clock.advance(61 * MIN);
  assert.equal((await refused(() => gate(s, tokAt(s, signIn)))).reason, "session_too_old");
  // oldest of several primary entries wins
  const s2 = setup();
  const t2 = s2.token({ amr: [{ method: "totp", timestamp: s2.clock.sec }, { method: "password", timestamp: s2.clock.sec }, { method: "oauth", timestamp: s2.clock.sec - 12 * 3600 - 5 }] });
  assert.equal((await refused(() => gate(s2, t2))).reason, "session_too_old");
});

test("LIM-6 re-sign-in after expiry: new session_id gets a fresh record", async () => {
  const s = setup();
  await gate(s, s.token());
  s.clock.advance(31 * MIN);
  await refused(() => gate(s, tokAt(s, s.clock.sec - 31 * 60)));
  const NEW = "ffffffff-ffff-4fff-8fff-ffffffffffff";
  const a = await gate(s, s.token({ sessionId: NEW }));
  assert.equal(a.sessionId, NEW);
  assert.equal((await rec(s, NEW)).firstSeen, s.clock.ms);
});

test("LIM-7 Blobs unavailable → 503, never allowed without the checks", async () => {
  const s = setup();
  s.store.getWithMetadata = async () => { throw new Error("blobs down"); };
  assert.equal((await refused(() => gate(s, s.token()))).status, 503);
  const s2 = setup();
  s2.store.setJSON = async () => { throw new Error("blobs down"); };
  assert.equal((await refused(() => gate(s2, s2.token()))).status, 503);
  const s3 = setup();
  await s3.inner.setJSON(NOT_BEFORE_KEY, { at: "garbage" });
  assert.equal((await refused(() => gate(s3, s3.token()))).status, 503);
});

test("LIM-8 concurrent lastSeen writes: no error; LIM-12 concurrent first requests produce one firstSeen", async () => {
  const s = setup();
  const t = s.token();
  const [a, b] = await Promise.all([gate(s, t), gate(s, t)]);
  const creates = s.writes.filter((w) => w.key === SESSION_KEY(SID) && w.opts?.onlyIfNew);
  assert.ok(creates.length >= 1);
  const first = (await rec(s)).firstSeen;
  s.clock.advance(2 * MIN);
  await Promise.all([a.markSeen(), b.markSeen()]);
  const r = await rec(s);
  assert.equal(r.firstSeen, first);
  assert.equal(r.lastSeen, s.clock.ms);
});

test("LIM-13 not-before: refused if firstSeen OR amr sign-in is earlier; refused sessions are ended", async () => {
  const s = setup();
  const T = s.clock.ms;
  const A = "a0000000-0000-4000-8000-00000000000a", B = "b0000000-0000-4000-8000-00000000000b", C = "c0000000-0000-4000-8000-00000000000c";
  await gate(s, s.token({ sessionId: A, amr: [{ method: "totp", timestamp: s.clock.sec }, { method: "password", timestamp: s.clock.sec }] })); // firstSeen = T - 0
  s.clock.advance(1000);
  await setNotBefore(s.store, s.clock.ms); // T+1s
  s.clock.advance(1000);
  const signInBefore = Math.floor(T / 1000) - 1;
  // A: firstSeen earlier, amr sign-in later
  assert.equal((await refused(() => gate(s, s.token({ sessionId: A })))).reason, "not_before");
  // B: firstSeen later (new record), amr sign-in earlier
  assert.equal((await refused(() => gate(s, tokAt(s, signInBefore, { sessionId: B })))).reason, "not_before");
  // C: both later
  await gate(s, s.token({ sessionId: C }));
  assert.equal((await rec(s, A)).ended, true);
  assert.equal((await rec(s, B)).ended, true);
});

test("LIM-14 setNotBefore never moves backwards; LIM-15 static: no SQL against auth.sessions / auth.refresh_tokens", async () => {
  const s = setup();
  assert.equal(await setNotBefore(s.store, 2000), 2000);
  assert.equal(await setNotBefore(s.store, 1000), 2000);
  assert.equal((await s.inner.getWithMetadata(NOT_BEFORE_KEY)).data.at, 2000);
  assert.equal(await setNotBefore(s.store, 3000), 3000);
  for (const f of ["supabase-auth.mts", "stepup.mts"]) {
    const src = await readFile(new URL(`../../../netlify/functions/_lib/${f}`, import.meta.url), "utf8");
    assert.ok(!/auth\.(sessions|refresh_tokens)/.test(src), f);
  }
});

test("LIM-16 ended is never revived, even by an in-flight markSeen from before it ended", async () => {
  const s = setup();
  const a = await gate(s, s.token());
  const { endSession } = await import("../../../netlify/functions/_lib/supabase-auth.mts");
  await endSession(s.store, SID, ADMIN, "logout", s.clock.ms);
  s.clock.advance(2 * MIN);
  await a.markSeen(); // CAS on the old etag must lose
  const r = await rec(s);
  assert.equal(r.ended, true);
  assert.equal(r.lastSeen, undefined);
  const e = await refused(() => gate(s, s.token()));
  assert.equal(e.reason, "session_ended");
  // a session record of another user is refused, not taken over or ended
  const s2 = setup();
  await s2.inner.setJSON(SESSION_KEY(SID), { sub: USER, firstSeen: s2.clock.ms, failedStepUps: 0 });
  assert.equal((await refused(() => gate(s2, s2.token()))).reason, "session_mismatch");
  assert.equal((await rec(s2)).ended, undefined);
});

test("LIM-17 lastSeen throttled to once per 60 s and never on a refused request", async () => {
  const s = setup();
  await (await gate(s, s.token())).markSeen();
  const n = () => s.writes.filter((w) => w.value.lastSeen !== undefined).length;
  assert.equal(n(), 1);
  s.clock.advance(30_000);
  await (await gate(s, s.token())).markSeen();
  assert.equal(n(), 1);
  s.clock.advance(LIMITS.lastSeenWriteEveryMs);
  await (await gate(s, s.token())).markSeen();
  assert.equal(n(), 2);
  s.state.supabase.profiles[ADMIN] = "user";
  s.clock.advance(2 * MIN);
  await refused(() => gate(s, s.token()));
  assert.equal(n(), 2);
});

test("LIM-9 limits are elapsed UTC milliseconds (DST change does not add or remove an hour)", async () => {
  const s = setup({ start: Math.max(Date.now(), Date.UTC(2027, 2, 14, 6, 50)) }); // around 2027-03-14 02:00 ET
  const signIn = s.clock.sec;
  await (await gate(s, s.token())).markSeen();
  s.clock.advance(29 * MIN);
  await gate(s, tokAt(s, signIn));
});

// TEMPORARY DIAGNOSTIC (remove after login incident): /api/me puts a fixed reason word (and, for a server bug, the
// error class) in its 401 body; the browser shows it in the signed-out message. Nothing else may leak.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHandler as meHandler } from "../../../netlify/functions/me.mts";
import { authFailureResponse, diagnosticWords, AuthFailure } from "../../../netlify/functions/_lib/supabase-auth.mts";
import { setup, request, ORIGIN, ADMIN } from "./helpers.mjs";

globalThis.location ??= { origin: ORIGIN, pathname: "/login", search: "" };
const { serverCause } = await import("../../../src/auth/session.js");

const quiet = async (fn) => { const w = console.warn; console.warn = () => {}; try { return await fn(); } finally { console.warn = w; } };
const ctx = { ip: "203.0.113.9", requestId: "req1" };
const meUrl = { url: `${ORIGIN}/api/me` };

test("server: /api/me 401 body carries the fixed reason word only", async () => {
  const s = setup();
  const me = meHandler({ store: s.store, authDeps: s.deps });
  const tok = s.token({ header: { kid: "not-a-real-kid" } });
  const r = await quiet(() => me(request(tok, meUrl), ctx));
  assert.equal(r.status, 401);
  const b = await r.json();
  assert.deepEqual(b, { error: "Please sign in again.", code: "sign_in_again", requestId: "req1", reason: "unknown_kid" });
  const text = JSON.stringify(b);
  for (const bad of [tok.split(".")[1], ADMIN, "aaaaaaaa-aaaa", "@", "203.0.113"]) assert.ok(!text.includes(bad));
  const none = await quiet(() => me(request(null, meUrl), ctx));
  assert.equal((await none.json()).reason, "missing_token");
  const exp = await quiet(() => me(request(s.token({ exp: s.clock.sec - 1 }), meUrl), ctx));
  assert.equal((await exp.json()).reason, "expired");
});

test("server: a bug inside requireAuth → reason internal_error + class name only (message dropped)", async () => {
  const s = setup();
  const store = { getWithMetadata: async () => ({ get data() { throw new RangeError("eyJsecret owner@example.edu"); } }), setJSON: async () => ({ modified: true }) };
  const me = meHandler({ store, authDeps: s.deps });
  const r = await quiet(() => me(request(s.token(), meUrl), ctx));
  assert.equal(r.status, 401);
  const b = await r.json();
  assert.equal(b.reason, "internal_error");
  assert.equal(b.error, "RangeError");
  assert.ok(!JSON.stringify(b).includes("eyJ") && !JSON.stringify(b).includes("@"));
});

test("server: only /api/me opts in, only for 401; other endpoints and 403/503 unchanged", async () => {
  const plain = await (authFailureResponse(new AuthFailure("unknown_kid", 401), "r")).json();
  assert.equal(plain.reason, undefined);
  const f403 = await (authFailureResponse(new AuthFailure("forbidden", 403), "r", { diagnose: true })).json();
  assert.equal(f403.reason, undefined);
  const f503 = await (authFailureResponse(new AuthFailure("jwks_empty", 503), "r", { diagnose: true })).json();
  assert.equal(f503.reason, undefined);
  const odd = await quiet(async () => (authFailureResponse(new AuthFailure("Bad Word!", 401), "r", { diagnose: true })).json());
  assert.equal(odd.reason, "other");
  assert.deepEqual(diagnosticWords(new TypeError("x"), "internal_error"), { reason: "internal_error", error: "TypeError" });
  assert.deepEqual(diagnosticWords({ name: "has space" }, "internal_error"), { reason: "internal_error", error: "unknown" });
  const s = setup();
  const me = meHandler({ store: s.store, authDeps: s.deps });
  const user403 = await quiet(() => me(request(s.token({ aal: "aal1" }), { ...meUrl, site: "cross-site" }), ctx));
  assert.equal(user403.status, 403);
  assert.equal((await user403.json()).reason, undefined);
});

test("browser: serverCause keeps only safe words → 'server_401: <reason>[: <Class>]'", async () => {
  const res = (body, ct = "application/json") => new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 401, headers: { "content-type": ct } });
  assert.equal(await serverCause(res({ code: "sign_in_again", reason: "unknown_kid" })), "server_401: unknown_kid");
  assert.equal(await serverCause(res({ reason: "internal_error", error: "TypeError" })), "server_401: internal_error: TypeError");
  assert.equal(await serverCause(res({ reason: "eyJhbGciOi.abc.def" })), "server_401");
  assert.equal(await serverCause(res({ reason: "owner@example.edu" })), "server_401");
  assert.equal(await serverCause(res({ reason: "expired", error: "Type Error <script>" })), "server_401: expired");
  assert.equal(await serverCause(res({ code: "sign_in_again" })), "server_401");
  assert.equal(await serverCause(res("not json", "text/plain")), "server_401");
});

test("browser: the flash shows the cause only when it matches the safe shape", async () => {
  const src = await (await import("node:fs/promises")).readFile(new URL("../../../src/auth/session.js", import.meta.url), "utf8");
  assert.match(src, /TEMPORARY DIAGNOSTIC \(remove after login incident\)/);
  const m = /const why = typeof r\.cause === "string" && (\/.+\/)\.test\(r\.cause\)/.exec(src);
  assert.ok(m, "flash guard present");
  const re = eval(m[1]);
  for (const ok of ["no_local_session", "server_401", "server_401: unknown_kid", "server_401: internal_error: TypeError"]) assert.ok(re.test(ok), ok);
  for (const bad of ["server_401: eyJ.a.b", "server_401: x@y.z", "server_401: unknown_kid: Type Error", "anything"]) assert.ok(!re.test(bad), bad);
});

// _lib/http.mts (Ruby B11) and _lib/audit.mts (Ruby B12, doc 07 §9, LOG-1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { json, errorResponse, methodNotAllowed, withApiHeaders, readJsonBody, sse, requestIdOf } from "../../../netlify/functions/_lib/http.mts";
import { writeAudit, buildAuditEntry, recentAudit, hashIp, cleanText, authAuditSink } from "../../../netlify/functions/_lib/audit.mts";
import { fakeStore } from "../../helpers/fake-blobs.mjs";

const B11 = (res, ct = "application/json") => {
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.ok(res.headers.get("content-type").startsWith(ct));
  for (const [k] of res.headers) assert.ok(!k.startsWith("access-control-") && k !== "set-cookie", k);
};

test("B11 json / errorResponse / methodNotAllowed / sse: fixed headers, no CORS, generic body with requestId", async () => {
  B11(json(200, { ok: true }, { "Access-Control-Allow-Origin": "*", "set-cookie": "a=b", "x-ok": "1", "cache-control": "max-age=60" }));
  const e = errorResponse(502, "upstream", { requestId: "r1" });
  B11(e);
  assert.deepEqual(await e.json(), { error: "A service we rely on didn't answer. Try again shortly.", code: "upstream", requestId: "r1" });
  const bad = await errorResponse(400, "Has Spaces<script>", { requestId: "bad id\n" }).json();
  assert.equal(bad.code, "error"); assert.match(bad.requestId, /^[0-9a-f]{16}$/);
  const m = methodNotAllowed(["GET"]);
  assert.equal(m.status, 405); assert.equal(m.headers.get("allow"), "GET"); B11(m);
  B11(sse(new ReadableStream({ start(c) { c.close(); } })), "text/event-stream");
  assert.equal(requestIdOf({ requestId: "abc_1" }), "abc_1");
  assert.match(requestIdOf({ requestId: "x y" }), /^[0-9a-f]{16}$/);
});

test("B11 withApiHeaders strips CORS and cookies from a foreign Response", async () => {
  const r = withApiHeaders(new Response("{}", { headers: { "access-control-allow-origin": "*", "set-cookie": "x=1", "content-type": "application/json" } }));
  B11(r);
});

test("readJsonBody: size cap, content-type, invalid UTF-8, bad JSON", async () => {
  const mk = (body, ct = "application/json") => new Request("https://x/api", { method: "POST", headers: ct ? { "content-type": ct } : {}, body });
  assert.deepEqual(await readJsonBody(mk('{"a":1}')), { ok: true, value: { a: 1 } });
  assert.equal((await readJsonBody(mk("x".repeat(20000)))).status, 413);
  assert.equal((await readJsonBody(mk("{}", "text/html"))).status, 415);
  assert.equal((await readJsonBody(mk(new Uint8Array([0x7b, 0xff, 0x7d])))).status, 400);
  assert.equal((await readJsonBody(mk("{oops"))).status, 400);
});

test("B12 audit: append-only (onlyIfNew dated keys), allow-listed fields, forbidden keys dropped, control chars stripped, secrets redacted", async () => {
  const store = fakeStore();
  const writes = [];
  const spy = { getWithMetadata: (k, o) => store.getWithMetadata(k, o), setJSON: (k, v, o) => { writes.push({ k, o }); return store.setJSON(k, v, o); } };
  const ok = await writeAudit(spy, {
    event: "approve", outcome: "refused\r\nInjected: yes", reason: "bad\u2028line\u202Etrick",
    actor: { userId: "00000000-0000-4000-8000-000000000001", role: "super_admin", email: "owner@fau.edu" },
    sessionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", ipHash: hashIp("203.0.113.7", "s".repeat(64)),
    token: "eyJabc", authorization: "Bearer x", code: "123456", email: "owner@fau.edu", body: "{}", secret: "s", password: "p",
    agent: "eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl", path: "docs/a.md", contentHash: "ab".repeat(32), unknownField: "x",
  }, Date.UTC(2026, 11, 13, 12));
  assert.equal(ok, true);
  const dated = writes.find((w) => w.k.startsWith("audit/2026-12-13/"));
  assert.equal(dated.o.onlyIfNew, true);
  const [e] = await recentAudit(store);
  assert.equal(e.outcome, "refused Injected: yes");
  assert.ok(!/[\r\n\u2028\u202E]/.test(JSON.stringify(Object.values(e))));
  assert.deepEqual(e.actor, { userId: "00000000-0000-4000-8000-000000000001", role: "super_admin" });
  assert.match(e.sessionRef, /^[0-9a-f]{16}$/);
  assert.equal(e.agent, "[redacted]");
  assert.equal(e.contentHash, "ab".repeat(32));
  assert.equal(e.dropped, 8);
  const dump = JSON.stringify(e);
  for (const bad of ["eyJabc", "Bearer", "123456", "owner@fau.edu", "aaaaaaaa-aaaa", "203.0.113.7"]) assert.ok(!dump.includes(bad), bad);
});

test("L3 hashIp = HMAC(SESSION_SECRET,'ip:'+ip); cleanText caps and redacts", () => {
  const sec = "k".repeat(64);
  assert.equal(hashIp("198.51.100.1", sec), createHmac("sha256", sec).update("ip:198.51.100.1").digest("hex"));
  assert.equal(cleanText("x".repeat(500), 10), "xxxxxxxxxx");
  assert.equal(cleanText("mail me at a@b.co", 80), "[redacted]");
  assert.equal(buildAuditEntry({}).event, "unknown");
});

test("writeAudit never throws; authAuditSink logs session-ended always and 403s only on console routes", async () => {
  const broken = { getWithMetadata: async () => { throw new Error("x"); }, setJSON: async () => { throw new Error("x"); } };
  assert.equal(await writeAudit(broken, { event: "x", outcome: "y" }), false);
  const store = fakeStore();
  const base = { reason: "forbidden", status: 403, userId: "00000000-0000-4000-8000-000000000002", role: "user", sessionId: "s", ipHash: null, at: Date.now() };
  await authAuditSink(store, { route: "stories" })({ event: "auth_refused", ...base });
  assert.equal((await recentAudit(store)).length, 0);
  await authAuditSink(store, { route: "chat", consoleRoute: true })({ event: "auth_refused", ...base });
  await authAuditSink(store, { route: "stories" })({ event: "session_ended", ...base, reason: "session_idle", status: 401 });
  const list = await recentAudit(store);
  assert.deepEqual(list.map((e) => e.event), ["session-ended", "console-refused"]);
});

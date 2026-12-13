// Wave 4 (Topaz): review fixes T3-2..T3-7, G3-2, GG-3 wiring. T3-1 (userCheckEveryMs) is tested end to end with
// Garnet's real requireAuth in console-e2e.test.mjs. No network, no Netlify runtime, fake values only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import * as H from "../../../netlify/functions/_lib/console-handlers.mts";
import * as P from "../../../netlify/functions/_lib/proposals.mts";
import * as A from "../../../netlify/functions/_lib/audit.mts";
import { json } from "../../../netlify/functions/_lib/http.mts";
import { capKey, MONTHLY_LIMIT } from "../../../netlify/functions/_lib/approve-cap.mts";

const T = Date.parse("2026-12-13T15:00:00Z");
const SA = { userId: "11111111-1111-4111-8111-111111111111", sessionId: "22222222-2222-4222-8222-222222222222", role: "super_admin", aal: "aal2" };
const ENV = { CONSOLE_ENABLED: "true" };
const IPH = "cd".repeat(32);
const AGENT = { name: "media-relations-strategist", displayName: "Charlene", model: "sonnet", modelId: "claude-sonnet-5-5", personality: "PR pro", knowledgeFolder: "knowledge/media-relations-strategist/", systemPrompt: "P" };
const CODE_RE = /^[a-z0-9_]{1,40}$/;

function setup({ fail = null, role = SA.role, github = true } = {}) {
  const s = { proposals: fakeStore(), audit: fakeStore(), sessions: fakeStore(), runs: fakeStore() };
  const rec = { routes: [], failRids: [] };
  const tokens = new Set();
  const deps = {
    env: ENV, stores: () => s,
    auth: async (req, ctx, opts, route) => { rec.routes.push(route); if (fail) { const e = new Error("x"); e.status = fail; throw e; } return { ...SA, role, markSeen: async () => {} }; },
    authFailure: (e, rid) => { rec.failRids.push(rid); return json(e.status, { error: "refused", code: "no_access", requestId: rid }); },
    ipHash: () => IPH,
    consumeStepUp: async (a) => tokens.delete(a.token),
    github: () => { if (!github) throw new Error("not configured"); return { base: "https://api.github.com", repo: "bambi-writer/news-pitch-desk", branch: "main", token: "t" }; },
    readFile: async () => ({ ok: true, exists: false, sha: null, text: null }),
    putFile: async () => ({ ok: true, commit: "c0ffee", url: null }),
    reconcile: async () => ({ action: "retry-later" }),
    claude: async (o) => (o.messages.length === 1
      ? { content: [{ type: "tool_use", id: "t1", name: "propose_change", input: { path: "docs/new.md", content: "hello\n", summary: "Add" } }], stopReason: "tool_use", usage: {} }
      : { content: [{ type: "text", text: "ok" }], stopReason: "end_turn", usage: {} }),
    agents: [AGENT], schemas: {}, now: () => T,
  };
  return { s, rec, deps, tokens };
}
const req = (path, { method = "GET", body } = {}) => new Request(`https://news-pitch-desk.netlify.app${path}`,
  { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json" } });
const ctx = { requestId: "req-123", ip: "203.0.113.9" };
const events = async (res) => (await res.text()).split("\n\n").filter(Boolean).map((f) => JSON.parse(f.replace(/^data: /, "")));
async function seed(w) {
  const res = await H.makeChatHandler(w.deps)(req("/api/console/chat", { method: "POST", body: { agent: AGENT.name, messages: [{ role: "user", content: "propose" }] } }), ctx);
  return (await events(res)).find((e) => e.type === "proposal").proposal;
}

// ---- T3-2: one error shape {error, code, requestId}, underscore codes ----
test("T3-2: every approve/reject code and message key uses underscores", () => {
  for (const k of Object.keys(P.MESSAGES)) assert.match(k, CODE_RE, k);
});

test("T3-2: console errors are {error, code, requestId} (+ details), never {ok, message}", async () => {
  const w = setup();
  await w.s.sessions.setJSON(P.KILL_SWITCH_KEY, { enabled: false });
  const off = await H.makeChatHandler(w.deps)(req("/api/console/chat", { method: "POST", body: { agent: AGENT.name, messages: [{ role: "user", content: "hi" }] } }), ctx);
  assert.equal(off.status, 503);
  assert.deepEqual(await off.json(), { error: "Agent Console is turned off.", code: "console_off", requestId: "req-123" });

  const w2 = setup();
  const p = await seed(w2);
  const bad = await H.makeProposalsHandler(w2.deps)(req(`/api/console/proposals/${p.id}/approve`, { method: "POST", body: { proposalId: p.id, contentHash: p.contentHash, stepUpToken: "x".repeat(43) } }), ctx);
  assert.equal(bad.status, 403);
  assert.deepEqual(await bad.json(), { error: P.MESSAGES.step_up, code: "step_up", requestId: "req-123" });

  // a success keeps {ok, code, message}
  w2.tokens.add("t".repeat(43));
  const good = await H.makeProposalsHandler(w2.deps)(req(`/api/console/proposals/${p.id}/approve`, { method: "POST", body: { proposalId: p.id, contentHash: p.contentHash, stepUpToken: "t".repeat(43) } }), ctx);
  const gb = await good.json();
  assert.deepEqual([good.status, gb.ok, gb.code, gb.commitSha], [200, true, "committed", "c0ffee"]);

  // details ride along with the error (e.g. the status of a proposal that is no longer pending)
  const again = await H.makeProposalsHandler(w2.deps)(req(`/api/console/proposals/${p.id}/reject`, { method: "POST", body: {} }), ctx);
  assert.deepEqual(await again.json(), { error: P.MESSAGES.not_pending, code: "not_pending", requestId: "req-123", status: "committed" });
});

test("T3-2: resultResponse maps runApprove/runReject results; 405 is method_not_allowed with Allow", async () => {
  const e = H.resultResponse({ status: 409, body: { ok: false, code: "stale", message: "m" } }, "rid-1");
  assert.deepEqual(await e.json(), { error: "m", code: "stale", requestId: "rid-1" });
  const w = setup();
  const r = await H.makeAgentsHandler(w.deps)(req("/api/console/agents", { method: "POST", body: {} }), ctx);
  assert.equal(r.status, 405);
  assert.equal(r.headers.get("allow"), "GET");
  assert.equal((await r.json()).code, "method_not_allowed");
  const r2 = await H.makeProposalsHandler(w.deps)(req("/api/console/proposals/p_AAAAAAAAAAAAAAAAAAAA/approve"), ctx);
  assert.deepEqual([r2.status, r2.headers.get("allow")], [405, "POST"]);
});

test("T3-2: chat SSE error codes use underscores", async () => {
  const w = setup();
  w.deps.claude = async () => { throw new Error("boom"); };
  const ev = await events(await H.makeChatHandler(w.deps)(req("/api/console/chat", { method: "POST", body: { agent: AGENT.name, messages: [{ role: "user", content: "hi" }] } }), ctx));
  for (const e of ev.filter((x) => x.type === "error")) assert.match(e.code, CODE_RE);
});

// ---- T3-3: Garnet's sse() / requestIdOf ----
test("T3-3: chat streams with Garnet's SSE headers; an unsafe context.requestId is replaced, never echoed", async () => {
  const w = setup();
  const res = await H.makeChatHandler(w.deps)(req("/api/console/chat", { method: "POST", body: { agent: AGENT.name, messages: [{ role: "user", content: "hi" }] } }), ctx);
  assert.match(res.headers.get("content-type"), /^text\/event-stream/);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("x-accel-buffering"), "no");
  assert.equal(res.headers.get("access-control-allow-origin"), null);
  await res.text();
  const odd = await H.makeAgentsHandler(setup({ fail: 401 }).deps)(req("/api/console/agents"), { requestId: "<script>\r\n" });
  const b = await odd.json();
  assert.match(b.requestId, /^[A-Za-z0-9_-]{1,64}$/);
  assert.notEqual(b.requestId, "<script>\r\n");
});

test("T3-3: body rules still apply through readJsonBody (JSON only, byte caps)", async () => {
  const w = setup();
  const h = H.makeChatHandler(w.deps);
  const plain = new Request("https://news-pitch-desk.netlify.app/api/console/chat", { method: "POST", body: "{}", headers: { "content-type": "text/plain" } });
  assert.equal((await h(plain, ctx)).status, 415);
  const big = new Request("https://news-pitch-desk.netlify.app/api/console/chat", { method: "POST", body: JSON.stringify({ agent: AGENT.name, pad: "x".repeat(H.CHAT_BODY_MAX_BYTES) }), headers: { "content-type": "application/json" } });
  const r = await h(big, ctx);
  assert.deepEqual([r.status, (await r.json()).code], [413, "bad_request"]);
});

// ---- T3-4: one audit writer, routes labelled, no invented role ----
test("T3-4: proposals.mts uses Garnet's audit.mts writer (one writer for the app)", () => {
  assert.equal(P.writeAudit, A.writeAudit);
  assert.equal(P.recentAudit, A.recentAudit);
});

test("T3-4: each console route passes its own auth-audit label; role is never invented", async () => {
  const w = setup();
  const p = await seed(w);
  const ph = H.makeProposalsHandler(w.deps);
  await H.makeAgentsHandler(w.deps)(req("/api/console/agents"), ctx);
  await ph(req("/api/console/proposals"), ctx);
  await ph(req("/api/console/history"), ctx);
  await ph(req(`/api/console/proposals/${p.id}/reject`, { method: "POST", body: {} }), ctx);
  await ph(req(`/api/console/proposals/${p.id}/approve`, { method: "POST", body: {} }), ctx);
  assert.deepEqual(w.rec.routes, ["console-chat", "console-agents", "console-proposals", "console-history", "console-reject", "console-approve"]);

  const nr = setup({ role: null });
  const p2 = await seed(nr);
  nr.deps.github = () => { throw new Error("not configured"); };
  await H.makeProposalsHandler(nr.deps)(req(`/api/console/proposals/${p2.id}/approve`, { method: "POST", body: {} }), ctx);
  const entries = await A.recentAudit(nr.s.audit);
  const refused = entries.find((e) => e.reason === "github-not-configured");
  assert.deepEqual(JSON.parse(JSON.stringify(refused.actor)), { userId: SA.userId });
  assert.ok(!JSON.stringify(entries).includes("\"unknown\""), "no invented role");
  assert.ok(entries.every((e) => e.ipHash === IPH));
});

// ---- T3-5: requestId on auth failures ----
test("T3-5: auth failures carry the request id", async () => {
  const w = setup({ fail: 403 });
  const r = await H.makeProposalsHandler(w.deps)(req("/api/console/history"), ctx);
  assert.equal(r.status, 403);
  assert.deepEqual(w.rec.failRids, ["req-123"]);
  assert.equal((await r.json()).requestId, "req-123");
});

// ---- T3-6: IP hash via audit.mts (Netlify.env first, then process.env) ----
test("T3-6: production ipHash uses audit.mts hashIp (Netlify.env, then process.env); null without a secret", () => {
  const secretA = "a".repeat(40), secretB = "b".repeat(40);
  const saved = process.env.SESSION_SECRET, savedNetlify = globalThis.Netlify;
  try {
    const d = H.productionConsoleDeps([], {});
    delete process.env.SESSION_SECRET; delete globalThis.Netlify;
    assert.equal(d.ipHash({ ip: "203.0.113.9" }), null);
    process.env.SESSION_SECRET = secretA;
    assert.equal(d.ipHash({ ip: "203.0.113.9" }), A.hashIp("203.0.113.9", secretA));
    globalThis.Netlify = { env: { get: (n) => (n === "SESSION_SECRET" ? secretB : undefined) } };
    assert.equal(d.ipHash({ ip: "203.0.113.9" }), A.hashIp("203.0.113.9", secretB));
    assert.equal(d.ipHash({}), null);
  } finally {
    if (saved === undefined) delete process.env.SESSION_SECRET; else process.env.SESSION_SECRET = saved;
    if (savedNetlify === undefined) delete globalThis.Netlify; else globalThis.Netlify = savedNetlify;
  }
});

// ---- T3-7: kill-switch flag fails closed on doubt ----
test("T3-7: no flag = on; {enabled:true} = on; anything else that exists = off; env must be exactly 'true'", async () => {
  const cases = [[undefined, true], [{ enabled: true, at: 1 }, true], [{ enabled: false }, false], [{ enabled: "false" }, false],
    [{ enabled: "true" }, false], [{ enabled: 1 }, false], [{}, false], [null, false], ["on", false], [[true], false]];
  for (const [flag, want] of cases) {
    const s = fakeStore();
    if (flag !== undefined) await s.setJSON(P.KILL_SWITCH_KEY, flag);
    assert.equal(await P.consoleEnabled(ENV, s), want, JSON.stringify(flag));
    assert.equal(await P.consoleEnabled({ CONSOLE_ENABLED: "TRUE" }, s), false);
  }
  const broken = { getWithMetadata: async () => { throw new Error("down"); }, setJSON: async () => ({ modified: false }) };
  assert.equal(await P.consoleEnabled(ENV, broken), false, "read error fails closed");
});

// ---- G3-2: proposalForStepUp refuses before the owner spends a code ----
async function seedRaw(store, over = {}) {
  const p = { id: "p_AAAAAAAAAAAAAAAAAAAA", agent: "qa-engineer", path: "docs/new.md", content: "x\n", contentHash: P.sha256("x\n"), baseSha: null, baseText: null,
    diff: "", stats: {}, size: 2, summary: "s", rationale: "", status: "pending", createdAt: T, createdBy: { userId: SA.userId, role: "super_admin" }, ...over };
  await store.setJSON(`proposals/${p.id}`, p);
  return p;
}
test("G3-2: proposalForStepUp answers refused for a stored denied path and cap-full when the month is used up", async () => {
  const proposals = fakeStore(), counters = fakeStore();
  const p = await seedRaw(proposals);
  assert.deepEqual(await P.proposalForStepUp(proposals, p.id, T, { counters }), { ok: true, contentHash: p.contentHash });
  const full = Array.from({ length: MONTHLY_LIMIT }, (_, i) => `p_${String(i).padStart(20, "B")}`);
  await counters.setJSON(capKey(T), { ids: full });
  assert.deepEqual(await P.proposalForStepUp(proposals, p.id, T, { counters }), { ok: false, reason: "cap-full" });
  assert.deepEqual(await P.proposalForStepUp(proposals, p.id, T), { ok: true, contentHash: p.contentHash }, "no counters passed: cap not checked (approve still checks it)");
  await counters.setJSON(capKey(T), { ids: [...full.slice(1), p.id] });
  assert.equal((await P.proposalForStepUp(proposals, p.id, T, { counters })).ok, true, "a slot already held by this proposal is not 'full'");

  const denied = fakeStore();
  const d = await seedRaw(denied, { path: "netlify.toml" });
  assert.deepEqual(await P.proposalForStepUp(denied, d.id, T, { counters: fakeStore() }), { ok: false, reason: "refused" });
  const folder = fakeStore();
  const f = await seedRaw(folder, { path: "docs/05-x/y.md" });
  assert.deepEqual(await P.proposalForStepUp(folder, f.id, T), { ok: false, reason: "refused" }, "R3-5 prefix deny applies here too");
  // every reason has at most one hyphen (Garnet maps them with reason.replace("-", "_"))
  for (const r of ["not-found", "not-pending", "expired", "refused", "cap-full"]) assert.ok(r.split("-").length <= 2, r);
});

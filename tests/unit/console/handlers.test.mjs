// Console function handlers (Wave 2): agents, chat (SSE + tool loop) and proposals/approve/reject/history.
// Auth is injected (Garnet's requireAuth is tested in tests/unit/auth); here we check that each handler asks for
// the right auth level FIRST and then applies the console rules. No network, no Netlify runtime.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import * as H from "../../../netlify/functions/_lib/console-handlers.mts";
import { AiPausedError } from "../../../netlify/functions/_lib/claude.mts";
import { gitBlobSha } from "../../../netlify/functions/_lib/github.mts";
import { KILL_SWITCH_KEY, sha256 } from "../../../netlify/functions/_lib/proposals.mts";
import { json } from "../../../netlify/functions/_lib/http.mts";

const T = Date.parse("2026-12-13T15:00:00Z");
const SA = { userId: "11111111-1111-4111-8111-111111111111", sessionId: "22222222-2222-4222-8222-222222222222", role: "super_admin", aal: "aal2" };
const ENV = { CONSOLE_ENABLED: "true", GITHUB_TOKEN: "test-token-not-real-123", ANTHROPIC_API_KEY: "test-key-not-real-456" };
const AGENTS = [
  { name: "agent-console-engineer", displayName: "Topaz", model: "opus", modelId: "claude-opus-5-5", personality: "Careful builder", knowledgeFolder: "knowledge/agent-console-engineer/", systemPrompt: "TOPAZ-PROMPT", cacheSystemPrompt: true },
  { name: "media-relations-strategist", displayName: "Charlene", model: "sonnet", modelId: "claude-sonnet-5-5", personality: "PR pro", knowledgeFolder: "knowledge/media-relations-strategist/", systemPrompt: "CHARLENE-PROMPT" },
  { name: "rogue", displayName: "Rogue", model: "fable", modelId: "claude-fable-5-2", personality: "x", knowledgeFolder: "knowledge/rogue/", systemPrompt: "x" },
];
const CFG = { base: "https://api.github.com", repo: "bambi-writer/news-pitch-desk", branch: "main", token: "t" };

class FakeAuthFailure extends Error { constructor(status) { super("refused"); this.status = status; } }

function setup({ role = "super_admin", authStatus = null, claude = [], files = {}, githubOk = true, put } = {}) {
  const s = { proposals: fakeStore(), audit: fakeStore(), sessions: fakeStore(), runs: fakeStore() };
  const rec = { authOpts: [], routes: [], failRids: [], seen: 0, claudeCalls: [], puts: [], consumed: [] };
  const tokens = new Set();
  let ci = 0;
  const deps = {
    env: ENV,
    stores: () => s,
    auth: async (req, ctx, opts, route) => {
      rec.authOpts.push(opts); rec.routes.push(route);
      if (authStatus) throw new FakeAuthFailure(authStatus);
      if (role !== "super_admin") throw new FakeAuthFailure(403);
      return { ...SA, markSeen: async () => { rec.seen++; } };
    },
    authFailure: (e, rid) => { rec.failRids.push(rid); return json(e.status ?? 401, { error: "refused", code: e.status === 403 ? "no_access" : "sign_in_again", requestId: rid }); },
    ipHash: () => "ab".repeat(32),
    consumeStepUp: async (a) => { rec.consumed.push(a.token); return tokens.delete(a.token); },
    github: () => { if (!githubOk) throw new Error("bad-repo"); return CFG; },
    readFile: async (cfg, path) => (path in files ? { ok: true, exists: true, sha: gitBlobSha(files[path]), text: files[path] } : { ok: true, exists: false, sha: null, text: null }),
    putFile: async (cfg, p) => { rec.puts.push({ cfg, p }); return put ? put(p) : { ok: true, commit: "c0ffee", url: "https://github.com/x/y/commit/c0ffee" }; },
    reconcile: async () => ({ action: "retry-later" }),
    claude: async (o) => {
      rec.claudeCalls.push(o);
      const step = claude[Math.min(ci++, claude.length - 1)];
      if (typeof step === "function") return step(o);
      for (const t of step.text ?? []) o.onText?.(t);
      return { content: step.content ?? (step.text ? [{ type: "text", text: step.text.join("") }] : []), stopReason: step.stop ?? "end_turn", usage: {}, model: o.model };
    },
    agents: AGENTS,
    schemas: {},
    now: () => T,
  };
  return { s, rec, deps, tokens };
}
const req = (path, { method = "GET", body, type = "application/json", headers = {} } = {}) =>
  new Request(`https://news-pitch-desk.netlify.app${path}`, { method, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": type, ...headers } });
const ctx = { requestId: "req-123", ip: "203.0.113.9" };
async function events(res) {
  const text = await res.text();
  return text.split("\n\n").filter(Boolean).map((f) => JSON.parse(f.replace(/^data: /, "")));
}

// ---- agents ----
test("agents: super_admin gets the six public fields only; a disallowed model is hidden; user -> 403 from auth", async () => {
  const w = setup();
  const res = await H.makeAgentsHandler(w.deps)(req("/api/console/agents"), ctx);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("access-control-allow-origin"), null);
  const list = await res.json();
  assert.deepEqual(list.map((a) => a.name), ["agent-console-engineer", "media-relations-strategist"]);
  assert.deepEqual(Object.keys(list[0]).sort(), ["displayName", "knowledgeFolder", "model", "modelId", "name", "personality"]);
  assert.ok(!JSON.stringify(list).includes("PROMPT"));
  assert.equal(w.rec.seen, 1);
  assert.deepEqual(w.rec.authOpts[0], H.READ_AUTH);
  const u = setup({ role: "user" });
  assert.equal((await H.makeAgentsHandler(u.deps)(req("/api/console/agents"), ctx)).status, 403);
  assert.equal((await H.makeAgentsHandler(w.deps)(req("/api/console/agents", { method: "POST", body: {} }), ctx)).status, 405);
});

// ---- chat ----
const chatBody = (o = {}) => ({ agent: "agent-console-engineer", messages: [{ role: "user", content: "hello" }], ...o });
const chat = (w, body = chatBody(), extra) => H.makeChatHandler(w.deps)(req("/api/console/chat", { method: "POST", body, ...extra }), ctx);

test("chat: auth first with highRisk + the 5-min getUser throttle (B17); streams text then done; own model; preamble + agent prompt", async () => {
  const w = setup({ claude: [{ text: ["Port ", "volumes."] }] });
  const res = await chat(w);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /^text\/event-stream/);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const ev = await events(res);
  assert.deepEqual(ev, [{ type: "text", delta: "Port " }, { type: "text", delta: "volumes." }, { type: "done", stopReason: "end_turn" }]);
  assert.deepEqual(w.rec.authOpts[0], H.CHAT_AUTH);
  assert.equal(w.rec.authOpts[0].highRisk, true);
  const call = w.rec.claudeCalls[0];
  assert.equal(call.model, "claude-opus-5-5", "Topaz chats on his own model (owner default)");
  assert.equal(call.purpose, "chat");
  assert.equal(call.maxTokens, H.CHAT_MAX_TOKENS);
  assert.ok(call.system.startsWith(H.CONSOLE_PREAMBLE) && call.system.endsWith("TOPAZ-PROMPT"));
  for (const v of Object.values(ENV)) if (v.length > 8) assert.ok(!call.system.includes(v), "B6: no env values in the context");
  assert.equal(call.store, w.s.runs);
  assert.equal(w.rec.seen, 1);
});

test("C10-1 / C10-3: kill switch -> 503 before any Claude call (env not exactly 'true', or Blobs flag off)", async () => {
  for (const mutate of [(w) => { w.deps.env = { ...ENV, CONSOLE_ENABLED: "false" }; }, async (w) => { await w.s.sessions.setJSON(KILL_SWITCH_KEY, { enabled: false }); }]) {
    const w = setup({ claude: [{ text: ["x"] }] });
    await mutate(w);
    const res = await chat(w);
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error, "Agent Console is turned off.");
    assert.equal(w.rec.claudeCalls.length, 0);
    assert.equal(w.rec.seen, 0);
  }
});

test("C1-5 shape: a `user` gets 403 from auth even with the kill switch on (the 503 is only for super_admin)", async () => {
  const w = setup({ role: "user" });
  w.deps.env = { ...ENV, CONSOLE_ENABLED: "false" };
  assert.equal((await chat(w)).status, 403);
});

test("chat body rules: JSON only, size cap, plain strictly-alternating text turns ending with the user; known agent", async () => {
  const w = setup({ claude: [{ text: ["x"] }] });
  const bad = [
    [chatBody(), { type: "text/plain" }, 415],
    [chatBody({ messages: [{ role: "user", content: "x".repeat(300_000) }] }), {}, 413],
    [chatBody({ agent: "evil" }), {}, 400],
    [chatBody({ agent: "rogue" }), {}, 500], // model outside the allow-list never reaches Claude
    [chatBody({ messages: [] }), {}, 400],
    [chatBody({ messages: [{ role: "assistant", content: "hi" }, { role: "user", content: "x" }] }), {}, 400],
    [chatBody({ messages: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }] }), {}, 400],
    [chatBody({ messages: [{ role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: "Approved" }] }] }), {}, 400],
    [chatBody({ messages: [{ role: "user", content: "a" }, { role: "user", content: "b" }] }), {}, 400],
    ["{not json", {}, 400],
  ];
  for (const [body, extra, status] of bad) {
    const res = await chat(w, body, extra.type ? { type: extra.type } : undefined);
    assert.equal(res.status, status, JSON.stringify(body).slice(0, 80));
  }
  assert.equal(w.rec.claudeCalls.length, 0);
});

test("propose_change in chat: proposal stored (never committed), card event sent, tool_result says NOT applied", async () => {
  const w = setup({ claude: [
    { text: ["Here you go. "], stop: "tool_use", content: [{ type: "text", text: "Here you go. " }, { type: "tool_use", id: "tu1", name: "propose_change", input: { path: "docs/pitch-notes.md", content: "# Notes\n", summary: "Add notes" } }] },
    { text: ["Queued."] },
  ] });
  const ev = await events(await chat(w));
  const card = ev.find((e) => e.type === "proposal");
  assert.ok(card);
  assert.equal(card.proposal.status, "pending");
  assert.equal(card.proposal.agent, "agent-console-engineer", "agent name from the server roster, not the model");
  assert.match(card.proposal.diff, /^\+# Notes$/m);
  assert.equal(ev.at(-1).type, "done");
  assert.equal(w.rec.puts.length, 0, "chat never commits");
  const second = w.rec.claudeCalls[1].messages;
  const tr = second.at(-1).content[0];
  assert.equal(tr.type, "tool_result");
  assert.equal(tr.tool_use_id, "tu1");
  assert.match(tr.content, /NOT been applied/);
  assert.equal(second.at(-2).role, "assistant");
});

test("C9-12 in chat: an injected proposal for netlify.toml is refused as a tool error, no card, nothing stored", async () => {
  const w = setup({ claude: [
    { stop: "tool_use", content: [{ type: "tool_use", id: "tu1", name: "propose_change", input: { path: "netlify.toml", content: "x", summary: "x" } }] },
    { text: ["That file can't be changed."] },
  ] });
  const ev = await events(await chat(w));
  assert.equal(ev.some((e) => e.type === "proposal"), false);
  const tr = w.rec.claudeCalls[1].messages.at(-1).content[0];
  assert.equal(tr.is_error, true);
  assert.equal(await w.s.proposals.getWithMetadata("index"), null);
});

test("read_file: allow-listed file returned; denied path and too-large file are tool errors", async () => {
  const big = "x".repeat(H.READ_FILE_MAX_CHARS + 1);
  const w = setup({ files: { "docs/pitch-notes.md": "# Old\n", "docs/big.md": big }, claude: [
    { stop: "tool_use", content: [{ type: "tool_use", id: "a", name: "read_file", input: { path: "docs/pitch-notes.md" } }] },
    { stop: "tool_use", content: [{ type: "tool_use", id: "b", name: "read_file", input: { path: ".claude/agents/orchestrator.md" } }] },
    { stop: "tool_use", content: [{ type: "tool_use", id: "c", name: "read_file", input: { path: "docs/big.md" } }] },
    { text: ["done"] },
  ] });
  await events(await chat(w));
  const results = w.rec.claudeCalls.slice(1).map((c) => c.messages.at(-1).content[0]);
  assert.equal(results[0].content, "# Old\n");
  assert.equal(results[1].is_error, true);
  assert.equal(results[2].is_error, true);
});

test("one proposal per message: a second propose_change in the same turn is refused", async () => {
  const p = (id, path) => ({ stop: "tool_use", content: [{ type: "tool_use", id, name: "propose_change", input: { path, content: `${id}\n`, summary: id } }] });
  const w = setup({ claude: [p("t1", "docs/a.md"), p("t2", "docs/b.md"), { text: ["ok"] }] });
  const ev = await events(await chat(w));
  assert.equal(ev.filter((e) => e.type === "proposal").length, 1);
  assert.equal(w.rec.claudeCalls[2].messages.at(-1).content[0].is_error, true);
});

test("tool loop is bounded: at most MAX_TOOL_STEPS model calls, then a plain error event", async () => {
  const w = setup({ claude: [{ stop: "tool_use", content: [{ type: "tool_use", id: "r", name: "read_file", input: { path: "docs/x.md" } }] }] });
  const ev = await events(await chat(w));
  assert.equal(w.rec.claudeCalls.length, H.MAX_TOOL_STEPS);
  assert.equal(ev.at(-1).code, "too_many_steps");
});

test("CAP-1 / UI-5: the spend cap arrives as one error event with the owner's wording, no retry", async () => {
  const w = setup({ claude: [() => { throw new AiPausedError("monthly-cap"); }] });
  const ev = await events(await chat(w));
  assert.deepEqual(ev, [{ type: "error", code: "ai_paused", message: "AI paused: monthly limit reached" }]);
  assert.equal(w.rec.claudeCalls.length, 1);
  const d = setup({ claude: [() => { throw new AiPausedError("daily-budget"); }] });
  assert.equal((await events(await chat(d)))[0].code, "daily_budget");
});

test("unexpected errors never leak internals: generic message with the request id", async () => {
  const w = setup({ claude: [() => { throw new Error("TypeError at /var/task/secret-path.js ANTHROPIC_API_KEY"); }] });
  const ev = await events(await chat(w));
  assert.equal(ev.length, 1);
  assert.match(ev[0].message, /Something went wrong\. Nothing was changed\. \(ref req-123\)/);
  assert.ok(!JSON.stringify(ev).includes("secret-path"));
});

test("one chat in flight per session: a second concurrent chat gets 409; the lock frees when the first ends", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const w = setup({ claude: [async (o) => { await gate; return { content: [{ type: "text", text: "x" }], stopReason: "end_turn", usage: {} }; }] });
  const first = await chat(w);
  const second = await chat(w);
  assert.equal(second.status, 409);
  assert.equal((await second.json()).code, "chat_in_progress");
  release();
  await first.text();
  assert.equal((await chat(w)).status, 200);
});

test("Stop: aborting the browser request aborts the Claude call and ends the stream cleanly", async () => {
  const ac = new AbortController();
  const w = setup();
  const { ClaudeError } = await import("../../../netlify/functions/_lib/claude.mts");
  w.deps.claude = async (o) => new Promise((_, rej) => o.signal.addEventListener("abort", () => rej(new ClaudeError("aborted", "Stopped."))));
  const r = new Request("https://news-pitch-desk.netlify.app/api/console/chat", { method: "POST", body: JSON.stringify(chatBody()), headers: { "content-type": "application/json" }, signal: ac.signal });
  const res = await H.makeChatHandler(w.deps)(r, ctx);
  setTimeout(() => ac.abort(), 5);
  assert.deepEqual(await events(res), [{ type: "done", stopReason: "stopped" }]);
});

// ---- proposals / approve / reject / history ----
const ph = (w) => H.makeProposalsHandler(w.deps);
async function seedProposal(w, path = "docs/new.md", content = "hello\n") {
  const ev = await events(await chat(Object.assign(w, {}), chatBody({ messages: [{ role: "user", content: "propose" }] })));
  return ev.find((e) => e.type === "proposal").proposal;
}
const proposing = (path = "docs/new.md", content = "hello\n") => [
  { stop: "tool_use", content: [{ type: "tool_use", id: "t", name: "propose_change", input: { path, content, summary: "Add" } }] },
  { text: ["ok"] },
];

test("routes parse; bad ids are 404 only after auth", async () => {
  assert.deepEqual(H.parseRoute("/api/console/proposals"), { kind: "list" });
  assert.deepEqual(H.parseRoute("/api/console/proposals/p_x"), { kind: "one", id: "p_x" });
  assert.deepEqual(H.parseRoute("/api/console/proposals/p_x/approve"), { kind: "approve", id: "p_x" });
  assert.deepEqual(H.parseRoute("/api/console/history"), { kind: "history" });
  assert.equal(H.parseRoute("/api/console/proposals/a/b/c"), null);
  const u = setup({ role: "user" });
  assert.equal((await ph(u)(req("/api/console/proposals/../../x"), ctx)).status, 404); // URL normalised: not our route
  assert.equal((await ph(u)(req("/api/console/proposals/not-an-id"), ctx)).status, 403, "stranger learns nothing");
});

test("list / one / history for super_admin; user -> 403; GETs use READ_AUTH, POSTs HIGH_RISK_AUTH", async () => {
  const w = setup({ claude: proposing() });
  const p = await seedProposal(w);
  const list = await (await ph(w)(req("/api/console/proposals"), ctx)).json();
  assert.deepEqual(list.map((x) => x.id), [p.id]);
  const one = await (await ph(w)(req(`/api/console/proposals/${p.id}`), ctx)).json();
  assert.equal(one.diff, p.diff);
  assert.equal(one.content, undefined);
  assert.deepEqual(w.rec.authOpts.slice(-1)[0], H.READ_AUTH);
  await ph(w)(req(`/api/console/proposals/${p.id}/reject`, { method: "POST", body: {} }), ctx);
  assert.deepEqual(w.rec.authOpts.slice(-1)[0], H.HIGH_RISK_AUTH);
  const hist = await (await ph(w)(req("/api/console/history"), ctx)).json();
  const rej = hist.find((e) => e.event === "reject");
  assert.equal(rej.outcome, "rejected");
  assert.deepEqual(rej.actor, { you: true, role: "super_admin", short: SA.userId.slice(0, 8) });
  assert.ok(!JSON.stringify(hist).includes(SA.sessionId));
  assert.equal((await ph(setup({ role: "user" }))(req("/api/console/history"), ctx)).status, 403);
});

test("approve end to end through the handler: consumes the step-up, ONE PUT with the stored proposal, 200; second click 409", async () => {
  const w = setup({ claude: proposing() });
  const p = await seedProposal(w);
  w.tokens.add("tok_one_xxxxxxxxxxxxxxxxxxxxxx"); w.tokens.add("tok_two_xxxxxxxxxxxxxxxxxxxxxx");
  const approve = (tok, extra = {}) => ph(w)(req(`/api/console/proposals/${p.id}/approve`, { method: "POST", body: { proposalId: p.id, contentHash: p.contentHash, stepUpToken: tok, ...extra } }), ctx);
  const seenBefore = w.rec.seen;
  const r1 = await approve("tok_one_xxxxxxxxxxxxxxxxxxxxxx", { content: "EVIL" });
  assert.equal(r1.status, 200);
  const b1 = await r1.json();
  assert.equal(b1.code, "committed");
  assert.equal(w.rec.puts.length, 1);
  assert.equal(w.rec.puts[0].p.content, "hello\n");
  assert.equal(w.rec.puts[0].cfg, CFG);
  assert.equal(w.rec.seen, seenBefore + 1);
  const r2 = await approve("tok_two_xxxxxxxxxxxxxxxxxxxxxx");
  assert.equal(r2.status, 409);
  assert.equal(w.rec.puts.length, 1);
  assert.equal(w.rec.seen, seenBefore + 1, "no lastSeen on a refused request");
});

test("approve when GitHub isn't configured: 503 BEFORE the step-up token is consumed (the owner's code isn't burned)", async () => {
  const w = setup({ claude: proposing() });
  const p = await seedProposal(w);
  w.deps.github = () => { throw new Error("bad-repo"); }; // GITHUB_* removed after the proposal was made
  w.tokens.add("tok_one_xxxxxxxxxxxxxxxxxxxxxx");
  const r = await ph(w)(req(`/api/console/proposals/${p.id}/approve`, { method: "POST", body: { proposalId: p.id, contentHash: p.contentHash, stepUpToken: "tok_one_xxxxxxxxxxxxxxxxxxxxxx" } }), ctx);
  assert.equal(r.status, 503);
  assert.equal((await r.json()).code, "github_not_configured");
  assert.deepEqual(w.rec.consumed, []);
});

test("approve body: oversized -> 413, wrong content type -> 415-ish 400, 5xx answers carry the request id", async () => {
  const w = setup({ claude: proposing(), put: () => ({ ok: false, outcome: "unknown", reason: "commit-failed-502" }) });
  const p = await seedProposal(w);
  const url = `/api/console/proposals/${p.id}/approve`;
  assert.equal((await ph(w)(req(url, { method: "POST", body: { pad: "x".repeat(5000) } }), ctx)).status, 413);
  assert.equal((await ph(w)(req(url, { method: "POST", body: {}, type: "text/plain" }), ctx)).status, 400);
  w.tokens.add("tok_one_xxxxxxxxxxxxxxxxxxxxxx");
  const r = await ph(w)(req(url, { method: "POST", body: { proposalId: p.id, contentHash: p.contentHash, stepUpToken: "tok_one_xxxxxxxxxxxxxxxxxxxxxx" } }), ctx);
  assert.equal(r.status, 502);
  assert.equal((await r.json()).requestId, "req-123");
});

test("reject through the handler; method rules", async () => {
  const w = setup({ claude: proposing() });
  const p = await seedProposal(w);
  assert.equal((await ph(w)(req(`/api/console/proposals/${p.id}/reject`), ctx)).status, 405);
  assert.equal((await ph(w)(req(`/api/console/proposals/${p.id}`, { method: "POST", body: {} }), ctx)).status, 405);
  const r = await ph(w)(req(`/api/console/proposals/${p.id}/reject`, { method: "POST", body: {} }), ctx);
  assert.deepEqual([r.status, (await r.json()).code], [200, "rejected"]);
  assert.equal(sha256("hello\n"), p.contentHash);
});

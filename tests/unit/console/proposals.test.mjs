// proposals.mts: the Approve vault door. Rows from docs/test-plans/console-approve-security.md:
// C1 (order, refusals leave pending), C4-5/C4-6, C6 (lock, double click, TTL, cap, refused-after-lock, reject races,
// reconcile), C9-6..C9-14 and C9-20/21 (content + stored-path checks), C10 (kill switch), S-1 wiring, S-8 (audit hygiene).
// Auth (Fetch-Metadata, bearer, ES256, session, role, aal2, getUser) runs BEFORE runApprove in the Wave 2 wrapper
// via Garnet's requireAuth; its order is tested in tests/unit/auth. Everything from the kill switch on is here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import * as P from "../../../netlify/functions/_lib/proposals.mts";
import { gitBlobSha } from "../../../netlify/functions/_lib/github.mts";
import { capKey, MONTHLY_LIMIT } from "../../../netlify/functions/_lib/approve-cap.mts";

const IPH = "ab".repeat(32); // a real HMAC-shaped hex hash (audit.mts drops anything else)
const T = Date.parse("2026-12-13T15:00:00Z");
const ACTOR = { userId: "11111111-1111-4111-8111-111111111111", role: "super_admin" };
const AUTH = { ...ACTOR, sessionId: "22222222-2222-4222-8222-222222222222" };
const ENV = { CONSOLE_ENABLED: "true", GITHUB_TOKEN: "test-token-not-real-123", ANTHROPIC_API_KEY: "test-key-not-real-456" };
const SCHEMAS = {
  "config/beats.json": { type: "object", additionalProperties: false, required: ["beats"], properties: { beats: { type: "array", items: { type: "string", maxLength: 40 } } } },
};
const OLD = "# Pitch notes\n\nUse `<link rel=\"manifest\">` as an example.\n";

// Spy store: records every operation by key, wraps the shared fake.
function spyStore(name, log) {
  const s = fakeStore();
  return {
    raw: s,
    async getWithMetadata(k, o) { log.push(`${name}.get:${k}`); return s.getWithMetadata(k, o); },
    async setJSON(k, v, o) { log.push(`${name}.set:${k}`); return s.setJSON(k, v, o); },
  };
}
function world({ files = {}, put, consume } = {}) {
  const log = [];
  const stores = { proposals: spyStore("proposals", log), audit: spyStore("audit", log), counters: spyStore("counters", log) };
  const puts = [];
  const readFile = async (path) => (path in files ? { ok: true, exists: true, sha: gitBlobSha(files[path]), text: files[path] } : { ok: true, exists: false, sha: null, text: null });
  const putFile = async (p) => { log.push("github.put"); puts.push(p); return put ? put(p) : { ok: true, commit: `c${puts.length}`, url: null }; };
  const tokens = new Map(); // token -> binding (single use)
  const consumeStepUp = consume ?? (async (a) => {
    log.push("stepup.consume");
    const b = tokens.get(a.token);
    if (!b || b.used || b.userId !== a.userId || b.sessionId !== a.sessionId || b.proposalId !== a.proposalId || b.contentHash !== a.contentHash) return false;
    b.used = true; return true;
  });
  const mint = (proposalId, contentHash, extra = {}) => { const t = `tok_${Math.random().toString(36).slice(2)}xxxxxxxxxxxxxxxxxxxx`; tokens.set(t, { userId: AUTH.userId, sessionId: AUTH.sessionId, proposalId, contentHash, ...extra }); return t; };
  let now = T;
  const clock = { now: () => now, set: (t) => { now = t; } };
  const create = (input, agent = "media-relations-strategist", env = ENV) =>
    P.createProposal(agent, input, { stores, readFile, actor: ACTOR, sessionId: AUTH.sessionId, env, schemas: SCHEMAS, now: clock.now() });
  const approve = (id, body, env = ENV) => P.runApprove(id, body, AUTH, { stores, env, consumeStepUp, putFile, schemas: SCHEMAS, now: clock.now, ipHash: IPH });
  const reject = (id, env = ENV) => P.runReject(id, AUTH, { stores, env, now: clock.now });
  const load = async (id) => (await stores.proposals.raw.getWithMetadata(`proposals/${id}`))?.data;
  const audit = async () => (await stores.audit.raw.getWithMetadata("recent"))?.data.entries ?? [];
  const body = (p, extra = {}) => ({ proposalId: p.id, contentHash: p.contentHash, stepUpToken: mint(p.id, p.contentHash), ...extra });
  return { log, stores, puts, mint, clock, create, approve, reject, load, audit, body };
}
const input = (o = {}) => ({ path: "docs/pitch-notes.md", content: OLD + "\nNew paragraph.\n", summary: "Add a paragraph", rationale: "Clearer", ...o });

test("propose_change tool: proposal stored as pending with server-built diff; nothing committed", async () => {
  const w = world({ files: { "docs/pitch-notes.md": OLD } });
  const r = await w.create(input());
  assert.equal(r.ok, true);
  assert.match(r.toolResult, /NOT been applied/);
  assert.equal(r.proposal.status, "pending");
  assert.match(r.proposal.diff, /^\+New paragraph\.$/m);
  assert.equal(r.proposal.content, undefined, "public view has no raw content");
  assert.equal(w.puts.length, 0);
  const stored = await w.load(r.proposal.id);
  assert.equal(stored.baseSha, gitBlobSha(OLD));
  assert.equal(stored.createdBy.userId, ACTOR.userId);
  assert.equal(P.PROPOSE_CHANGE_TOOL.input_schema.required.join(), "path,content,summary");
});

test("C9-12 / C9-21: prompt-injected proposals to denied paths are refused at proposal time, audited, nothing pending", async () => {
  const w = world();
  for (const path of ["netlify.toml", "docs/07-agent-console-security.md", ".github/workflows/x.yml", "docs/how-to-set-up-supabase-auth.md", "supabase/migrations/a.sql", "docs%2fx.md"]) {
    const r = await w.create(input({ path }));
    assert.equal(r.ok, false, path);
    assert.match(r.toolResult, /refused/i);
  }
  const a = await w.audit();
  assert.equal(a.length, 6);
  assert.ok(a.every((e) => e.outcome === "refused" && e.event === "propose"));
  assert.equal((await w.stores.proposals.raw.getWithMetadata("index")), null, "no proposal stored");
});

test("C9-6..C9-8, C9-14: content checks at proposal time", async () => {
  const w = world({ files: { "config/beats.json": '{"beats":["ports"]}\n', "docs/pitch-notes.md": OLD } });
  const cases = [
    [{ path: "config/beats.json", content: "{not json" }, "bad-json"],
    [{ path: "config/beats.json", content: '{"beats":[1]}' }, "schema"],
    [{ path: "config/outlets.json", content: "{}" }, "no-schema"], // fail closed without a schema
    [{ content: "key: sk-ant-api03-abc" }, "secret"],
    [{ content: "token ghp_abcdefghij" }, "secret"],
    [{ content: "github_pat_11ABC" }, "secret"],
    [{ content: "-----BEGIN PRIVATE KEY-----" }, "secret"],
    [{ content: `oops ${ENV.GITHUB_TOKEN}` }, "secret"],
    [{ content: "x".repeat(200 * 1024 + 1) }, "too-large"],
    [{ content: "bad \ud800 surrogate" }, "not-utf8"],
    [{ content: "bell \u0007" }, "control-chars"],
    [{ content: OLD + '<script src="https://evil.example/x.js"></script>\n' }, "active-content"],
    [{ content: OLD + "[click](javascript:alert(1))\n" }, "active-content"],
    [{ content: OLD + '<img src=x onerror="alert(1)">\n' }, "active-content"],
    [{ content: OLD }, "no-change"],
  ];
  for (const [o, reason] of cases) assert.equal((await w.create(input(o))).reason, reason, JSON.stringify(o).slice(0, 60));
  // lines that already exist in the base file are not new: a doc may keep quoting <link rel="manifest">
  assert.equal((await w.create(input())).ok, true);
  assert.equal((await w.create(input({ path: "config/beats.json", content: '{"beats":["ports","banking"]}\n' }))).ok, true);
});

test("C9-9: an existing entry that is not a regular file is refused", async () => {
  const w = world();
  const r = await P.createProposal("qa-engineer", input(), { stores: w.stores, readFile: async () => ({ ok: false, reason: "not-a-file" }), actor: ACTOR, env: ENV, now: T });
  assert.equal(r.reason, "not-a-file");
});

test("unknown agent (not in the server roster) cannot propose", async () => {
  assert.equal((await world().create(input(), "evil-bot")).reason, "unknown-agent");
});

test("C1-1: happy path order after auth: kill switch, step-up consume, strong load, cap pre-check, LOCK, reserve, PUT", async () => {
  const w = world({ files: { "docs/pitch-notes.md": OLD } });
  const { proposal: p } = await w.create(input());
  w.log.length = 0;
  const r = await w.approve(p.id, w.body(p));
  assert.equal(r.status, 200);
  assert.equal(r.body.code, "committed");
  const seq = w.log.filter((x) => !x.startsWith("audit."));
  const idx = (s) => seq.findIndex((x) => x.startsWith(s));
  const order = ["counters.get:console-enabled", "stepup.consume", `proposals.get:proposals/${p.id}`, `counters.get:${capKey(T)}`, `proposals.set:proposals/${p.id}`, `counters.set:${capKey(T)}`, "github.put"];
  for (let i = 1; i < order.length; i++) assert.ok(idx(order[i - 1]) < idx(order[i]), `${order[i - 1]} before ${order[i]}: ${seq.join(" > ")}`);
  assert.equal(seq.filter((x) => x === "github.put").length, 1);
  const stored = await w.load(p.id);
  assert.equal(stored.status, "committed");
  assert.equal(stored.commitSha, "c1");
  assert.equal(w.puts[0].baseSha, gitBlobSha(OLD), "C4-1: PUT uses the stored baseSha");
});

test("C1-2: each pre-lock refusal stops there (no later step), proposal stays pending, audited", async () => {
  const w = world({ files: { "docs/pitch-notes.md": OLD } });
  const { proposal: p } = await w.create(input());
  const cases = [
    ["kill switch env", () => w.approve(p.id, w.body(p), { ...ENV, CONSOLE_ENABLED: "false" }), 503, "console_off", []],
    ["bad id", () => w.approve("nope", w.body(p)), 400, "bad_request", []],
    ["body not an object", () => w.approve(p.id, "x"), 400, "bad_request", []],
    ["id mismatch", () => w.approve(p.id, w.body(p, { proposalId: "p_BBBBBBBBBBBBBBBBBBBB" })), 400, "id_mismatch", []],
    ["bad token", () => w.approve(p.id, { proposalId: p.id, contentHash: p.contentHash, stepUpToken: "tok_forgedxxxxxxxxxxxxxxxxxx" }), 403, "step_up", ["stepup.consume"]],
    ["token for other hash", () => w.approve(p.id, { proposalId: p.id, contentHash: "0".repeat(64), stepUpToken: w.mint(p.id, p.contentHash) }), 403, "step_up", ["stepup.consume"]],
  ];
  for (const [name, run, status, code, allowed] of cases) {
    w.log.length = 0;
    const r = await run();
    assert.deepEqual([r.status, r.body.code], [status, code], name);
    const steps = w.log.filter((x) => !x.startsWith("audit.") && x !== "counters.get:console-enabled");
    assert.deepEqual(steps, allowed, `${name}: no later step ran`);
    assert.equal((await w.load(p.id)).status, "pending", name);
  }
  assert.equal(w.puts.length, 0);
  assert.ok((await w.audit()).some((e) => e.event === "approve" && e.reason === "step-up"));
});

test("C1-3 / S-1: a consumed step-up token is single use; reuse is refused", async () => {
  const w = world();
  const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
  const b = w.body(p);
  assert.equal((await w.approve(p.id, b)).status, 200);
  const again = await w.approve(p.id, b);
  assert.deepEqual([again.status, again.body.code], [403, "step_up"]);
  assert.equal(w.puts.length, 1);
});

test("C1-3: token consumed, then the proposal turns out not pending -> refused, no lock, no PUT", async () => {
  const w = world();
  const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
  await w.reject(p.id);
  const r = await w.approve(p.id, w.body(p));
  assert.deepEqual([r.status, r.body.code], [409, "not_pending"]);
  assert.equal(w.puts.length, 0);
});

test("C1-4 / C4-5: only {proposalId, contentHash, stepUpToken} are read; content/path/sha in the body are ignored", async () => {
  const w = world();
  const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
  const r = await w.approve(p.id, w.body(p, { content: "EVIL", path: "netlify.toml", sha: "deadbeef", agent: "evil" }));
  assert.equal(r.status, 200);
  assert.equal(w.puts[0].content, "hello\n");
  assert.equal(w.puts[0].path, "docs/new.md");
  assert.equal(w.puts[0].agent, "media-relations-strategist");
  assert.ok(!JSON.stringify(await w.audit()).includes("EVIL"));
});

test("C4-6 / C6-17: stored content tampered after the proposal -> refused AFTER the lock, terminal refused, slot released, no PUT", async () => {
  const w = world();
  const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
  const cur = await w.stores.proposals.raw.getWithMetadata(`proposals/${p.id}`);
  await w.stores.proposals.raw.setJSON(`proposals/${p.id}`, { ...cur.data, content: "tampered\n" });
  const r = await w.approve(p.id, w.body(p));
  assert.deepEqual([r.status, r.body.reason], [422, "hash-mismatch"]);
  assert.equal((await w.load(p.id)).status, "refused");
  assert.equal(w.puts.length, 0);
  assert.deepEqual((await w.stores.counters.raw.getWithMetadata(capKey(T))).data.ids, [], "C6-11 slot released");
});

test("C9-11 / C9-13 / C9-20: a denied path inserted into storage is refused at approve, terminal refused, no PUT, audited", async () => {
  for (const path of ["netlify.toml", "docs/06-agent-console.md", "docs/test-plans/x.md", "supabase/x.sql", "docs/11-supabase-auth.md", "docs/how-to-x.md", "docs/auth-screens.md"]) {
    const w = world();
    const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
    const cur = await w.stores.proposals.raw.getWithMetadata(`proposals/${p.id}`);
    await w.stores.proposals.raw.setJSON(`proposals/${p.id}`, { ...cur.data, path });
    const r = await w.approve(p.id, w.body(p));
    assert.deepEqual([r.status, r.body.code], [422, "path_not_allowed"], path);
    assert.equal((await w.load(p.id)).status, "refused", path);
    assert.equal(w.puts.length, 0, path);
    assert.ok((await w.audit()).some((e) => e.reason === "path-not-allowed"), path);
  }
});

test("C9-6 at approve: stored config that fails the schema is refused after the lock", async () => {
  const w = world({ files: { "config/beats.json": '{"beats":["a"]}\n' } });
  const { proposal: p } = await w.create(input({ path: "config/beats.json", content: '{"beats":["a","b"]}\n' }));
  const cur = await w.stores.proposals.raw.getWithMetadata(`proposals/${p.id}`);
  const bad = '{"beats":[1]}\n';
  await w.stores.proposals.raw.setJSON(`proposals/${p.id}`, { ...cur.data, content: bad, contentHash: P.sha256(bad) });
  const r = await w.approve(p.id, { proposalId: p.id, contentHash: P.sha256(bad), stepUpToken: w.mint(p.id, P.sha256(bad)) });
  assert.equal(r.body.reason, "schema");
  assert.equal((await w.load(p.id)).status, "refused");
});

test("stored base text that no longer matches baseSha is refused (it would hide what the agent added)", async () => {
  const w = world({ files: { "docs/pitch-notes.md": OLD } });
  const { proposal: p } = await w.create(input());
  const cur = await w.stores.proposals.raw.getWithMetadata(`proposals/${p.id}`);
  await w.stores.proposals.raw.setJSON(`proposals/${p.id}`, { ...cur.data, baseText: cur.data.content });
  assert.equal((await w.approve(p.id, w.body(p))).body.reason, "base-mismatch");
});

test("C6-1: two approves at once (two valid tokens): one wins the CAS, the other gets 409, one PUT", async () => {
  const w = world();
  const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
  const [a, b] = await Promise.all([w.approve(p.id, w.body(p)), w.approve(p.id, w.body(p))]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  assert.equal([a, b].find((r) => r.status === 409).body.code, "already_in_progress");
  assert.equal(w.puts.length, 1);
  assert.deepEqual((await w.stores.counters.raw.getWithMetadata(capKey(T))).data.ids, [p.id]);
});

test("C6-2 / C6-3: approve on committing -> 409 in progress; on committed/rejected/stale/refused -> refused", async () => {
  for (const status of ["committing", "committed", "rejected", "stale", "refused"]) {
    const w = world();
    const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
    const cur = await w.stores.proposals.raw.getWithMetadata(`proposals/${p.id}`);
    await w.stores.proposals.raw.setJSON(`proposals/${p.id}`, { ...cur.data, status });
    const r = await w.approve(p.id, w.body(p));
    assert.equal(r.status, 409, status);
    assert.equal(r.body.code, status === "committing" ? "already_in_progress" : "not_pending", status);
    assert.equal(w.puts.length, 0);
  }
});

test("C6-4 / C6-15: TTL 24 h (23:59 allowed, 24:00:01 refused)", async () => {
  for (const [age, ok] of [[24 * 3600e3 - 60e3, true], [24 * 3600e3 + 1000, false], [24 * 3600e3 + 60e3, false]]) {
    const w = world();
    const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
    w.clock.set(T + age);
    const r = await w.approve(p.id, w.body(p));
    assert.equal(r.status === 200, ok, String(age));
    if (!ok) { assert.equal(r.body.code, "expired"); assert.equal((await w.load(p.id)).status, "pending"); }
  }
});

test("C4-2 / C6-11: GitHub 409 -> stale, slot released, no retry", async () => {
  const w = world({ put: () => ({ ok: false, outcome: "stale", reason: "stale" }) });
  const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
  const r = await w.approve(p.id, w.body(p));
  assert.deepEqual([r.status, r.body.code], [409, "stale"]);
  assert.equal((await w.load(p.id)).status, "stale");
  assert.equal(w.puts.length, 1);
  assert.deepEqual((await w.stores.counters.raw.getWithMetadata(capKey(T))).data.ids, []);
});

test("C10-5: revoked GitHub token (401) -> refused with 'GitHub token needs renewing', slot released, audited", async () => {
  const w = world({ put: () => ({ ok: false, outcome: "refused", reason: "github-token" }) });
  const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
  const r = await w.approve(p.id, w.body(p));
  assert.equal(r.body.code, "github_token");
  assert.match(r.body.message, /GitHub token needs renewing/);
  assert.equal((await w.load(p.id)).status, "refused");
  assert.ok((await w.audit()).some((e) => e.reason === "github-token"));
});

test("GitHub busy (403 rate limit / 429): back to pending, slot released, nothing went live", async () => {
  const w = world({ put: () => ({ ok: false, outcome: "busy", reason: "github-busy" }) });
  const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
  assert.equal((await w.approve(p.id, w.body(p))).body.code, "github_busy");
  const s = await w.load(p.id);
  assert.equal(s.status, "pending");
  assert.equal(s.committingAt, undefined);
  assert.deepEqual((await w.stores.counters.raw.getWithMetadata(capKey(T))).data.ids, []);
});

test("C6-8: GitHub 5xx/timeout -> stays committing, slot held, never a second PUT", async () => {
  const w = world({ put: () => ({ ok: false, outcome: "unknown", reason: "commit-failed-502" }) });
  const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
  const r = await w.approve(p.id, w.body(p));
  assert.deepEqual([r.status, r.body.code], [502, "unknown"]);
  assert.equal((await w.load(p.id)).status, "committing");
  assert.deepEqual((await w.stores.counters.raw.getWithMetadata(capKey(T))).data.ids, [p.id]);
  assert.equal((await w.approve(p.id, w.body(p))).body.code, "already_in_progress");
  assert.equal(w.puts.length, 1);
});

test("C6-5..C6-7 wiring: reconcile applies committed / pending / stale and the slot follows", async () => {
  for (const [action, status, slots] of [["committed", "committed", 1], ["pending", "pending", 0], ["stale", "stale", 0], ["retry-later", "committing", 1]]) {
    const w = world({ put: () => ({ ok: false, outcome: "unknown", reason: "commit-failed-502" }) });
    const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
    await w.approve(p.id, w.body(p));
    const calls = [];
    const out = await P.reconcileStuck({ stores: w.stores, now: () => T + 91_000, reconcile: async (x) => { calls.push(x.id); return action === "committed" ? { action, commit: "cX" } : { action }; } });
    assert.equal(out[p.id], action);
    assert.equal((await w.load(p.id)).status, status, action);
    assert.equal((await w.stores.counters.raw.getWithMetadata(capKey(T))).data.ids.length, slots, action);
    assert.equal(w.puts.length, 1, "reconcile never re-sends");
  }
});

test("C6-6: after reconcile -> pending, a new approve needs a NEW step-up token", async () => {
  let first = true;
  const w = world({ put: () => (first ? ((first = false), { ok: false, outcome: "unknown", reason: "commit-failed-502" }) : { ok: true, commit: "c2", url: null }) });
  const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
  const b = w.body(p);
  await w.approve(p.id, b);
  await P.reconcileOne(p.id, { stores: w.stores, now: () => T + 91_000, reconcile: async () => ({ action: "pending" }) });
  assert.equal((await w.approve(p.id, b)).body.code, "step_up", "old token is spent");
  assert.equal((await w.approve(p.id, w.body(p))).status, 200);
});

test("C6-9 / C6-10: monthly cap: the 11th is refused with the plain message, stays pending; racing for slot 10 -> one wins", async () => {
  const w = world();
  const ids = [];
  for (let i = 0; i < MONTHLY_LIMIT + 1; i++) ids.push((await w.create(input({ path: `docs/n${i}.md`, content: `n${i}\n` }))).proposal);
  for (let i = 0; i < MONTHLY_LIMIT - 1; i++) assert.equal((await w.approve(ids[i].id, w.body(ids[i]))).status, 200);
  const [a, b] = await Promise.all([w.approve(ids[9].id, w.body(ids[9])), w.approve(ids[10].id, w.body(ids[10]))]);
  assert.deepEqual([a.status, b.status].sort(), [200, 429]);
  const loser = a.status === 429 ? ids[9] : ids[10];
  const lr = a.status === 429 ? a : b;
  assert.equal(lr.body.code, "monthly_limit");
  assert.match(lr.body.message, /Monthly limit reached \(10 changes\)\. Nothing was changed\./);
  assert.equal((await w.load(loser.id)).status, "pending");
  assert.equal(w.puts.length, MONTHLY_LIMIT);
  assert.equal((await w.stores.counters.raw.getWithMetadata(capKey(T))).data.ids.length, MONTHLY_LIMIT);
});

test("C6-19: approve and reject at the same time: exactly one wins, at most one PUT", async () => {
  for (let i = 0; i < 10; i++) {
    const w = world();
    const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
    const [a, r] = await Promise.all([w.approve(p.id, w.body(p)), w.reject(p.id)]);
    const s = (await w.load(p.id)).status;
    assert.ok((a.status === 200 && r.status === 409 && s === "committed") || (a.status === 409 && r.status === 200 && s === "rejected"), `${a.status}/${r.status}/${s}`);
    assert.ok(w.puts.length <= 1);
  }
});

test("C6-20 / C6-21: reject refuses committing (being approved) and finished proposals", async () => {
  for (const [status, code] of [["committing", "being_approved"], ["committed", "not_pending"], ["stale", "not_pending"], ["refused", "not_pending"]]) {
    const w = world();
    const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
    const cur = await w.stores.proposals.raw.getWithMetadata(`proposals/${p.id}`);
    await w.stores.proposals.raw.setJSON(`proposals/${p.id}`, { ...cur.data, status });
    const r = await w.reject(p.id);
    assert.deepEqual([r.status, r.body.code], [409, code]);
    assert.equal((await w.load(p.id)).status, status);
  }
});

test("C6-23 / C6-24: step-up binding helper only serves live pending proposals, with the STORED hash", async () => {
  const w = world();
  const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
  assert.deepEqual(await P.proposalForStepUp(w.stores.proposals, p.id, T), { ok: true, contentHash: P.sha256("hello\n") });
  assert.deepEqual(await P.proposalForStepUp(w.stores.proposals, p.id, T + 25 * 3600e3), { ok: false, reason: "expired" });
  await w.reject(p.id);
  assert.deepEqual(await P.proposalForStepUp(w.stores.proposals, p.id, T), { ok: false, reason: "not-pending" });
  assert.deepEqual(await P.proposalForStepUp(w.stores.proposals, "p_does_not_exist_xxxx", T), { ok: false, reason: "not-found" });
});

test("C10-1 / C10-3: kill switch (env not exactly 'true', or Blobs flag off) -> 503 for approve and reject; flag read error fails closed", async () => {
  const w = world();
  const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "hello\n" }));
  for (const env of [{ ...ENV, CONSOLE_ENABLED: "false" }, { ...ENV, CONSOLE_ENABLED: "TRUE" }, { ...ENV, CONSOLE_ENABLED: undefined }]) {
    assert.equal((await w.approve(p.id, w.body(p), env)).status, 503);
    assert.equal((await w.reject(p.id, env)).status, 503);
  }
  await w.stores.counters.raw.setJSON(P.KILL_SWITCH_KEY, { enabled: false });
  const r = await w.approve(p.id, w.body(p));
  assert.deepEqual([r.status, r.body.message], [503, "Agent Console is turned off."]);
  assert.equal(w.puts.length, 0);
  assert.equal(await P.consoleEnabled(ENV, { getWithMetadata: async () => { throw new Error("blobs down"); } }), false);
  await w.stores.counters.raw.setJSON(P.KILL_SWITCH_KEY, { enabled: true });
  assert.equal((await w.approve(p.id, w.body(p))).status, 200, "back on: same session works");
});

test("S-8: audit entries carry UUID + role, never tokens, emails, raw session ids or bodies", async () => {
  const w = world();
  const { proposal: p } = await w.create(input({ path: "docs/new.md", content: "secret-free body text\n" }));
  const b = w.body(p);
  await w.approve(p.id, { ...b, password: "hunter2", email: "owner@example.edu" });
  const text = JSON.stringify(await w.audit());
  for (const bad of [b.stepUpToken, AUTH.sessionId, "hunter2", "owner@example.edu", "secret-free body text"]) assert.ok(!text.includes(bad), bad);
  const e = (await w.audit()).find((x) => x.outcome === "committed");
  assert.deepEqual(e.actor, ACTOR);
  assert.equal(e.sessionRef.length, 16);
  assert.equal(e.commitSha, "c1");
  assert.equal(e.ipHash, IPH);
});

test("listProposals shows expired status and newest first; publicProposal never leaks content or baseText", async () => {
  const w = world();
  const a = (await w.create(input({ path: "docs/a.md", content: "a\n" }))).proposal;
  const b = (await w.create(input({ path: "docs/b.md", content: "b\n" }))).proposal;
  const list = await P.listProposals(w.stores.proposals, { now: T + 25 * 3600e3 });
  assert.deepEqual(list.map((x) => x.id), [b.id, a.id]);
  assert.ok(list.every((x) => x.status === "expired" && !("content" in x) && !("baseText" in x)));
});

test("the knowledge example tests still exist for the CI diff (C9-22 copy check)", () => {
  assert.equal(readFileSync(new URL("../../../knowledge/agent-console-engineer/examples/allowlist.mjs", import.meta.url), "utf8").includes("R7"), true);
});

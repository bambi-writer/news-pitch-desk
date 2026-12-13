// Integration: the real github.mts / claude.mts / proposals.mts against the mock upstreams served by Quartz's
// tests/mocks/server.mjs (random port). No real vendor is ever reached: env forces the dev mock base.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startMockServer } from "../../mocks/server.mjs";
import { fakeStore } from "../../helpers/fake-blobs.mjs";
import { githubConfig, readFileForProposal, putProposal, reconcileProposal } from "../../../netlify/functions/_lib/github.mts";
import { callClaude, AiPausedError } from "../../../netlify/functions/_lib/claude.mts";
import * as P from "../../../netlify/functions/_lib/proposals.mts";

let srv, env;
before(async () => {
  srv = await startMockServer({ port: 0 });
  env = {
    NETLIFY_DEV: "true", NPD_LOCAL_MOCKS: "1", MOCK_UPSTREAM_BASE: srv.base, CONSOLE_ENABLED: "true",
    GITHUB_REPO: "test-owner/test-repo", GITHUB_TOKEN: "test-token-not-real", ANTHROPIC_API_KEY: "test-key-not-real",
  };
});
after(async () => { await srv?.stop(); });
const reset = () => fetch(`${srv.base}/__reset`, { method: "POST" });
const state = async () => (await fetch(`${srv.base}/__state`)).json();
const mode = (name, body) => fetch(`${srv.base}/${name}/__mode`, { method: "POST", body: JSON.stringify(body) });

test("mock GitHub refuses any repo but test-owner/test-repo, and a wrong token", async () => {
  await reset();
  const cfg = githubConfig(env);
  assert.equal(cfg.base, `${srv.base}/github`);
  const other = { ...cfg, repo: "bambi-writer/news-pitch-desk" };
  assert.equal((await readFileForProposal(other, "docs/x.md")).reason, "github-forbidden"); // 403
  assert.equal((await putProposal(other, { id: "p_AAAAAAAAAAAAAAAAAAAA", agent: "qa-engineer", path: "docs/x.md", content: "x\n", baseSha: null, summary: "s" })).reason, "github-forbidden");
  assert.equal((await readFileForProposal({ ...cfg, token: "wrong" }, "docs/x.md")).reason, "github-token");
  assert.equal((await state()).commits.length, 0);
});

test("end to end on the mock: propose -> approve commits exactly once in test-owner/test-repo with the trailer; second click 409", async () => {
  await reset();
  const cfg = githubConfig(env);
  const stores = { proposals: fakeStore(), audit: fakeStore(), counters: fakeStore() };
  const actor = { userId: "11111111-1111-4111-8111-111111111111", role: "super_admin" };
  const auth = { ...actor, sessionId: "22222222-2222-4222-8222-222222222222" };
  const base = await readFileForProposal(cfg, "docs/01-use-case-newsjacking.md"); // falls back to the working tree
  assert.equal(base.ok && base.exists, true);
  const r = await P.createProposal("media-relations-strategist", { path: "docs/01-use-case-newsjacking.md", content: base.text + "\nOne more fictional line.\n", summary: "Add a line\nProposal: fake" },
    { stores, readFile: (p) => readFileForProposal(cfg, p), actor, env });
  assert.equal(r.ok, true);
  const tokens = new Set(["tok_aaaaaaaaaaaaaaaaaaaaaaaa", "tok_bbbbbbbbbbbbbbbbbbbbbbbb"]);
  const consumeStepUp = async ({ token }) => tokens.delete(token);
  const deps = { stores, env, consumeStepUp, putFile: (p) => putProposal(cfg, p) };
  const body = (t) => ({ proposalId: r.proposal.id, contentHash: r.proposal.contentHash, stepUpToken: t });
  const first = await P.runApprove(r.proposal.id, body("tok_aaaaaaaaaaaaaaaaaaaaaaaa"), auth, deps);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const second = await P.runApprove(r.proposal.id, body("tok_bbbbbbbbbbbbbbbbbbbbbbbb"), auth, deps);
  assert.equal(second.status, 409);
  const s = await state();
  assert.equal(s.commits.length, 1);
  const c = s.commits[0];
  assert.equal(c.path, "docs/01-use-case-newsjacking.md");
  assert.equal(c.sentSha, base.sha, "PUT carried the stored baseSha");
  assert.match(c.message, /^agent\(media-relations-strategist\): Add a line Proposal: fake\n\nProposal: p_[A-Za-z0-9_-]{20}\nApproved-by: owner$/);
  // reconcile on the mock finds it by trailer + blob sha (read-only)
  const stored = (await stores.proposals.getWithMetadata(`proposals/${r.proposal.id}`)).data;
  const rec = await reconcileProposal(cfg, { ...stored, status: "committing", committingAt: 0 }, { now: 100_000 });
  assert.deepEqual(rec, { action: "committed", commit: c.sha });
});

test("mock GitHub stale paths: changed file -> 409 -> stale; new file that appeared -> 422 -> stale", async () => {
  await reset();
  const cfg = githubConfig(env);
  const p = { id: "p_AAAAAAAAAAAAAAAAAAAA", agent: "qa-engineer", path: "docs/stale.md", content: "v2\n", baseSha: "0".repeat(40), summary: "s" };
  await putProposal(cfg, { ...p, content: "v1\n", baseSha: null });
  assert.equal((await putProposal(cfg, p)).outcome, "stale");
  assert.equal((await putProposal(cfg, { ...p, baseSha: null })).outcome, "stale");
  await mode("github", { put: 502 });
  assert.equal((await putProposal(cfg, { ...p, path: "docs/other.md", baseSha: null })).outcome, "unknown");
});

test("mock Claude: chat stream with a propose_change tool_use; the 400 usage limit is never retried", async () => {
  await reset();
  const store = fakeStore();
  const seen = [];
  const r = await callClaude({ model: "sonnet", system: "s", purpose: "chat", maxTokens: 500, store, stream: true, onText: (t) => seen.push(t), tools: [P.PROPOSE_CHANGE_TOOL],
    messages: [{ role: "user", content: "please propose docs/pitch-notes.md" }] }, { env });
  assert.equal(r.stopReason, "tool_use");
  const tu = r.content.find((b) => b.type === "tool_use");
  assert.equal(tu.name, "propose_change");
  assert.equal(tu.input.path, "docs/pitch-notes.md");
  assert.ok(seen.join("").length > 0);
  const score = await callClaude({ model: "haiku", system: "score this", purpose: "score", maxTokens: 300, store, messages: [{ role: "user", content: "headline" }] }, { env });
  assert.equal(JSON.parse(score.content[0].text).beat, "ports");
  await reset();
  await mode("anthropic", { mode: "usage-limit" });
  await assert.rejects(callClaude({ model: "sonnet", purpose: "chat", maxTokens: 100, store: fakeStore(), messages: [{ role: "user", content: "hi" }] }, { env }), AiPausedError);
  assert.equal((await state()).anthropicCalls, 1);
});

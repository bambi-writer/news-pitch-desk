import { test } from "node:test";
import assert from "node:assert/strict";
import { approveProposal, commitMessage } from "./github-approve.mjs";

const proposal = { id: "p1", agent: "media-relations-strategist", path: "config/beats.json", baseSha: "abc123", newContent: '{"beats":[]}\n', summary: "Tidy beats" };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status });

test("happy path: one PUT with the STORED baseSha, base64 content, branch main, trailers", async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => { calls.push({ url, init }); return json({ commit: { sha: "c0ffee" } }); };
  const r = await approveProposal({ proposal, repo: "bambi-writer/news-pitch-desk", token: "t", fetchImpl });
  assert.deepEqual(r, { ok: true, commit: "c0ffee" });
  assert.equal(calls.length, 1, "no GET of the current SHA");
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.sha, "abc123");
  assert.equal(body.branch, "main");
  assert.equal(Buffer.from(body.content, "base64").toString(), proposal.newContent);
  assert.match(body.message, /\n\nProposal: p1\nApproved-by: owner$/);
});
test("file changed since the proposal: GitHub 409 → stale, not retried", async () => {
  let puts = 0;
  const fetchImpl = async () => { puts++; return json({ message: "conflict" }, 409); };
  const r = await approveProposal({ proposal, repo: "o/r", token: "t", fetchImpl });
  assert.equal(r.reason, "stale");
  assert.equal(puts, 1);
});
test("new file (baseSha null) sends no sha; 'already exists' → stale", async () => {
  let sent;
  const fetchImpl = async (url, init) => { sent = JSON.parse(init.body); return json({ message: "sha wasn't supplied" }, 422); };
  const r = await approveProposal({ proposal: { ...proposal, baseSha: null, path: "docs/new-note.md" }, repo: "o/r", token: "t", fetchImpl });
  assert.equal("sha" in sent, false);
  assert.equal(r.reason, "stale");
});
test("new file created → 201 ok", async () => {
  const r = await approveProposal({ proposal: { ...proposal, baseSha: null, path: "docs/new-note.md" }, repo: "o/r", token: "t", fetchImpl: async () => json({ commit: { sha: "beef" } }, 201) });
  assert.deepEqual(r, { ok: true, commit: "beef" });
});
test("GitHub 5xx is reported for the reconcile step, never retried here", async () => {
  let puts = 0;
  const r = await approveProposal({ proposal, repo: "o/r", token: "t", fetchImpl: async () => { puts++; return json({}, 502); } });
  assert.equal(r.reason, "commit-failed-502");
  assert.equal(puts, 1);
});
test("deny-listed and decision-doc paths never reach GitHub", async () => {
  for (const path of [".github/workflows/x.yml", "docs/07-agent-console-security.md", "public/images/x.svg"]) {
    const r = await approveProposal({ proposal: { ...proposal, path }, repo: "o/r", token: "t", fetchImpl: async () => { throw new Error("should not call"); } });
    assert.equal(r.reason, "path-not-allowed", path);
  }
});
test("commit message format", () => {
  assert.equal(commitMessage(proposal), "agent(media-relations-strategist): Tidy beats\n\nProposal: p1\nApproved-by: owner");
});

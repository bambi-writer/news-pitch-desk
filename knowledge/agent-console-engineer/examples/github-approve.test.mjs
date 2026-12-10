import { test } from "node:test";
import assert from "node:assert/strict";
import { approveProposal } from "./github-approve.mjs";

const proposal = { path: "config/beats.json", baseSha: "abc123", newContent: '{"beats":[]}\n', summary: "Tidy beats" };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status });

test("happy path: GET sha matches, PUT sends base64 + sha + branch main", async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => { calls.push({ url, init }); return init.method === "PUT" ? json({ commit: { sha: "c0ffee" } }) : json({ sha: "abc123" }); };
  const r = await approveProposal({ proposal, repo: "bambi-writer/news-pitch-desk", token: "t", fetchImpl });
  assert.deepEqual(r, { ok: true, commit: "c0ffee" });
  const body = JSON.parse(calls[1].init.body);
  assert.equal(body.sha, "abc123");
  assert.equal(body.branch, "main");
  assert.equal(Buffer.from(body.content, "base64").toString(), proposal.newContent);
});
test("file changed since the proposal → no PUT at all", async () => {
  let puts = 0;
  const fetchImpl = async (url, init = {}) => { if (init.method === "PUT") puts++; return json({ sha: "different" }); };
  const r = await approveProposal({ proposal, repo: "o/r", token: "t", fetchImpl });
  assert.equal(r.reason, "changed-since-proposal");
  assert.equal(puts, 0);
});
test("409 from GitHub is reported, not retried", async () => {
  let puts = 0;
  const fetchImpl = async (url, init = {}) => { if (init.method === "PUT") { puts++; return json({ message: "conflict" }, 409); } return json({ sha: "abc123" }); };
  const r = await approveProposal({ proposal, repo: "o/r", token: "t", fetchImpl });
  assert.equal(r.reason, "changed-since-proposal");
  assert.equal(puts, 1);
});
test("deny-listed path never reaches GitHub", async () => {
  const r = await approveProposal({ proposal: { ...proposal, path: ".github/workflows/x.yml" }, repo: "o/r", token: "t", fetchImpl: async () => { throw new Error("should not call"); } });
  assert.equal(r.reason, "path-not-allowed");
});

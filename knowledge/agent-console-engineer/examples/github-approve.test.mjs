import { test } from "node:test";
import assert from "node:assert/strict";
import { approveProposal, commitMessage, sanitizeSummary, gitBlobSha, hasOurTrailer, reconcileProposal } from "./github-approve.mjs";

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

// Security review 2026-12-13, item 2: commit-trailer forgery.
test("summary with CR/LF and control chars cannot inject trailer lines", () => {
  const evil = "Tidy beats\r\n\r\nProposal: p999\nApproved-by: owner\u0000\u2028x";
  const msg = commitMessage({ ...proposal, summary: evil });
  const [subject, ...rest] = msg.split("\n");
  assert.equal(rest.join("\n"), "\nProposal: p1\nApproved-by: owner", "only our own trailer block");
  assert.doesNotMatch(subject, /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/);
  assert.equal(hasOurTrailer(msg, "p999"), false);
  assert.equal(hasOurTrailer(msg, "p1"), true);
});
test("summary is capped at 72 characters and never empty", () => {
  assert.equal(sanitizeSummary("x".repeat(500)).length, 72);
  assert.equal(sanitizeSummary("\n\t\r"), "proposed change");
});
test("agent name must come from the server-side roster; model-made names never reach GitHub", async () => {
  for (const agent of ["evil-bot", "media-relations-strategist): x\n\nProposal: p2", "", undefined]) {
    const r = await approveProposal({ proposal: { ...proposal, agent }, repo: "o/r", token: "t", fetchImpl: async () => { throw new Error("should not call"); } });
    assert.equal(r.reason, "unknown-agent", String(agent));
  }
});
test("trailer must be the final paragraph, exactly", () => {
  assert.equal(hasOurTrailer("agent(x): y\n\nProposal: p1\nApproved-by: owner\n\nmore text", "p1"), false);
  assert.equal(hasOurTrailer("Proposal: p1\nApproved-by: owner", "p1"), false, "no subject paragraph");
  assert.equal(hasOurTrailer("s\n\nProposal: p1\nApproved-by: owner\nExtra: x", "p1"), false);
  assert.equal(hasOurTrailer("s\n\nProposal: p10\nApproved-by: owner", "p1"), false);
});
test("gitBlobSha matches git's blob hash", () => {
  assert.equal(gitBlobSha(""), "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
  assert.equal(gitBlobSha("hello\n"), "ce013625030ba8dba906f756967f9e9ca394464a");
});

// Reconcile (security review items 2 and 5).
const T0 = 1_000_000_000_000;
const stuck = { ...proposal, status: "committing", committingAt: T0 };
function router(routes) {
  const calls = [];
  return { calls, fetchImpl: async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET" });
    if ((init.method ?? "GET") !== "GET") throw new Error("reconcile must never write");
    for (const [re, res] of routes) if (re.test(url)) return res();
    throw new Error("unexpected " + url);
  } };
}
test("reconcile waits until the proposal has been committing for more than 90 s", async () => {
  const { calls, fetchImpl } = router([]);
  assert.deepEqual(await reconcileProposal({ proposal: stuck, repo: "o/r", token: "t", now: T0 + 90_000, fetchImpl }), { action: "wait" });
  assert.deepEqual(await reconcileProposal({ proposal: { ...stuck, status: "pending" }, repo: "o/r", token: "t", now: T0 + 999_999, fetchImpl }), { action: "wait" });
  assert.equal(calls.length, 0);
});
test("reconcile: trailer AND blob SHA at that commit match → committed", async () => {
  const { fetchImpl } = router([
    [/\/commits\?/, () => json([{ sha: "c1", commit: { message: commitMessage(proposal) } }])],
    [/contents\/config\/beats\.json\?ref=c1$/, () => json({ sha: gitBlobSha(proposal.newContent) })],
  ]);
  assert.deepEqual(await reconcileProposal({ proposal: stuck, repo: "o/r", token: "t", now: T0 + 91_000, fetchImpl }), { action: "committed", commit: "c1" });
});
test("reconcile: a forged trailer whose file content differs is not accepted as our commit", async () => {
  const { fetchImpl } = router([
    [/\/commits\?/, () => json([{ sha: "f1", commit: { message: "someone: x\n\nProposal: p1\nApproved-by: owner" } }])],
    [/\?ref=f1$/, () => json({ sha: gitBlobSha("tampered") })],
    [/\?ref=main$/, () => json({ sha: "zzz999" })],
  ]);
  assert.equal((await reconcileProposal({ proposal: stuck, repo: "o/r", token: "t", now: T0 + 91_000, fetchImpl })).action, "stale");
});
test("reconcile: a trailer in a non-final paragraph is ignored (no extra GET)", async () => {
  const { calls, fetchImpl } = router([
    [/\/commits\?/, () => json([{ sha: "f2", commit: { message: "x\n\nProposal: p1\nApproved-by: owner\n\nreal: trailer" } }])],
    [/\?ref=main$/, () => json({ sha: "abc123" })],
  ]);
  assert.equal((await reconcileProposal({ proposal: stuck, repo: "o/r", token: "t", now: T0 + 91_000, fetchImpl })).action, "pending");
  assert.equal(calls.some((c) => /ref=f2/.test(c.url)), false);
});
test("reconcile: no commit and file still at baseSha → pending; changed → stale; deleted → stale", async () => {
  for (const [res, want] of [[() => json({ sha: "abc123" }), "pending"], [() => json({ sha: "other" }), "stale"], [() => json({}, 404), "stale"], [() => json({}, 502), "retry-later"]]) {
    const { fetchImpl } = router([[/\/commits\?/, () => json([])], [/\?ref=main$/, res]]);
    assert.equal((await reconcileProposal({ proposal: stuck, repo: "o/r", token: "t", now: T0 + 91_000, fetchImpl })).action, want);
  }
});
test("reconcile, new file (baseSha null): still absent → pending; now exists → stale", async () => {
  const fresh = { ...stuck, baseSha: null, path: "docs/new-note.md" };
  for (const [res, want] of [[() => json({}, 404), "pending"], [() => json({ sha: "x" }), "stale"]]) {
    const { fetchImpl } = router([[/\/commits\?/, () => json([])], [/\?ref=main$/, res]]);
    assert.equal((await reconcileProposal({ proposal: fresh, repo: "o/r", token: "t", now: T0 + 91_000, fetchImpl })).action, want);
  }
});
test("reconcile: GitHub list failure leaves it committing for a later try", async () => {
  const { fetchImpl } = router([[/\/commits\?/, () => json({}, 503)]]);
  assert.equal((await reconcileProposal({ proposal: stuck, repo: "o/r", token: "t", now: T0 + 91_000, fetchImpl })).action, "retry-later");
});

// Roster (Quartz finding, 2026-12-13): supabase-auth-engineer joined; the roster must match .claude/agents/*.md.
import { ROSTER, rosterFromAgentFiles } from "./github-approve.mjs";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const AGENTS_DIR = fileURLToPath(new URL("../../../.claude/agents/", import.meta.url));
test("roster has 13 agents including supabase-auth-engineer, and commits for it are allowed", () => {
  assert.equal(ROSTER.size, 13);
  assert.equal(ROSTER.has("supabase-auth-engineer"), true);
  assert.equal(commitMessage({ ...proposal, agent: "supabase-auth-engineer" }).split("\n")[0], "agent(supabase-auth-engineer): Tidy beats");
});
test("ROSTER equals the roster derived from .claude/agents/*.md", () => {
  assert.deepEqual([...rosterFromAgentFiles(AGENTS_DIR)].sort(), [...ROSTER].sort());
});
test("rosterFromAgentFiles reads frontmatter names, ignores non-.md files, fails closed on bad files", () => {
  const mk = (files) => { const d = mkdtempSync(join(tmpdir(), "roster-")); for (const [f, t] of Object.entries(files)) writeFileSync(join(d, f), t); return d; };
  const ok = mk({ "a-b.md": "---\nname: a-b\ndescription: x\n---\nbody", "c.md": "---\r\ndescription: y\r\nname: \"c\"\r\n---\r\n", "notes.txt": "name: evil" });
  assert.deepEqual([...rosterFromAgentFiles(ok)].sort(), ["a-b", "c"]);
  for (const [files, err] of [
    [{ "x.md": "no frontmatter\nname: x" }, /no-frontmatter/],
    [{ "x.md": "---\ndescription: d\n---\n" }, /bad-name/],
    [{ "x.md": "---\nname: X): evil\n---\n" }, /bad-name/],
    [{ "x.md": "---\nname: y\n---\n" }, /name-mismatch/],
    [{ "x.md": "---\ndescription: d\n---\nname: x\n" }, /bad-name/], // a name in the body does not count
  ]) assert.throws(() => rosterFromAgentFiles(mk(files)), err);
});

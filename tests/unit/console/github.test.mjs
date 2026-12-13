// github.mts: C4 (stored baseSha, one PUT, no GET), C4-8 (trailer injection), C4-9/C6-5..7/C6-18 (reconcile),
// C10-5 (revoked token), config refusals. GitHub is a fake fetch; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  putProposal, readFileForProposal, reconcileProposal, commitMessage, sanitizeSummary, gitBlobSha, hasOurTrailer, githubConfig, ROSTER,
} from "../../../netlify/functions/_lib/github.mts";

const cfg = { base: "https://gh.test", repo: "test-owner/test-repo", branch: "main", token: "t" };
const P = { id: "p_AAAAAAAAAAAAAAAAAAAA", agent: "media-relations-strategist", path: "config/beats.json", baseSha: "abc123", content: '{"beats":[]}\n', summary: "Tidy beats" };
const json = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers });
const spy = (reply) => { const calls = []; return { calls, fetchImpl: async (url, init = {}) => { calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(init.body) : null }); return reply(url, init); } }; };

test("C4-1: exactly one PUT, sha = stored baseSha, base64 of the stored content, branch, fixed committer, no GET", async () => {
  const s = spy(() => json({ commit: { sha: "c0ffee", html_url: "https://github.com/test-owner/test-repo/commit/c0ffee" } }));
  const r = await putProposal(cfg, P, { fetchImpl: s.fetchImpl });
  assert.deepEqual(r, { ok: true, commit: "c0ffee", url: "https://github.com/test-owner/test-repo/commit/c0ffee" });
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0].method, "PUT");
  assert.equal(s.calls[0].url, "https://gh.test/repos/test-owner/test-repo/contents/config/beats.json");
  const b = s.calls[0].body;
  assert.equal(b.sha, "abc123"); assert.equal(b.branch, "main");
  assert.equal(Buffer.from(b.content, "base64").toString(), P.content);
  assert.ok(b.committer.name && b.committer.email);
  assert.match(b.message, /\n\nProposal: p_AAAAAAAAAAAAAAAAAAAA\nApproved-by: owner$/);
});
test("C4-2: 409 -> stale, one PUT only", async () => {
  const s = spy(() => json({ message: "conflict" }, 409));
  assert.deepEqual(await putProposal(cfg, P, { fetchImpl: s.fetchImpl }), { ok: false, outcome: "stale", reason: "stale" });
  assert.equal(s.calls.length, 1);
});
test("C4-3/C4-4: new file sends no sha; 201 ok; 422 'already exists' -> stale", async () => {
  const s = spy(() => json({ commit: { sha: "beef" } }, 201));
  assert.equal((await putProposal(cfg, { ...P, baseSha: null, path: "docs/new-note.md" }, { fetchImpl: s.fetchImpl })).ok, true);
  assert.equal("sha" in s.calls[0].body, false);
  const t = spy(() => json({ message: "sha wasn't supplied" }, 422));
  assert.equal((await putProposal(cfg, { ...P, baseSha: null, path: "docs/new-note.md" }, { fetchImpl: t.fetchImpl })).outcome, "stale");
});
test("C10-5 and friends: 401 token, 403 permission, 403/429 rate limit, 5xx and timeout are classified; never retried", async () => {
  const cases = [
    [() => json({}, 401), "refused", "github-token"],
    [() => json({}, 403), "refused", "github-forbidden"],
    [() => json({}, 403, { "x-ratelimit-remaining": "0" }), "busy", "github-busy"],
    [() => json({}, 429), "busy", "github-busy"],
    [() => json({}, 422), "refused", "github-rejected"],
    [() => json({}, 502), "unknown", "commit-failed-502"],
    [() => { throw new Error("timeout"); }, "unknown", "commit-failed-timeout"],
    [() => json({ nope: 1 }, 200), "unknown", "commit-failed-bad-response"],
  ];
  for (const [reply, outcome, reason] of cases) {
    const s = spy(reply);
    const r = await putProposal(cfg, P, { fetchImpl: s.fetchImpl });
    assert.deepEqual([r.outcome, r.reason], [outcome, reason]);
    assert.equal(s.calls.length, 1);
  }
});
test("denied paths and non-roster agents never reach GitHub", async () => {
  const s = spy(() => { throw new Error("must not call"); });
  for (const path of [".github/workflows/x.yml", "docs/07-agent-console-security.md", "netlify.toml", "docs%2fx.md"])
    assert.equal((await putProposal(cfg, { ...P, path }, { fetchImpl: s.fetchImpl })).reason, "path-not-allowed", path);
  for (const agent of ["evil-bot", "media-relations-strategist): x\n\nProposal: p2", "", undefined])
    assert.equal((await putProposal(cfg, { ...P, agent }, { fetchImpl: s.fetchImpl })).reason, "unknown-agent");
  assert.equal(s.calls.length, 0);
});
test("C4-8: trailer injection through the summary is impossible", () => {
  const msg = commitMessage({ ...P, summary: "Fix\r\n\nProposal: other-id\nApproved-by: x\u2028\u0000" + "y".repeat(200) });
  const [subject, ...rest] = msg.split("\n");
  assert.equal(rest.join("\n"), `\nProposal: ${P.id}\nApproved-by: owner`);
  assert.ok([...subject.replace(/^agent\([^)]+\): /, "")].length <= 72);
  assert.equal((msg.match(/Proposal:/g) ?? []).length, 2 - (subject.includes("Proposal:") ? 0 : 1)); // the real trailer, plus at most a harmless mention in the subject
  assert.equal(hasOurTrailer(msg, "other-id"), false);
  assert.equal(hasOurTrailer(msg, P.id), true);
  assert.equal(sanitizeSummary("\n\t"), "proposed change");
});
test("roster has the 13 agents", () => { assert.equal(ROSTER.size, 13); assert.ok(ROSTER.has("supabase-auth-engineer")); });
test("gitBlobSha matches git", () => {
  assert.equal(gitBlobSha(""), "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
  assert.equal(gitBlobSha("hello\n"), "ce013625030ba8dba906f756967f9e9ca394464a");
});

test("readFileForProposal: 404 new file; file decoded and checked against its sha; C9-9 dir/symlink refused", async () => {
  assert.deepEqual(await readFileForProposal(cfg, "docs/x.md", async () => json({}, 404)), { ok: true, exists: false, sha: null, text: null });
  const text = "hello\n";
  const ok = await readFileForProposal(cfg, "docs/x.md", async () => json({ type: "file", sha: gitBlobSha(text), size: 6, encoding: "base64", content: Buffer.from(text).toString("base64") }));
  assert.deepEqual(ok, { ok: true, exists: true, sha: gitBlobSha(text), text });
  assert.equal((await readFileForProposal(cfg, "docs/x.md", async () => json({ type: "symlink", sha: "s", target: "/etc/passwd" }))).reason, "not-a-file");
  assert.equal((await readFileForProposal(cfg, "docs/x.md", async () => json([{ type: "file" }]))).reason, "not-a-file");
  assert.equal((await readFileForProposal(cfg, "docs/x.md", async () => json({ type: "file", sha: "s", size: 300_000, encoding: "base64", content: "" }))).reason, "too-large");
  const bin = Buffer.from([0xff, 0xfe, 0x00]);
  assert.equal((await readFileForProposal(cfg, "docs/x.md", async () => json({ type: "file", sha: "s", size: 3, encoding: "base64", content: bin.toString("base64") }))).reason, "not-text");
  assert.equal((await readFileForProposal(cfg, "docs/x.md", async () => json({}, 401))).reason, "github-token");
  assert.equal((await readFileForProposal(cfg, "docs/x.md", async () => json({}, 403))).reason, "github-forbidden");
  assert.equal((await readFileForProposal(cfg, "docs/x.md", async () => json({}, 403, { "x-ratelimit-remaining": "0" }))).reason, "github-busy");
  let called = false;
  assert.equal((await readFileForProposal(cfg, "netlify.toml", async () => { called = true; return json({}); })).ok, false);
  assert.equal(called, false, "never fetches a denied path");
});

// Reconcile
const T0 = 1_000_000_000_000;
const stuck = { ...P, status: "committing", committingAt: T0 };
function router(routes) {
  const calls = [];
  return { calls, fetchImpl: async (url, init = {}) => {
    calls.push(url);
    if ((init.method ?? "GET") !== "GET") throw new Error("reconcile must never write");
    for (const [re, r] of routes) if (re.test(url)) return r();
    throw new Error("unexpected " + url);
  } };
}
test("C6-18: reconcile ignores < 90 s and non-committing; considered at 91 s", async () => {
  const { calls, fetchImpl } = router([]);
  for (const now of [T0 + 30_000, T0 + 89_000, T0 + 90_000]) assert.deepEqual(await reconcileProposal(cfg, stuck, { now, fetchImpl }), { action: "wait" });
  assert.deepEqual(await reconcileProposal(cfg, { ...stuck, status: "pending" }, { now: T0 + 999_999, fetchImpl }), { action: "wait" });
  assert.equal(calls.length, 0);
});
test("C6-5: trailer AND blob SHA match -> committed, no PUT", async () => {
  const { fetchImpl } = router([
    [/\/commits\?/, () => json([{ sha: "c1", commit: { message: commitMessage(P) } }])],
    [/contents\/config\/beats\.json\?ref=c1$/, () => json({ sha: gitBlobSha(P.content) })],
  ]);
  assert.deepEqual(await reconcileProposal(cfg, stuck, { now: T0 + 91_000, fetchImpl }), { action: "committed", commit: "c1" });
});
test("C4-9: a forged trailer with different content is not ours -> stale when main moved", async () => {
  const { fetchImpl } = router([
    [/\/commits\?/, () => json([{ sha: "f1", commit: { message: `x: y\n\nProposal: ${P.id}\nApproved-by: owner` } }])],
    [/\?ref=f1$/, () => json({ sha: gitBlobSha("tampered") })],
    [/\?ref=main$/, () => json({ sha: "zzz" })],
  ]);
  assert.equal((await reconcileProposal(cfg, stuck, { now: T0 + 91_000, fetchImpl })).action, "stale");
});
test("C6-6/C6-7: no commit and file at baseSha -> pending; changed -> stale; deleted -> stale; error -> retry-later", async () => {
  for (const [r, want] of [[() => json({ sha: "abc123" }), "pending"], [() => json({ sha: "other" }), "stale"], [() => json({}, 404), "stale"], [() => json({}, 502), "retry-later"]]) {
    const { fetchImpl } = router([[/\/commits\?/, () => json([])], [/\?ref=main$/, r]]);
    assert.equal((await reconcileProposal(cfg, stuck, { now: T0 + 91_000, fetchImpl })).action, want);
  }
  for (const [r, want] of [[() => json({}, 404), "pending"], [() => json({ sha: "x" }), "stale"]]) {
    const { fetchImpl } = router([[/\/commits\?/, () => json([])], [/\?ref=main$/, r]]);
    assert.equal((await reconcileProposal(cfg, { ...stuck, baseSha: null, path: "docs/n.md" }, { now: T0 + 91_000, fetchImpl })).action, want);
  }
  const { fetchImpl } = router([[/\/commits\?/, () => json({}, 503)]]);
  assert.equal((await reconcileProposal(cfg, stuck, { now: T0 + 91_000, fetchImpl })).action, "retry-later");
});

test("B2 config: production pinned to bambi-writer/news-pitch-desk on main at api.github.com; dev only test-owner/test-repo on the local mock", () => {
  const prod = { GITHUB_REPO: "bambi-writer/news-pitch-desk", GITHUB_TOKEN: "x" };
  assert.deepEqual(githubConfig(prod), { base: "https://api.github.com", repo: "bambi-writer/news-pitch-desk", branch: "main", token: "x" });
  const dev = { GITHUB_REPO: "test-owner/test-repo", GITHUB_TOKEN: "x", NETLIFY_DEV: "true", NPD_LOCAL_MOCKS: "1", MOCK_UPSTREAM_BASE: "http://127.0.0.1:9999" };
  assert.equal(githubConfig(dev).base, "http://127.0.0.1:9999/github");
  const refused = [
    [{ ...prod, GITHUB_REPO: "test-owner/test-repo" }, /bad-repo/],          // test repo in production
    [{ ...prod, GITHUB_REPO: "someone/else" }, /bad-repo/],
    [{ ...prod, GITHUB_BRANCH: "staging" }, /bad-branch/],
    [{ ...prod, GITHUB_TOKEN: "" }, /no-token/],
    [{ ...dev, GITHUB_REPO: "bambi-writer/news-pitch-desk" }, /bad-repo/],   // the real repo from a laptop
    [{ ...prod, NETLIFY_DEV: "true" }, /dev-without-mocks/],                 // dev with mocks off
    [{ ...dev, MOCK_UPSTREAM_BASE: "http://localhost.evil.com:9999" }, /dev-without-mocks/],
    [{ ...dev, CONTEXT: "production" }, /dev-without-mocks/],                // B16: deployed context is never local
  ];
  for (const [env, err] of refused) assert.throws(() => githubConfig(env), err, JSON.stringify(env));
});
test("B2: the Authorization header only ever goes to api.github.com or the localhost mock", async () => {
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push([new URL(url).origin, init.headers.Authorization]); return json({}, 404); };
  for (const env of [{ GITHUB_REPO: "bambi-writer/news-pitch-desk", GITHUB_TOKEN: "x" }, { GITHUB_REPO: "test-owner/test-repo", GITHUB_TOKEN: "x", NETLIFY_DEV: "true", NPD_LOCAL_MOCKS: "1", MOCK_UPSTREAM_BASE: "http://localhost:9999" }])
    await readFileForProposal(githubConfig(env), "docs/x.md", fetchImpl);
  assert.deepEqual(seen.map((x) => x[0]), ["https://api.github.com", "http://localhost:9999"]);
});

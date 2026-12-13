// GitHub Contents API for the Agent Console (doc 06 §4, doc 07 §4 and §9, skill github-commits).
// Port of knowledge/agent-console-engineer/examples/github-approve.mjs, plus config and status classification.
// - Proposal time: ONE GET of the file to capture baseSha (and the old text for the diff).
// - Approve time: ONE PUT with sha = the STORED baseSha. No GET at approve. 409 = stale. New file: no sha;
//   "already exists" (422 [U: exact status]) = stale. Never retried here.
// - Reconcile (only proposals `committing` > 90 s): read-only; accepts a commit only if its FINAL paragraph is
//   exactly our trailer block AND the blob SHA at that commit equals the git blob SHA of the stored content.
// Repo and branch come from env (GITHUB_REPO, GITHUB_BRANCH, default main); base URL from upstreamBase("github").
// In `netlify dev` without the mock base, every call refuses (we never touch the real repo from a laptop).
import { createHash } from "node:crypto";
import { isLocalDev, upstreamBase } from "./site.mts";
import { allowedPathOrNull } from "./allowlist.mts";

export const API_VERSION = "2026-03-10"; // knowledge/agent-console-engineer/docs/github-contents-and-commits.md
export const COMMITTER = { name: "News Pitch Desk Approve", email: "approve@news-pitch-desk.invalid" }; // fixed; [U] GitHub accepts a .invalid address (format-valid; verify once on the scratch repo)
export const REQUEST_TIMEOUT_MS = 20_000;
export const RECONCILE_AFTER_MS = 90_000; // longer than the 60 s function limit, so no approve is still running
export const SUMMARY_MAX = 72;
export const MAX_FILE_BYTES = 200 * 1024;

// Server-side roster (13 agents). scripts/build-agents.mjs derives the same set from .claude/agents/*.md and fails
// the build if they differ; a unit test keeps the two equal. The commit's agent name ALWAYS comes from here.
export const ROSTER: ReadonlySet<string> = new Set([
  "orchestrator", "meta-agent", "software-architect", "api-integration-expert", "mobile-pwa-expert", "security-expert",
  "agent-console-engineer", "ui-designer-apple-liquid-glass", "ux-designer-apple-hig", "qa-engineer", "netlify-engineer",
  "media-relations-strategist", "supabase-auth-engineer",
]);

type Env = Record<string, string | undefined>;
export type GithubConfig = { base: string; repo: string; branch: string; token: string };

export class GithubConfigError extends Error { constructor(code: string) { super(code); this.name = "GithubConfigError"; } }

// Pinned targets (Ruby B2). Production may write ONLY to the owner's repo on main; local dev ONLY to the mock's
// test repo. The token (Authorization header) therefore only ever goes to https://api.github.com or the local mock.
export const PROD_REPO = "bambi-writer/news-pitch-desk";
export const PROD_BRANCH = "main";
export const PROD_BASE = "https://api.github.com";
export const DEV_REPO = "test-owner/test-repo";

/** Reads env; throws GithubConfigError (never logs values). */
export function githubConfig(env: Env = process.env): GithubConfig {
  const local = isLocalDev(env);
  if (env.NETLIFY_DEV === "true" && !local) throw new GithubConfigError("dev-without-mocks");
  const repo = env.GITHUB_REPO ?? "";
  const branch = env.GITHUB_BRANCH || "main";
  if (local) {
    if (repo !== DEV_REPO) throw new GithubConfigError("bad-repo");
  } else {
    if (repo !== PROD_REPO) throw new GithubConfigError("bad-repo");
    if (branch !== PROD_BRANCH) throw new GithubConfigError("bad-branch");
  }
  const token = env.GITHUB_TOKEN ?? "";
  if (!token) throw new GithubConfigError("no-token");
  const base = upstreamBase("github", env);
  if (local ? !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/github$/.test(base) : base !== PROD_BASE) throw new GithubConfigError("bad-base");
  return { base, repo, branch, token };
}

const headers = (token: string) => ({
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": API_VERSION,
  "Content-Type": "application/json",
  "User-Agent": "news-pitch-desk-console",
});
const encPath = (p: string) => p.split("/").map(encodeURIComponent).join("/");
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const timeout = () => AbortSignal.timeout(REQUEST_TIMEOUT_MS);

/** One line, no control characters (C0, DEL, C1, U+2028/2029), collapsed spaces, <= 72 code points. */
export function sanitizeSummary(s: unknown): string {
  const one = String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  const capped = [...one].slice(0, SUMMARY_MAX).join("").trimEnd();
  return capped || "proposed change";
}

export function commitMessage(p: { agent: unknown; id: unknown; summary: unknown }, roster: ReadonlySet<string> = ROSTER): string {
  if (typeof p.agent !== "string" || !roster.has(p.agent)) throw new Error("unknown-agent");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(p.id))) throw new Error("bad-proposal-id");
  return `agent(${p.agent}): ${sanitizeSummary(p.summary)}\n\nProposal: ${p.id}\nApproved-by: owner`;
}

/** Git blob SHA-1 of text (what the Contents API reports as `sha`). */
export function gitBlobSha(text: string): string {
  const buf = Buffer.from(text, "utf8");
  return createHash("sha1").update(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf])).digest("hex");
}

/** True only if the LAST paragraph of the message is exactly our trailer block for this id. */
export function hasOurTrailer(message: unknown, id: string): boolean {
  const paras = String(message ?? "").replace(/\r\n/g, "\n").replace(/\n+$/, "").split(/\n{2,}/);
  if (paras.length < 2) return false;
  const lines = paras[paras.length - 1].split("\n");
  return lines.length === 2 && lines[0] === `Proposal: ${id}` && lines[1] === "Approved-by: owner";
}

// ---------------------------------------------------------------------------------------------------------
// Proposal time: read the current file.

export type FileRead =
  | { ok: true; exists: false; sha: null; text: null }
  | { ok: true; exists: true; sha: string; text: string }
  | { ok: false; reason: "not-a-file" | "too-large" | "not-text" | "github-token" | "github-forbidden" | "github-busy" | "github-error" };

export async function readFileForProposal(cfg: GithubConfig, path: string, fetchImpl: typeof fetch = fetch): Promise<FileRead> {
  const safe = allowedPathOrNull(path);
  if (!safe) return { ok: false, reason: "github-error" }; // callers check the allow-list first; never fetch a denied path
  let res: Response;
  try {
    res = await fetchImpl(`${cfg.base}/repos/${cfg.repo}/contents/${encPath(safe)}?ref=${encodeURIComponent(cfg.branch)}`, { headers: headers(cfg.token), signal: timeout() });
  } catch { return { ok: false, reason: "github-busy" }; }
  if (res.status === 404) return { ok: true, exists: false, sha: null, text: null };
  if (res.status === 401) return { ok: false, reason: "github-token" };
  if (res.status === 429 || res.status >= 500 || (res.status === 403 && (res.headers.get("x-ratelimit-remaining") === "0" || res.headers.has("retry-after"))))
    return { ok: false, reason: "github-busy" };
  if (res.status === 403) return { ok: false, reason: "github-forbidden" };
  if (res.status !== 200) return { ok: false, reason: "github-error" };
  const j: any = await res.json().catch(() => null);
  if (!j || Array.isArray(j) || j.type !== "file" || typeof j.sha !== "string") return { ok: false, reason: "not-a-file" }; // dir, symlink, submodule
  if (Number(j.size) > MAX_FILE_BYTES) return { ok: false, reason: "too-large" };
  if (j.encoding !== "base64" || typeof j.content !== "string") return { ok: false, reason: "not-text" };
  const bytes = Buffer.from(j.content.replace(/\n/g, ""), "base64");
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return { ok: false, reason: "not-text" }; }
  if (gitBlobSha(text) !== j.sha) return { ok: false, reason: "github-error" }; // the content we diff against IS baseSha
  return { ok: true, exists: true, sha: j.sha, text };
}

// ---------------------------------------------------------------------------------------------------------
// Approve time: the single PUT.

export type CommitOutcome =
  | { ok: true; commit: string; url: string | null }
  | { ok: false; outcome: "stale"; reason: "stale" }                                   // 409, or 422 on a new file
  | { ok: false; outcome: "refused"; reason: "path-not-allowed" | "unknown-agent" | "bad-proposal-id" | "github-token" | "github-forbidden" | "github-rejected" }
  | { ok: false; outcome: "busy"; reason: "github-busy" }                              // 403 rate limit / 429: nothing written
  | { ok: false; outcome: "unknown"; reason: string };                                 // 5xx / timeout: reconcile decides

export async function putProposal(
  cfg: GithubConfig,
  proposal: { id: string; agent: string; path: string; content: string; baseSha: string | null; summary: string },
  { roster = ROSTER, fetchImpl = fetch as typeof fetch } = {},
): Promise<CommitOutcome> {
  const path = allowedPathOrNull(proposal.path);
  if (!path) return { ok: false, outcome: "refused", reason: "path-not-allowed" };
  let message: string;
  try { message = commitMessage(proposal, roster); }
  catch (e) { return { ok: false, outcome: "refused", reason: (e as Error).message as "unknown-agent" | "bad-proposal-id" }; }

  const body: Record<string, unknown> = { message, content: b64(proposal.content), branch: cfg.branch, committer: COMMITTER };
  if (proposal.baseSha) body.sha = proposal.baseSha; // the SHA the owner reviewed against, never a fresh read

  let res: Response;
  try {
    res = await fetchImpl(`${cfg.base}/repos/${cfg.repo}/contents/${encPath(path)}`, { method: "PUT", headers: headers(cfg.token), body: JSON.stringify(body), signal: timeout() });
  } catch { return { ok: false, outcome: "unknown", reason: "commit-failed-timeout" }; }

  if (res.status === 200 || res.status === 201) {
    const j: any = await res.json().catch(() => null);
    const sha = j?.commit?.sha;
    if (typeof sha !== "string") return { ok: false, outcome: "unknown", reason: "commit-failed-bad-response" };
    const url = typeof j?.commit?.html_url === "string" && j.commit.html_url.startsWith("https://github.com/") ? j.commit.html_url : null;
    return { ok: true, commit: sha, url };
  }
  if (res.status === 409) return { ok: false, outcome: "stale", reason: "stale" };
  if (res.status === 422 && !proposal.baseSha) return { ok: false, outcome: "stale", reason: "stale" }; // new file now exists [U: status]
  if (res.status === 401) return { ok: false, outcome: "refused", reason: "github-token" };
  if (res.status === 429 || (res.status === 403 && (res.headers.get("x-ratelimit-remaining") === "0" || res.headers.has("retry-after"))))
    return { ok: false, outcome: "busy", reason: "github-busy" };
  if (res.status === 403 || res.status === 404) return { ok: false, outcome: "refused", reason: "github-forbidden" }; // no permission / branch protection: surface, never bypass
  if (res.status === 422) return { ok: false, outcome: "refused", reason: "github-rejected" };
  return { ok: false, outcome: "unknown", reason: `commit-failed-${res.status}` };
}

// ---------------------------------------------------------------------------------------------------------
// Reconcile (read-only, never re-sends).

export type ReconcileAction = { action: "wait" | "pending" | "stale" | "retry-later" } | { action: "committed"; commit: string };

export async function reconcileProposal(
  cfg: GithubConfig,
  proposal: { id: string; path: string; content: string; baseSha: string | null; status: string; committingAt?: number },
  { now = Date.now(), fetchImpl = fetch as typeof fetch } = {},
): Promise<ReconcileAction> {
  if (proposal.status !== "committing") return { action: "wait" };
  if (!(now - Number(proposal.committingAt) > RECONCILE_AFTER_MS)) return { action: "wait" };
  const path = allowedPathOrNull(proposal.path);
  if (!path) return { action: "stale" }; // a tampered stored path: never committed by us (putProposal refuses it)
  const h = headers(cfg.token);
  const get = async (url: string) => { try { return await fetchImpl(url, { headers: h, signal: timeout() }); } catch { return null; } };
  const want = gitBlobSha(proposal.content);
  const contentsUrl = (ref: string) => `${cfg.base}/repos/${cfg.repo}/contents/${encPath(path)}?ref=${encodeURIComponent(ref)}`;

  const list = await get(`${cfg.base}/repos/${cfg.repo}/commits?sha=${encodeURIComponent(cfg.branch)}&path=${encodeURIComponent(path)}&per_page=20`);
  if (!list || list.status !== 200) return { action: "retry-later" };
  const commits: any[] = await list.json().catch(() => null);
  if (!Array.isArray(commits)) return { action: "retry-later" };
  for (const c of commits) {
    if (typeof c?.sha !== "string" || !hasOurTrailer(c.commit?.message, proposal.id)) continue;
    const at = await get(contentsUrl(c.sha));
    if (!at || at.status !== 200) return { action: "retry-later" };
    if ((await at.json().catch(() => null))?.sha === want) return { action: "committed", commit: c.sha };
  }

  const cur = await get(contentsUrl(cfg.branch));
  if (!cur) return { action: "retry-later" };
  if (proposal.baseSha === null) {
    if (cur.status === 404) return { action: "pending" };
    if (cur.status === 200) return { action: "stale" };
    return { action: "retry-later" };
  }
  if (cur.status === 200) return { action: (await cur.json().catch(() => null))?.sha === proposal.baseSha ? "pending" : "stale" };
  if (cur.status === 404) return { action: "stale" };
  return { action: "retry-later" };
}

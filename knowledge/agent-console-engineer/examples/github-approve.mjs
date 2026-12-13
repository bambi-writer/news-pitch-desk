// The Approve path's GitHub step: commit ONE allow-listed file to main with optimistic concurrency.
// docs/06 §4 and docs/07 (condition C4): send sha = the STORED proposal.baseSha, never a freshly read SHA,
// so GitHub itself refuses (409) if the file changed after the proposal. New file (baseSha null): send no sha.
// Session, CSRF, step-up token, status lock (pending → committing) and re-validation happen BEFORE this call.
// Security review 2026-12-13 (item 2, commit-trailer forgery): the summary is sanitised to one short line and
// the agent name comes from the server-side roster, so model output can never write its own trailer lines.
// Monthly approve cap (10/month, owner 2026-12-13): only changes that go live count. Pass this function's result,
// and later reconcileProposal's result, to slotAction() in ./approve-cap.mjs: "keep" (committed), "release" (refused or
// stale: give the slot back with releaseSlot) or "hold" (5xx/timeout: reconcile decides).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isAllowedPath } from "./allowlist.mjs";

const API = "https://api.github.com";
const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
const ghHeaders = (token) => ({ Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2026-03-10", "Content-Type": "application/json" });
const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");

// Server-side roster: built from .claude/agents/*.md at build time (the public-safe agent index), never from model output.
// 13 agents since supabase-auth-engineer (Garnet) joined on 2026-12-13. rosterFromAgentFiles() derives the same set from
// the agent files; the test keeps this constant and the files in step, so a new agent cannot be forgotten here.
export const ROSTER = new Set([
  "orchestrator", "meta-agent", "software-architect", "api-integration-expert", "mobile-pwa-expert", "security-expert",
  "agent-console-engineer", "ui-designer-apple-liquid-glass", "ux-designer-apple-hig", "qa-engineer", "netlify-engineer",
  "media-relations-strategist", "supabase-auth-engineer",
]);

// Build-time helper: read `name:` from each agent file's YAML frontmatter. Fails closed (throws) on a file without
// frontmatter, a missing or malformed name, a name that differs from the file name, or a duplicate.
export function rosterFromAgentFiles(dir) {
  const names = new Set();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".md")).sort()) {
    const text = readFileSync(join(dir, file), "utf8").replace(/\r\n/g, "\n");
    const fm = /^---\n([\s\S]*?)\n---(\n|$)/.exec(text);
    if (!fm) throw new Error(`no-frontmatter:${file}`);
    const m = /^name:[ \t]*["']?([^"'\n]*?)["']?[ \t]*$/m.exec(fm[1]);
    const name = m?.[1];
    if (!name || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) throw new Error(`bad-name:${file}`);
    if (`${name}.md` !== file) throw new Error(`name-mismatch:${file}`);
    if (names.has(name)) throw new Error(`duplicate:${name}`);
    names.add(name);
  }
  return names;
}

export const SUMMARY_MAX = 72;
// One line, no control characters (C0, DEL, C1, Unicode line/paragraph separators), collapsed spaces, ≤ 72 chars.
export function sanitizeSummary(s) {
  const one = String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  const capped = [...one].slice(0, SUMMARY_MAX).join("").trimEnd(); // cap by code point, not UTF-16 unit
  return capped || "proposed change";
}

export function commitMessage(p, roster = ROSTER) {
  if (!roster.has(p.agent)) throw new Error("unknown-agent");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(p.id))) throw new Error("bad-proposal-id");
  return `agent(${p.agent}): ${sanitizeSummary(p.summary)}\n\nProposal: ${p.id}\nApproved-by: owner`;
}

// Git blob SHA-1 of the stored content: what GitHub's contents API reports as `sha` for that file.
export const gitBlobSha = (text) => {
  const buf = Buffer.from(text, "utf8");
  return createHash("sha1").update(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf])).digest("hex");
};

// True only if the LAST paragraph of the message is exactly our trailer block for this id.
// A "Proposal: <id>" line anywhere else (subject, body, a forged earlier paragraph) does not count.
export function hasOurTrailer(message, id) {
  const paras = String(message).replace(/\r\n/g, "\n").replace(/\n+$/, "").split(/\n{2,}/);
  if (paras.length < 2) return false;
  const lines = paras[paras.length - 1].split("\n");
  return lines.length === 2 && lines[0] === `Proposal: ${id}` && lines[1] === "Approved-by: owner";
}

export async function approveProposal({ proposal, repo, token, roster = ROSTER, fetchImpl = fetch }) {
  if (!isAllowedPath(proposal.path)) return { ok: false, reason: "path-not-allowed" };
  let message;
  try { message = commitMessage(proposal, roster); } catch (e) { return { ok: false, reason: e.message }; }
  const url = `${API}/repos/${repo}/contents/${encPath(proposal.path)}`;

  const body = { message, content: b64(proposal.newContent), branch: "main" };
  if (proposal.baseSha) body.sha = proposal.baseSha;                 // update: the SHA the owner reviewed against

  const put = await fetchImpl(url, { method: "PUT", headers: ghHeaders(token), body: JSON.stringify(body) });
  if (put.status === 409) return { ok: false, reason: "stale" };      // file changed since the proposal
  if (put.status === 422 && !proposal.baseSha) return { ok: false, reason: "stale" }; // new file already exists [U: exact status]
  if (put.status !== 200 && put.status !== 201) return { ok: false, reason: `commit-failed-${put.status}` }; // leave "committing", reconcile
  const j = await put.json();
  return { ok: true, commit: j.commit.sha };
}

// Reconcile a proposal stuck in "committing" (docs/06 §4, security review items 2 and 5). Never re-sends the commit.
// Returns { action: "wait" | "committed" | "pending" | "stale" | "retry-later", commit? }.
export const RECONCILE_AFTER_MS = 90_000; // longer than the 60 s sync function limit, so no approve is still running
export async function reconcileProposal({ proposal, repo, token, now = Date.now(), fetchImpl = fetch }) {
  if (proposal.status !== "committing") return { action: "wait" };
  if (!(now - proposal.committingAt > RECONCILE_AFTER_MS)) return { action: "wait" };
  const headers = ghHeaders(token);
  const want = gitBlobSha(proposal.newContent);

  // 1. Recent commits touching the path (default branch = main) [U: confirm list default branch in the commits doc].
  const list = await fetchImpl(`${API}/repos/${repo}/commits?path=${encodeURIComponent(proposal.path)}&per_page=20`, { headers });
  if (list.status !== 200) return { action: "retry-later" };
  for (const c of await list.json()) {
    if (!hasOurTrailer(c.commit?.message, proposal.id)) continue;
    // 2. Trailer alone is not proof: the file AT that commit must be exactly the stored content.
    const at = await fetchImpl(`${API}/repos/${repo}/contents/${encPath(proposal.path)}?ref=${encodeURIComponent(c.sha)}`, { headers });
    if (at.status !== 200) return { action: "retry-later" };
    if ((await at.json()).sha === want) return { action: "committed", commit: c.sha };
  }

  // 3. Not found: back to pending only if main still looks exactly like the owner's review base.
  const cur = await fetchImpl(`${API}/repos/${repo}/contents/${encPath(proposal.path)}?ref=main`, { headers });
  if (proposal.baseSha === null) {                       // new file: "still has baseSha" means "still absent"
    if (cur.status === 404) return { action: "pending" };
    if (cur.status === 200) return { action: "stale" };
    return { action: "retry-later" };
  }
  if (cur.status === 200) return { action: (await cur.json()).sha === proposal.baseSha ? "pending" : "stale" };
  if (cur.status === 404) return { action: "stale" };     // file deleted since the proposal
  return { action: "retry-later" };
}

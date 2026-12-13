// The Approve path's GitHub step: commit ONE allow-listed file to main with optimistic concurrency.
// docs/06 §4 and docs/07 (condition C4): send sha = the STORED proposal.baseSha, never a freshly read SHA,
// so GitHub itself refuses (409) if the file changed after the proposal. New file (baseSha null): send no sha.
// Session, CSRF, step-up token, status lock (pending → committing) and re-validation happen BEFORE this call.
import { isAllowedPath } from "./allowlist.mjs";

const API = "https://api.github.com";
const b64 = (s) => Buffer.from(s, "utf8").toString("base64");

export const commitMessage = (p) => `agent(${p.agent}): ${p.summary}\n\nProposal: ${p.id}\nApproved-by: owner`;

export async function approveProposal({ proposal, repo, token, fetchImpl = fetch }) {
  if (!isAllowedPath(proposal.path)) return { ok: false, reason: "path-not-allowed" };
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2026-03-10", "Content-Type": "application/json" };
  const url = `${API}/repos/${repo}/contents/${proposal.path.split("/").map(encodeURIComponent).join("/")}`;

  const body = { message: commitMessage(proposal), content: b64(proposal.newContent), branch: "main" };
  if (proposal.baseSha) body.sha = proposal.baseSha;                 // update: the SHA the owner reviewed against

  const put = await fetchImpl(url, { method: "PUT", headers, body: JSON.stringify(body) });
  if (put.status === 409) return { ok: false, reason: "stale" };      // file changed since the proposal
  if (put.status === 422 && !proposal.baseSha) return { ok: false, reason: "stale" }; // new file already exists [U: exact status]
  if (put.status !== 200 && put.status !== 201) return { ok: false, reason: `commit-failed-${put.status}` }; // leave "committing", reconcile
  const j = await put.json();
  return { ok: true, commit: j.commit.sha };
}

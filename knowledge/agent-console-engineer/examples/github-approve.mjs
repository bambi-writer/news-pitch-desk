// The Approve path: optimistic-concurrency commit of ONE allow-listed file to main.
import { isAllowedPath } from "./allowlist.mjs";

const API = "https://api.github.com";
const b64 = (s) => Buffer.from(s, "utf8").toString("base64");

export async function approveProposal({ proposal, repo, token, fetchImpl = fetch }) {
  if (!isAllowedPath(proposal.path)) return { ok: false, reason: "path-not-allowed" };
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2026-03-10" };
  const url = `${API}/repos/${repo}/contents/${proposal.path.split("/").map(encodeURIComponent).join("/")}`;

  const cur = await fetchImpl(`${url}?ref=main`, { headers });
  if (cur.status !== 200) return { ok: false, reason: `read-failed-${cur.status}` };
  const { sha } = await cur.json();
  if (sha !== proposal.baseSha) return { ok: false, reason: "changed-since-proposal" };

  const put = await fetchImpl(url, {
    method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ message: `Console: ${proposal.summary} (approved by owner)`, content: b64(proposal.newContent), sha, branch: "main" }),
  });
  if (put.status === 409) return { ok: false, reason: "changed-since-proposal" };
  if (put.status !== 200 && put.status !== 201) return { ok: false, reason: `commit-failed-${put.status}` };
  const j = await put.json();
  return { ok: true, commit: j.commit.sha };
}

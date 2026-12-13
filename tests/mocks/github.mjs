// Mock GitHub REST (Contents + Commits) for tests/mocks/server.mjs. Never a real service.
// - Accepts ONLY repo test-owner/test-repo; any other repo -> 403 (so a mis-set GITHUB_REPO can't "work").
// - Requires "Authorization: Bearer test-token-not-real" (else 401), like a revoked token.
// - Files live in state.githubFiles {path: {text, sha}}. A path not in state falls back (read-only) to the
//   working-tree file of this repo, so diffs look real; writes only ever go to state.
// - Commits are pushed to state.commits {sha, path, message, branch, blobSha, sentSha} (Quartz contract).
// - Control route (tests only): POST /github/__mode {put: 409|422|401|403|429|502|null, delay?: ms}
//   forces the next PUT result; GET /github/__mode shows it.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const REPO = "test-owner/test-repo";
export const TOKEN = "test-token-not-real";

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
export const blobSha = (text) => {
  const buf = Buffer.from(text, "utf8");
  return createHash("sha1").update(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf])).digest("hex");
};

function safePath(p) {
  if (!p || p.includes("\\") || p.includes("\0") || p.startsWith("/")) return null;
  const parts = p.split("/");
  if (parts.some((s) => s === "" || s === "." || s === "..")) return null;
  return parts.join("/");
}

function files(state) { return (state.githubFiles ??= {}); }

/** Current file at path on main: state first, then the working tree (read-only fallback). */
function currentFile(state, path) {
  const f = files(state);
  if (Object.hasOwn(f, path)) return f[path]; // may be null = deleted
  if (/^(\.git|node_modules|\.netlify)(\/|$)/.test(path) || /(^|\/)\.env/i.test(path)) return null; // never serve these
  try {
    const full = join(ROOT, path);
    if (!statSync(full).isFile()) return { dir: true };
    const text = readFileSync(full, "utf8");
    return { text, sha: blobSha(text) };
  } catch { return null; }
}

function contentResponse(path, file) {
  return json(200, { type: "file", path, name: path.split("/").pop(), sha: file.sha, size: Buffer.byteLength(file.text), encoding: "base64", content: Buffer.from(file.text, "utf8").toString("base64").replace(/(.{60})/g, "$1\n") });
}

export async function handle(req, url, state) {
  state.commits ??= [];
  if (url.pathname === "/__mode") {
    if (req.method === "POST") { state.githubMode = await req.json().catch(() => ({})); return json(200, { ok: true }); }
    return json(200, state.githubMode ?? {});
  }
  const m = /^\/repos\/([^/]+)\/([^/]+)\/(contents|commits)(?:\/(.*))?$/.exec(url.pathname);
  if (!m) return null;
  if ((req.headers.get("authorization") ?? "") !== `Bearer ${TOKEN}`) return json(401, { message: "Bad credentials" });
  if (`${m[1]}/${m[2]}` !== REPO) return json(403, { message: "Resource not accessible by personal access token" });

  if (m[3] === "commits" && req.method === "GET") {
    const path = url.searchParams.get("path");
    const list = state.commits.filter((c) => !path || c.path === path).slice().reverse().slice(0, Number(url.searchParams.get("per_page") ?? 30));
    return json(200, list.map((c) => ({ sha: c.sha, commit: { message: c.message } })));
  }
  if (m[3] !== "contents") return null;
  const path = safePath(decodeURIComponent(m[4] ?? ""));
  if (!path) return json(404, { message: "Not Found" });

  if (req.method === "GET") {
    const ref = url.searchParams.get("ref") ?? "main";
    if (ref !== "main") { // a commit sha: the file as of that commit
      const c = [...state.commits].reverse().find((x) => x.sha === ref);
      if (!c) return json(404, { message: "No commit found for the ref" });
      const at = [...state.commits].slice(0, state.commits.indexOf(c) + 1).reverse().find((x) => x.path === path);
      return at ? contentResponse(path, { text: at.text, sha: at.blobSha }) : json(404, { message: "Not Found" });
    }
    const f = currentFile(state, path);
    if (!f) return json(404, { message: "Not Found" });
    if (f.dir) return json(200, [{ type: "file", name: "x", path: `${path}/x` }]); // directory listing (an array)
    return contentResponse(path, f);
  }

  if (req.method === "PUT") {
    const body = await req.json().catch(() => null);
    if (!body || typeof body.message !== "string" || typeof body.content !== "string") return json(422, { message: "Invalid request" });
    if (body.committer && (!body.committer.name || !body.committer.email)) return json(422, { message: "committer needs name and email" });
    const forced = state.githubMode?.put;
    if (forced) { state.githubMode = { ...state.githubMode, put: null }; return json(forced, { message: `forced ${forced}` }, forced === 429 ? { "retry-after": "60" } : {}); }
    if ((body.branch ?? "main") !== "main") return json(404, { message: "Branch not found" });
    const cur = currentFile(state, path);
    if (cur?.dir) return json(422, { message: "path is a directory" });
    if (cur && !body.sha) return json(422, { message: "Invalid request.\n\n\"sha\" wasn't supplied." });
    if (cur && body.sha !== cur.sha) return json(409, { message: `${path} does not match ${body.sha}` });
    if (!cur && body.sha) return json(409, { message: "sha does not match" }); // [U] real GitHub's answer for a deleted file
    const text = Buffer.from(body.content, "base64").toString("utf8");
    const sha = randomBytes(20).toString("hex");
    const commit = { sha, path, message: body.message, branch: "main", blobSha: blobSha(text), sentSha: body.sha ?? null, text };
    state.commits.push(commit);
    files(state)[path] = { text, sha: commit.blobSha };
    return json(cur ? 200 : 201, { content: { path, sha: commit.blobSha }, commit: { sha, message: body.message, html_url: `https://github.com/${REPO}/commit/${sha}` } });
  }
  return json(405, { message: "Method not allowed" });
}

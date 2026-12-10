---
name: github-commits
description: "Committing approved agent proposals to GitHub with a fine-grained token via the Contents API. Use for the Approve path, token setup and commit audits."
user-invocable: false
---

# GitHub commits from the Agent Console

- **Token:** fine-grained personal access token, resource owner = repo owner, **only `bambi-writer/news-pitch-desk`**, permission **Contents: read and write** (Metadata read is implied). No Workflows permission, so `.github/workflows/**` stays unwritable. Short expiry; rotate. Stored as `GITHUB_TOKEN` env var.
- **Owner decision:** Approve commits **straight to `main`**; Netlify then deploys production. The owner's review is the Approve screen (full diff, path, size, rationale) plus password re-entry.
- `PUT /repos/{owner}/{repo}/contents/{path}` with `message`, base64 `content`, `branch: main`, fixed `committer`, and **`sha` of the current file when updating** [V]. `409` = file changed since the proposal → mark stale, ask the agent to regenerate.
- Commit only the **stored** proposal (ignore any content the browser sends); recheck the path allow-list and content hash at approve time.
- Commit message: `agent(<name>): <summary>` + `Proposal: <id>` + `Approved-by: owner`. Write an `audit` entry with the commit SHA.
- One Contents call = one file = one commit = one deploy; batch multi-file changes later via the Git Data API if needed **[R]**.
- If `main` gets branch protection that blocks the token, Approve will fail: surface the error, never bypass.

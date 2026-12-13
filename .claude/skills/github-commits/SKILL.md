---
name: github-commits
description: "Committing approved agent proposals to GitHub with a fine-grained token via the Contents API. Use for the Approve path, token setup and commit audits."
user-invocable: false
---

# GitHub commits from the Agent Console

- **Token:** fine-grained personal access token, resource owner = repo owner, **only `bambi-writer/news-pitch-desk`**, permission **Contents: read and write** (Metadata read is implied). No Workflows permission, so `.github/workflows/**` stays unwritable. Short expiry; rotate. Stored as `GITHUB_TOKEN` env var.
- **Owner decision:** Approve commits **straight to `main`**; Netlify then deploys production. The owner's review is the Approve screen (full diff, path, size, rationale) plus a fresh TOTP step-up (docs/11).
- `PUT /repos/{owner}/{repo}/contents/{path}` with `message`, base64 `content`, `branch: main`, fixed `committer`, and, when updating, the **stored `baseSha`** captured by the GET at *proposal* time [V]. Approve makes **no GET**; never read and send the current SHA (it would overwrite a later change). `409` = file changed since the proposal → mark `stale`, ask the agent to regenerate. New file: no `sha`; "still has baseSha" means "still absent".
- Commit only the **stored** proposal (ignore any content the browser sends); recheck the path allow-list and content hash at approve time.
- **Approve order:** cheap checks first (Fetch-Metadata/Origin, bearer + role + aal2, kill switch, `body.proposalId === :id`, consume step-up token, strong load, pending and < 24 h, allow-list, read-only cap check) → `pending → committing` lock + CAS reservation of a monthly slot → content checks (re-hash, size, secret scan, schema) → PUT with `baseSha`. Any refusal after the lock → terminal `refused`, never left `committing`.
- **Monthly cap 10** (calendar month, America/New_York; owner 2026-12-13, because each production deploy costs 15 of the Free plan's 300 monthly credits); constant in `netlify/functions/_lib`; only commits that go live count; the reserved slot is released on refusal, stale or failure.
- **Commit message:** `agent(<name>): <summary>`; summary sanitised (control chars, CR, LF stripped; ≤ 72 chars); agent name from the server roster, not the model. Final block: `Proposal: <id>` + `Approved-by: owner`. Write an `audit` entry with the commit SHA.
- **Reconcile** only proposals `committing` > 90 s: mark `committed` only if the final trailer block matches **and** the blob SHA at that commit equals the git blob SHA of the stored content; otherwise never re-send.
- One Contents call = one file = one commit = one deploy; batch multi-file changes later via the Git Data API if needed **[R]**.
- If `main` gets branch protection that blocks the token, Approve will fail: surface the error, never bypass.

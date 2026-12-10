# GitHub REST: repository contents and commits

Sources (retrieved 2026-12-10):
- Repository contents: https://docs.github.com/en/rest/repos/contents
- Commits: https://docs.github.com/en/rest/commits/commits

Headers:
- `Authorization: Bearer $GITHUB_TOKEN`
- `Accept: application/vnd.github+json`
- `X-GitHub-Api-Version: 2026-03-10` (the version shown on the docs page)

## Get file contents
`GET /repos/{owner}/{repo}/contents/{path}?ref=main`
- For a file, the response has `type: "file"`, `encoding: "base64"`, `content` (Base64 with `\n` line breaks), `sha` (the **blob SHA**), `size`, `html_url`.
- Files of 1–100 MB support only the `raw` or `object` media types. Our files are small.
- A fine-grained token needs "Contents" read.

## Create or update file contents
`PUT /repos/{owner}/{repo}/contents/{path}`

Body:
- `message` (required)
- `content` (required, **Base64**)
- `sha` is **required when updating**: the blob SHA of the file being replaced.
- `branch` (defaults to the default branch)
- `committer` and `author` objects (`name` and `email` required, else **422**)

Status codes:
- `200` updated
- `201` created
- `404`
- **`409` Conflict**: the sha is stale, because someone changed the file since we read it.
- `422` validation failed

**Don't run this endpoint and Delete in parallel**, since concurrent requests conflict. Run them in sequence.

A fine-grained token needs "Contents" **write**.

## Commits
- `GET /repos/{owner}/{repo}/commits?path=<file>&per_page=10` lists the history of a file (the audit view).
- `GET /repos/{owner}/{repo}/commits/{ref}` gets one commit, with `files[].patch` holding the diff.

## Our Approve flow (straight to `main`, owner decision 2026-12-10)
1. When the proposal is made, store `{path, baseSha, newContent}` in Blobs.
2. On Approve:
   - Re-check the session, CSRF token and allow-list.
   - `GET` the file. If `sha !== baseSha`, stop and show "file changed since proposal".
   - Otherwise `PUT` with `sha: baseSha` and `branch: "main"`.
3. On 409, show the same "changed" message, never retry blindly.
4. The commit to `main` triggers the Netlify production deploy. Undo is Netlify's one-click rollback.

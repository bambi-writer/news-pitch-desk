# Example 1: Design note: Approve flow (format every design note follows)

**Problem:** The owner approves an agent-proposed file change from the console. It must land on `main` exactly once, only if the file hasn't changed since the proposal, and never for a disallowed path.

**Constraints:**
- Sync function, 60 s.
- GitHub Contents API: PUT needs `sha`, returns 409 on conflict, must run serially.
- Fine-grained token (Contents read/write, one repository).
- Blobs last-write-wins.

**Design:** (updated 2026-12-13 for security conditions C1, C4-C7)
1. The sheet first calls `POST /api/auth/step-up {password, proposalId}` (in `auth-login.mts`, rate-limit rule 1). It returns a single-use token (≤ 5 min) bound to `{sessionId, proposalId, contentHash}`.
2. `POST /api/console/proposals/:id/approve {proposalId, contentHash, stepUpToken}` checks the session (30 min idle / 12 h absolute), CSRF and the kill switch. It never receives the password or content.
3. Consume the step-up token with `onlyIfMatch`. Load the proposal with `consistency: "strong"`. Status must be `pending` and age < 24 h.
4. **Claim it:** write status `committing` with `onlyIfMatch: <etag>`. If the write fails, another click already claimed it: return `409 already in progress`.
5. Re-hash the stored content; re-check allow-list, size, secret scan, JSON schema and the 20/day cap.
6. PUT with `sha: proposal.baseSha` (no `sha` for a new file) and `branch: main`. **No GET of the current SHA**: GitHub's own 409 is the conflict check. On 409 (or "already exists" for a new file **[U: likely 422]**), mark it `stale`.
7. On 200/201: write `committed` + commit SHA, plus an audit record (actor `owner`). On 5xx/timeout: leave `committing` for the reconcile step.

**Alternatives rejected:**
- A PR + merge flow (the owner chose straight-to-main).
- Committing from a background function (the owner wants immediate feedback, and the work fits in 60 s).
- GET-then-PUT with the current SHA (would overwrite changes made after the owner's review).
- A third Netlify rate-limit rule for approve (the Free plan has 2; step-up + in-app limits cover it).

**Failure modes:**
- Double-click / second tab: the `committing` lock handles it.
- Crash after GitHub accepted the commit: the reconcile step finds the `Proposal: <id>` trailer (or matching blob SHA) on `main` and marks it `committed`. It never commits twice.
- GitHub down: reconcile finds no commit, the file still has `baseSha`, so the proposal returns to `pending` and the UI says "try again" (a new step-up is needed).
- Token expired (401): show "token needs renewing" and send an alert in the next digest.

**Security review needed:** yes (auth, token, commit). **QA:** Playwright test with mocked `/api/console/proposals/:id/approve` responses and unit tests for each branch.

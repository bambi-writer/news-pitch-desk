# Example 1: Design note: Approve flow (format every design note follows)

**Problem:** The owner approves an agent-proposed file change from the console. It must land on `main` exactly once, only if the file hasn't changed since the proposal, and never for a disallowed path.

**Constraints:**
- Sync function, 60 s.
- GitHub Contents API: PUT needs `sha`, returns 409 on conflict, must run serially.
- Fine-grained token (Contents read/write, one repository).
- Blobs last-write-wins.

**Design:**
1. `POST /api/approve {proposalId}` checks the session (fresh < 15 min), CSRF and rate limit.
2. Load the proposal with `consistency: "strong"`. The status must be `awaiting-owner`.
3. **Claim it:** `setJSON("approve-lock/<id>", {...}, { onlyIfNew: true })`. If it isn't modified, another click already claimed it, so return "already processing".
4. Re-check the allow-list on the stored path.
5. GET the file. If `sha ≠ baseSha`, mark the proposal `stale` and stop.
6. PUT with `sha` and `branch: main`. On 409, mark it `stale`.
7. On 200/201: write the proposal `approved` and the commit SHA, plus an audit record.

**Alternatives rejected:**
- A PR + merge flow (the owner chose straight-to-main).
- Committing from a background function (the owner wants immediate feedback, and the work fits in 60 s).

**Failure modes:**
- Double-click: the lock handles it.
- GitHub down: the proposal stays `awaiting-owner` and the UI says "try again".
- Token expired (401): show "token needs renewing" and send an alert in the next digest.

**Security review needed:** yes (auth, token, commit). **QA:** Playwright test with mocked `/api/approve` responses and unit tests for each branch.

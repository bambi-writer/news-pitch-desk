# Example 1: Design note: Approve flow (format every design note follows)

**Problem:** The owner approves an agent-proposed file change from the console. It must land on `main` exactly once, only if the file hasn't changed since the proposal, and never for a disallowed path.

**Constraints:**
- Sync function, 60 s.
- GitHub Contents API: PUT needs `sha`, returns 409 on conflict, must run serially.
- Fine-grained token (Contents read/write, one repository).
- Blobs last-write-wins.

**Design:** (updated 2026-12-13 for security conditions C1, C4-C7, the final security review items 2-5, Supabase Auth (doc 11 §3f) and Ruby's rulings R1/R3; order matches doc 06 §4)
1. The owner first proves they are present **now** with a fresh TOTP code (`mfa.challengeAndVerify` → `aal2`, an `amr` entry `totp` within 5 min). **TOTP only (R1):** the fresh-sign-in fallback is withdrawn; the owner enrols TOTP before being promoted, and with no TOTP factor Approve stays off. Whether a repeat TOTP verify on an `aal2` session writes a new `amr` timestamp is **[U]**: test on the real project; if not, the owner signs out, signs in and enters the code.
2. The sheet then calls `POST /api/auth/step-up {proposalId}` with `Authorization: Bearer <Supabase access token>` (in `auth-stepup.mts`, rate-limit rule 1). It runs the shared check in doc 11 §3e order (Fetch-Metadata/Origin → bearer → ES256-only verify with `node:crypto` against the JWKS, pinned `iss`/`aud`, no `exp` grace → Blobs session ended/not-before/idle/absolute → role `super_admin` from `profiles` under RLS → `aal2` → `getUser()` for revoked sessions → `lastSeen` written only after everything passes), the kill switch and the freshness rule in step 1. It refuses unless the stored proposal is `pending`, and returns a single-use token (≤ 5 min) bound to `{session_id, sub, proposalId, contentHash}`, with `contentHash` read from the stored proposal, never from the client. The app never sees a password (replaced 2026-12-13: password re-entry in `auth-login.mts`).
3. `POST /api/console/proposals/:id/approve {proposalId, contentHash, stepUpToken}` with the same bearer token runs the same shared check (30 min idle / 12 h absolute, not-before, `super_admin` at `aal2`, `getUser()`), the kill switch and `body.proposalId === :id`. CSRF is the Fetch-Metadata/Origin check (no CSRF token: bearer headers are not sent automatically by the browser).
4. Cheap checks before the lock (a refusal here leaves it `pending`): consume the step-up token with `onlyIfMatch`; load the proposal with `consistency: "strong"`; status must be `pending` and age < 24 h; path allow-list; monthly-cap pre-check (read only).
5. **Claim it:** write status `committing` (+ `committingAt`) with `onlyIfMatch: <etag>`. If the write fails, another click already claimed it: return `409 already in progress`. Then reserve one of the 10 monthly commits (calendar month, America/New_York, key `approvals/<YYYY-MM>`; owner 2026-12-13, was 20/day) by compare-and-swap on the counter. **Cap full → back to `pending`** with "Monthly limit reached (10 changes). Nothing was changed. The limit resets on the 1st." (nothing went live, so not `refused`).
6. After the lock: re-hash the stored content against `contentHash`; re-check size, secret scan and JSON schema. **Any refusal after the lock → terminal `refused`** with an audit entry; never left in `committing`.
7. PUT with `sha: proposal.baseSha` (no `sha` for a new file) and `branch: main`. **No GET of the current SHA**: GitHub's own 409 is the conflict check. On 409 (or "already exists" for a new file **[U: likely 422]**), mark it `stale`.
8. On 200/201: write `committed` + commit SHA, plus an audit record (actor = the `super_admin`'s user id + role, never the email). On 5xx/timeout: leave `committing` for the reconcile step.
9. **Only changes that go live count (owner 2026-12-13):** after `refused`, `stale`, or reconcile finding no commit (`pending`/`stale`), release the slot by compare-and-swap. A commit keeps it; an unknown outcome (5xx, still `committing`) holds it until reconcile decides. The counter lists proposal ids, so release is idempotent (example: `knowledge/agent-console-engineer/examples/approve-cap.mjs`).

**Alternatives rejected:**
- A PR + merge flow (the owner chose straight-to-main).
- Committing from a background function (the owner wants immediate feedback, and the work fits in 60 s).
- GET-then-PUT with the current SHA (would overwrite changes made after the owner's review).
- A third Netlify rate-limit rule for approve (the Free plan has 2; step-up + in-app limits cover it).
- `supabase.auth.reauthenticate()` for step-up (its nonce is for `updateUser`, not our endpoints **[U]**).
- Trusting the access token alone for Approve (a stolen token would be enough; the fresh TOTP plus the single-use, proposal-bound step-up token is the control).
- A fresh sign-in as a step-up fallback (withdrawn by R1: Google cannot force a fresh login, and a stolen password alone must never approve).

**Failure modes:**
- Double-click / second tab: the `committing` lock handles it.
- Crash after GitHub accepted the commit: reconcile (only for proposals `committing` > 90 s) finds a commit whose **final trailer block** is `Proposal: <id>` / `Approved-by: owner` **and** whose file blob SHA equals the git blob SHA of the stored content, and marks it `committed`. It never commits twice.
- GitHub down: reconcile finds no commit, the file still has `baseSha` (new file: is still absent), so the proposal returns to `pending` and the UI says "try again" (a new step-up is needed).
- Forged trailer: the summary is one sanitised line (≤ 72 chars) and the agent name comes from the server-side roster, so model output cannot write trailer lines.
- Release write fails after retries: the slot stays counted (cap too strict, never too loose) and the audit log says so.
- GitHub token expired (401): show "token needs renewing" and send an alert in the next digest.
- Supabase down or paused: no step-up and no Approve (fail closed); nothing is committed. Proposals stay `pending`.
- Owner demoted or signed out between step-up and Approve: the shared check fails, the step-up token is never consumed and expires in 5 min.

**Security review needed:** yes (auth, token, commit). **QA:** Playwright test with mocked `/api/console/proposals/:id/approve` responses and unit tests for each branch.

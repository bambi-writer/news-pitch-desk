# Test plan: Agent Console Approve security

Written 2026-12-13 for the owner-approved one-login design and security-expert conditions C1-C11 (docs 05 §2, 06 §4, 07 §3-§9). There is no app code yet: this plan is the definition of done for the build. Evidence legend as elsewhere: **[V]** verified, **[R]** recommendation, **[U]** unverified.

## Scope and ground rules

- Covers: **C4** commit with the stored `baseSha`; **C6** status lock, double-click and crash reconcile; **C9** allow-list (text only, decision docs denied); **C10** kill switch; the **$10 spend-cap 400** error. Also smoke-checks C1/C2/C3/C8 (step-up, lockout, session, CSRF), because Approve depends on them.
- **No real vendors.** GitHub and Claude are faked: unit tests inject `fetchImpl`; browser tests mock `/api/*` with Playwright `page.route` (knowledge/qa-engineer/docs/playwright-mock-apis.md). Blobs uses an in-memory fake with ETags and `onlyIfMatch`/`onlyIfNew` (pattern: knowledge/software-architect/examples/fake-blobs.mjs).
- Real keys never appear in CI. Fixture passwords are test-only.
- Each case lists: **setup → action → expected**. "Audit" means an `audit` entry with actor `owner`, proposal id, path, content hash, outcome, and **no** password, cookie, token or body.

## Unit level (Node `node:test`, run in CI)

### C4: commit uses the stored `baseSha`

| ID | Setup | Action | Expected |
|---|---|---|---|
| C4-1 | Proposal `baseSha: "abc"`; fake GitHub accepts | Approve | Exactly **one** PUT; body `sha === "abc"`, `branch: "main"`, Base64 of the stored content; **no GET** of the current SHA before the PUT |
| C4-2 | File changed on `main` after the proposal; fake GitHub PUT returns **409** | Approve | Proposal → `stale`; UI message "This file changed"; **no retry**, no second PUT; audit `stale` |
| C4-3 | New file, `baseSha: null`; fake returns 201 | Approve | PUT body has **no `sha` key**; proposal → `committed` |
| C4-4 | New file, `baseSha: null`; file created meanwhile; fake returns **422** **[U: real status, likely 422]** | Approve | Proposal → `stale`; no retry. Verify the real status once against a scratch repo and update this row |
| C4-5 | Browser sends extra fields (`content`, `path`, `sha`) in the approve body | Approve | Extra fields ignored; committed content and path are the **stored** ones; or request rejected for unknown fields (either is a pass; record which) |
| C4-6 | Stored content edited in Blobs after the proposal so its hash no longer matches `contentHash` | Approve | Refused before GitHub (re-hash mismatch); audit `refused` |
| C4-7 | Commit message | Approve | Ends with `Proposal: <id>` and `Approved-by: owner` trailers |

Existing runnable coverage: `knowledge/agent-console-engineer/examples/github-approve.test.mjs` (C4-1, C4-2, C4-3, C4-4, C4-7).

### C6: one approve at a time, never twice

| ID | Setup | Action | Expected |
|---|---|---|---|
| C6-1 | Proposal `pending` | Two approve calls at once (same session, two valid step-up tokens) | One wins the `pending → committing` CAS; the other gets **409 "already in progress"**; fake GitHub sees **one** PUT |
| C6-2 | Proposal `committing` | Approve again | 409; no PUT |
| C6-3 | Proposal `committed`, `rejected`, `stale` | Approve | Refused (status not `pending`); no PUT |
| C6-4 | Proposal created 24 h + 1 min ago | Approve | Refused as expired |
| C6-5 | **Crash after commit:** fake GitHub returns 201, then the function "dies" before writing `committed` (proposal left `committing`) | Run reconcile | Finds the commit by the `Proposal: <id>` trailer (or matching blob SHA) → `committed` with that SHA; **no PUT** |
| C6-6 | **Crash before commit:** left `committing`, GitHub has no matching commit, file still at `baseSha` | Run reconcile | Back to `pending`; a new Approve needs a **new** step-up |
| C6-7 | Left `committing`, no matching commit, file SHA ≠ `baseSha` | Run reconcile | `stale` |
| C6-8 | GitHub 502 / timeout on PUT | Approve | Proposal stays `committing`; UI "try again shortly"; reconcile decides (C6-5/6/7); never an automatic second PUT |
| C6-9 | 20 commits already approved today (ET day) | Approve #21 | Refused with a plain message; no PUT; counter not incremented |

### C9: path allow-list (text only, decision docs denied)

Run both at proposal time **and** approve time (the stored path is re-checked).

| ID | Path | Expected |
|---|---|---|
| C9-1 | `docs/pitch-style.md`, `config/beats.json`, `src/content/help/faq.json`, `src/content/templates/pitch.txt`, `src/content/about.md` | allowed |
| C9-2 | `public/images/hero.webp`, `public/images/logo.svg`, `src/content/logo.svg`, `src/content/page.html`, `src/content/app.js`, `src/content/notes` (no extension) | **denied** (no images/SVG/other types in v1) |
| C9-3 | `docs/README.md`, `docs/05-netlify-architecture.md`, `docs/06-agent-console.md`, `docs/07-agent-console-security.md`, `docs/10-sources-and-open-questions.md`, `docs/expert-roster.md`, plus case variants `docs/readme.md`, `docs/EXPERT-ROSTER.md` | **denied** (owner decision 2026-12-13) |
| C9-4 | `.github/…`, `.claude/…`, `netlify.toml`, `netlify/functions/…`, `package.json`, lockfiles, `public/sw.js`, manifest, `.env*`, `*.pem` | denied |
| C9-5 | Traversal and encoding: `docs/../netlify.toml`, `%2e%2e`, double-encoded, backslashes, NUL, absolute, `C:/`, `//`, `./`, empty, > 200 chars | denied |
| C9-6 | `config/beats.json` with invalid JSON or failing the schema | denied at approve |
| C9-7 | Content containing `sk-ant-`, `github_pat_`, `ghp_`, `-----BEGIN`, or an env-var value | denied (secret scan) |
| C9-8 | File > 200 KB, non-UTF-8 bytes | denied |
| C9-9 | Existing GitHub entry at the path is a symlink or directory (`type !== "file"`) | denied |

Existing runnable coverage: `knowledge/security-expert/examples/allowlist.test.mjs` (C9-1 to C9-5). The copy in `knowledge/agent-console-engineer/examples/allowlist.mjs` must stay identical (QA diff check).

### Spend cap: HTTP 400 at $10/month

| ID | Setup | Action | Expected |
|---|---|---|---|
| CAP-1 | Fake Claude returns **400** `invalid_request_error`, message "You have reached your specified API usage limits…" | Console chat | **No retry** (fake sees exactly 1 call); UI shows **"AI paused: monthly limit reached"**; no stack trace or raw error |
| CAP-2 | Same 400 | Pitch draft (background job) | Job ends `failed: ai-paused`, not retried by our code; the job's own retry (Netlify retries background functions after 1 and 2 min **[V]**) must not loop: the job records the cap in Blobs and returns early on re-run |
| CAP-3 | Same 400 | Ingest scoring | Stories saved unscored; digest still sends, with a one-line "AI paused" note; no retry storm (≤ 1 call per run once the cap is seen) |
| CAP-4 | Ordinary 400 (bad request, other message) | Chat | No retry; generic "Something went wrong" (not the cap message) |
| CAP-5 | 429 **with** `retry-after: 3` | Chat | One retry after 3 s if time remains |
| CAP-6 | 429 **without** `retry-after` | Chat | No retry loop; "Claude is busy" |

Existing runnable coverage: `knowledge/agent-console-engineer/examples/claude-retry.test.mjs` (CAP-1 wording and no-retry, CAP-4, CAP-5, CAP-6).

### C10: kill switch

| ID | Setup | Action | Expected |
|---|---|---|---|
| C10-1 | `CONSOLE_ENABLED=false` | Console chat, step-up, approve, reject | **503** each, plain "Agent Console is turned off"; no Claude or GitHub call |
| C10-2 | `CONSOLE_ENABLED=false` | App login, Today, stories, pitch draft | **Work normally** (kill switch does not lock the owner out of the app) |
| C10-3 | Env on, Blobs flag `console-enabled=false` | Same as C10-1 | Same as C10-1 (instant switch, strong read) |
| C10-4 | Console open in a session, switch flipped | Next console request | 503; console access ends in the open session; the app session itself survives |
| C10-5 | GitHub token revoked (fake returns 401) | Approve | Proposal not committed; "GitHub token needs renewing"; audit entry; no retry |

## Supporting checks (Approve depends on these)

| ID | Check | Expected |
|---|---|---|
| S-1 | Step-up token reused, expired (> 5 min), for another proposal, another session or another `contentHash` | Refused; no PUT |
| S-2 | Approve request with no step-up token | Refused; the approve body never contains the password (inspect request) |
| S-3 | 5 wrong step-up passwords in one session | Session ends; 6th request is 401 |
| S-4 | Wrong passwords across login and step-up | Same shared counter; backoff grows, capped at 15 min; same generic error every time; scrypt not run while locked (timing/fake-hash spy) |
| S-5 | Cookie attributes | `__Host-npd_session`, `Secure; HttpOnly; SameSite=Strict; Path=/`, no `Domain`; new ID after login; nothing in `localStorage`/`sessionStorage` |
| S-6 | Idle 31 min; absolute 12 h + 1 min | 401 (server-side, even with a valid cookie) |
| S-7 | CSRF: `Sec-Fetch-Site: cross-site`; missing/foreign `Origin` when the header is absent; wrong or other-session `X-CSRF-Token` | 403 on step-up, approve, reject, logout, chat; login checks Fetch Metadata/Origin |
| S-8 | Logs and audit during all of the above | Contain no password, cookie, session ID, step-up token or request body |

Existing runnable coverage: `knowledge/security-expert/examples/session-cookie.test.mjs` (S-1 binding/TTL logic, S-5, S-6), `csrf.test.mjs` (S-7).

## Browser level (Playwright, mocked `/api/*`, iPhone and Pixel profiles)

| ID | Flow | Expected |
|---|---|---|
| UI-1 | Open a proposal | **Diff first**, with size and lines added/removed; diff is plain text (no HTML rendered from it); the agent's summary/rationale is labelled as the agent's description |
| UI-2 | Tap Approve | Password field appears every time; paste and password managers allowed (WCAG 3.3.8); Approve disabled while in flight |
| UI-3 | Double-tap Approve | One request sent; second tap shows "already being approved" if it gets through |
| UI-4 | Mocked 409 / stale | "This file changed" alert with Close / Ask Again |
| UI-5 | Mocked cap error in chat | "AI paused: monthly limit reached", announced politely to screen readers, no retry button |
| UI-6 | Mocked 503 kill switch | Console shows "turned off"; the rest of the app still navigable |
| UI-7 | axe scan of the Approve sheet and chat | No serious/critical violations; focus moves into the sheet and back on close |

## Manual checks before launch (need a Deploy Preview) **[U]**

1. Rate-limit rule 1 on `auth-login.mts` with three paths: does it count as one rule and share one counter? Procedure in knowledge/netlify-engineer/docs/netlify-rate-limiting.md. If not, switch to the single `/api/auth` path.
2. Real GitHub status for "new file already exists" (C4-4), against a scratch repository with a test token, never production.
3. `CONSOLE_ENABLED` change needs a redeploy (confirm), and the Blobs flag works without one.
4. Netlify rollback, then a revert commit: confirm the next deploy doesn't bring the bad change back.

## Pass / fail

The console may go live only when every unit row above has an automated test that passes, UI-1 to UI-7 pass on both device profiles, and manual checks 1-4 are recorded here with dates. Quartz (qa-engineer) signs off; Ruby (security-expert) reviews any row marked failed or skipped.

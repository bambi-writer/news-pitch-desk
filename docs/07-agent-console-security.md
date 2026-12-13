# 07 · Agent Console security

Evidence legend: **[V]** verified in docs (GitHub, Netlify, MDN), **[R]** our recommendation, **[U]** unverified. This is a threat-model-driven checklist; the build team should treat every **[R]** item as a requirement unless the owner explicitly accepts the risk.

## 1. What we're protecting

| Asset | Worst case if abused |
|---|---|
| `ANTHROPIC_API_KEY` | Unbounded spend; abuse of the key |
| `GITHUB_TOKEN` | Arbitrary code pushed → deployed to every user's phone |
| `OPENALEX_API_KEY`, `VAPID_PRIVATE_KEY`, `RESEND_API_KEY` | Budget drain; spoofed push alerts or emails sent in the app's name |
| Faculty list (names, FAU emails/phones) in Blobs | Exposure of colleagues' contact details; keep out of the repo and out of alert emails |
| Reporter notes, pitches, push subscriptions in Blobs | Privacy, relationship damage, public-records exposure |
| The deployed site itself | A malicious commit (or service worker) persists on users' devices |

The riskiest capability is **"an LLM output can become a commit that auto-deploys."** Everything below exists to make that path require a human, a narrow scope, and an audit trail.

## 2. Control summary

| # | Control | Stops |
|---|---|---|
| 1 | Password gate + signed session cookie | Public access to chat/proposals |
| 2 | Fine-grained token, **one repo, Contents: write only** | Token abuse beyond this repo |
| 3 | **Server-side path allow-list** + deny-list | Agents rewriting auth, functions, workflows |
| 4 | Human **Approve** that commits the *stored* proposal | Tampering between review and commit; prompt-injected commits |
| 5 | No secrets in the browser | Key theft via DevTools/XSS |
| 6 | Layered rate limits and spend caps | Cost and abuse |
| 7 | Audit log + kill switch | Forensics, fast shutdown |

## 3. Password gate (one login, step-up before Approve)

Netlify offers platform-level protection (basic password protection, or "team login protection" which exposes `context.user`, available for functions deployed on/after **Oct 5, 2026**) **[V]**; plan availability for each was not verified **[U]**. This app has a single owner, so platform protection of the whole site is a reasonable *extra* layer. The application-level gate below is required **[R]**.

**Owner decision (2026-12-13), security-expert conditions C1-C3, C8:** one login function, `auth-login.mts`, serves the app and the Agent Console. There is no separate console password (`CONSOLE_PASSWORD_HASH` is dropped); the secrets are `APP_PASSWORD_HASH` and `SESSION_SECRET`.

`auth-login.mts` owns three paths, all under the Free plan's rate-limit rule 1 (login, ~10/min/IP; see §7):

| Path | Does |
|---|---|
| `POST /api/auth/login {password}` | Checks the password, creates the session |
| `POST /api/auth/step-up {password, proposalId}` | Re-checks the password before one Approve; returns a step-up token |
| `POST /api/auth/logout` | Deletes the session record and clears the cookie |

1. **Password check.** Compare to `APP_PASSWORD_HASH` (scrypt, OWASP cost N=2^17, r=8, p=1, per-secret salt, stored with its parameters) with constant-time comparison. Never store or log the plaintext password.
2. **Brute-force defence (C2).** One **shared failed-attempt counter** for login *and* step-up, in Blobs (`ratelimit` store, strong reads, compare-and-swap with `onlyIfMatch`), **checked before scrypt runs**. Capped exponential backoff (e.g. 1 s doubling, **15 min maximum**). Every failure returns the same generic error. **5 failed step-ups within one session end that session.** The Netlify rate-limit rule (C1) sits in front of this; a per-IP rule alone is not a lockout.
3. **Session (C3).** On success, create a **256-bit random session ID** (CSPRNG), stored server-side in the `sessions` store (strong reads) with `createdAt`, `lastSeen`. The ID is **rotated at every login** (a pre-login ID is never reused). Cookie: **`__Host-npd_session=<id>; Secure; HttpOnly; SameSite=Strict; Path=/`** (no `Domain`). Timeouts are enforced **on the server**: **30 min idle, 12 h absolute** (owner, 2026-12-13). Logout deletes the record and clears the cookie. The kill switch (§7) ends console sessions. The session ID and any token are **never** put in `localStorage` or `sessionStorage`.
4. **Step-up before every Approve (C1).** The owner re-enters the password on the Approve screen. `POST /api/auth/step-up` (same counter and backoff as login) returns a **single-use step-up token**: ≥ 256 bits random, stored in the `sessions` store (strong reads), **bound to `{sessionId, proposalId, contentHash}`**, **TTL ≤ 5 min**. The approve function **consumes** it with `onlyIfMatch` (delete/mark used) **before** calling GitHub; a reused, expired or mismatched token fails. **The approve endpoint never receives the password.**
5. **CSRF (C8), one scheme for every state-changing request:**
   - `Sec-Fetch-Site` must be `same-origin` when present; when absent, `Origin` must equal the site origin.
   - `X-CSRF-Token` header = `HMAC-SHA256(SESSION_SECRET, sessionId)`, compared in constant time.
   - Login and step-up use the same checks. Login has no session yet, so it relies on the Fetch Metadata/Origin check alone (confirmed by security-expert 2026-12-13); step-up, logout and every other POST also need the token.
   - **Login accepts only `Sec-Fetch-Site: same-origin`.** Every other value, **including `same-site`**, `cross-site` and `none`, is rejected; the `Origin` fallback applies only when the header is absent.
   - **Where the CSRF token lives.** The browser receives it only in a **same-origin response body** (the login response, or `GET /api/auth/session` after a reload) and keeps it **in memory only**: never in a readable cookie, `localStorage` or `sessionStorage`.
   - **Logout with an expired or missing session** cannot present a valid token; it simply clears the cookie (and deletes nothing else). It is not an error for the owner.
   - **Confirmed fallback (if one Netlify rule cannot cover several paths, §7):** a single `POST /api/auth` path whose body `action` is a strict enum, `login | step-up | logout`; anything else returns **400**. The CSRF level follows the action **actually run** (login: Fetch Metadata/Origin only; step-up and logout: also the token), and login and step-up keep the **shared failed-attempt counter**.
   - `SameSite=Strict` is defence in depth only. (The earlier `X-Console: 1` header is replaced by this scheme.)
6. Cookies are scoped to one host; cross-subdomain cookies would need a custom domain, because `netlify.app` is on the Public Suffix List. **[V]**
7. **Accountability.** There is one owner and one password, so every audit entry and commit records the actor as **`owner`** (no actor label is chosen at login). If the app ever gets a second user, move to individual identity (Netlify Identity / SSO) **[R]**.

### 3a. The main app is private too
This is a single-owner tool holding reporter notes, pitch drafts and push subscriptions, so **every page and `/api/*` route requires the owner session** from the login above. Only the attribution/footer and the login page are public. Add `X-Robots-Tag: noindex` site-wide.

## 4. GitHub token

**Decided (owner, 2026-12-10): fine-grained personal access token** for `bambi-writer/news-pitch-desk` only, Contents read/write, no Workflows permission, short expiry. **Netlify Free plan:** env-var scopes aren't available, so the token is also visible to builds; builds must never print environment variables.


GitHub's *Create or update file contents* endpoint accepts fine-grained PATs that hold **Contents: write** (and additionally **Workflows: write** only if `.github/workflows` is touched). **[V]**

Create the token as **[R]**:
- Type: **fine-grained personal access token**; resource owner = the account/org that owns `bambi-writer/news-pitch-desk`
- **Repository access: "Only select repositories" → this repo only**
- Permissions: **Contents: Read and write**; Metadata: Read (implicit). **Nothing else.** Specifically **no Workflows**, Actions, Administration, Secrets.
- Expiration: shortest practical (≤ 90 days) with a calendar reminder to rotate
- Store as `GITHUB_TOKEN` (Functions scope, marked secret). Never in `netlify.toml`, never in client code, never in logs
- Owner of the token should be a **service/bot account** with write access to this repo only, not an admin's personal account (a PAT inherits its owner's access, bounded by the repo selection)
- If org policy requires approval for fine-grained PATs, plan for it **[U]**

**Decided (owner, 2026-12-10, per the assignment): Approve commits straight to `main`.** The owner's review is the Approve screen itself (full diff, path, rationale) with password re-entry (step-up, §3); the commit triggers the production deploy, and Netlify's one-click rollback is the undo. **Rollback caveat:** a Netlify rollback only republishes an older deploy; the bad commit **stays on `main`**, and the next deploy would bring it back. Always follow a rollback with a revert commit (a new proposal restoring the file, or a revert made in GitHub by the owner). Consequences: the path allow-list, content checks and re-validation at approve time are the main safety net, so they must be strict; do **not** add GitHub branch protection that blocks the token, or Approve will fail.

## 5. Path allow-list

Enforced **server-side on both proposal creation and approval**; the model's output is untrusted input. **[R]**

```
ALLOW (v1, owner decision 2026-12-13)
  docs/**/*.md                (markdown only; minus the DENY entries below)
  config/beats.json, config/outlets.json, config/calendar.json   (validate as JSON + schema before commit)
  src/content/**/*.md|.json|.txt   (copy, pitch templates, help text; text only)
  (no images or SVG in v1: public/images/** is NOT allowed)

DENY (always wins over ALLOW)
  docs/README.md              index of decisions (owner decision 2026-12-13)
  docs/05-*.md, docs/06-*.md, docs/07-*.md, docs/10-*.md, docs/expert-roster.md   decision docs (owner decision 2026-12-13)
  docs/test-plans/**          QA test plans (owner decision 2026-12-13); like the decision docs, matched case-insensitively
  .github/**                  workflows = arbitrary code with repo secrets
  netlify.toml, _headers, _redirects
  netlify/functions/**        includes auth, console, github, push, ingest code
  .claude/**                  agent prompts: letting agents edit agents = persistent prompt injection
  package.json, *lock*, scripts/**   supply-chain / build-time execution
  public/sw.js, public/manifest.webmanifest   a bad service worker persists on devices
  .env*, **/*.pem, **/*.key
```

Path hygiene: normalise before matching; reject absolute paths, `..`, backslashes, NUL, percent-encoded separators, leading `./`, and anything outside the repo; compare case-sensitively *and* case-insensitively against the deny list; **no directory creation outside allowed prefixes**; reject paths longer than 200 chars. GitHub also supports symlink entries, so never write to a path whose existing entry type isn't `file`.

Content limits: ≤ 200 KB per file, UTF-8 text only, 1 file per proposal (v1), **at most 10 approved commits per calendar month, America/New_York** (counter `approvals/<YYYY-MM>` in Blobs; limit is a constant in `netlify/functions/_lib`; only commits that go live count; owner decisions 2026-12-13; doc 06 §4). Secret scan on proposed content: reject patterns such as `sk-ant-`, `ghp_`, `github_pat_`, `-----BEGIN`, and strings that equal any env-var *value* present in the function. **[R]**

Review tiers **[R]**: *docs/content* proposals need one click and a diff; anything in a future `code` tier needs a second confirmation (type the filename) and should be disabled by default.

## 6. No secrets in the browser

- Only `fetch("/api/...")`; no vendor SDKs or keys in client bundles. CI step greps the built `dist/` for `sk-ant-`, `github_pat_`, `ghp_`, `Bearer ` and the names of every env var. **[R]**
- `Cache-Control: no-store` on all `/api/console/*` responses; no secrets or system prompts in responses; generic upstream error messages with a `requestId` (`context.requestId` **[V]**) for log lookup.
- Strict CSP (`default-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin` via Netlify headers. Render agent output as **text/Markdown with sanitisation**, never `innerHTML` of raw model output. **[R]**
- Environment variables set via UI/CLI, scope = Functions, marked secret. `netlify.toml` values would be committed to the repo and override UI values. **[V]**

## 7. Rate limits and cost controls

Layered **[R]** (Netlify facts **[V]**):

| Layer | Setting |
|---|---|
| Netlify code rules (Free plan: **2 rules/project**; Pro/Enterprise 5) | **Rule 1:** `auth-login.mts` (login, step-up, logout), ~10/min/IP. **Rule 2:** `console-chat.mts`, ~20/min/IP. Via `config.rateLimit` (`aggregateBy: ["ip","domain"]`). Counting is asynchronous: **up to ~10 s of overshoot**. Whether one rule on a function with several `path` entries counts once and covers every path is **[U]** (knowledge/netlify-engineer/docs/netlify-rate-limiting.md); fallback (confirmed by security-expert 2026-12-13, §3 item 5) is a single `/api/auth` path with a strict `action` enum in the body |
| No third Netlify rule for approve (C7) | Approve is protected by: the step-up token (rate-limited by rule 1), session + CSRF, **one approve in flight** (status lock, doc 06 §4), and the **10 approved commits/month** counter in Blobs (ET calendar month; each production deploy costs 15 of the Free plan's 300 monthly credits) (CAS-reserved at the lock; **only changes that go live count**: the slot is released by CAS when the attempt is refused, stale (409/422) or reconcile finds it not committed, and a full cap sends the proposal back to `pending` with "Monthly limit reached… The limit resets on the 1st"; owner 2026-12-13, doc 06 §4). Reject, pitch-draft and experts-import get the same in-app limits (session + CSRF, one in flight; pitch-draft also has its daily cap, default 10/day, see next row) |
| App-level shared daily AI budget (owner 2026-12-13, doc 10 §4) | One **shared daily budget of about $0.35 of Claude usage per Eastern-time day**, shared across all sessions (not per login), plus a **pitch-draft cap** (default **10/day [R]**). Counters in Blobs keyed by ET date (CAS with `onlyIfMatch`, strong reads); best effort, since Blobs isn't transactional. The limits are **constants in `netlify/functions/_lib`**, never in `config/*.json` (agents can propose config edits). The $10/month Anthropic spend cap stays the backstop |
| Per-request caps | `max_tokens`, max history, max proposal size, max 1 in-flight chat per session |
| Vendor-side | Anthropic monthly spend cap **$10** (owner, 2026-12-13), set in Claude Console → Spending → Spend limits **[V]** (steps: how-to-set-anthropic-spend-cap.md). At the cap the API returns **HTTP 400 `invalid_request_error`, "You have reached your specified API usage limits"** (not 429, no `retry-after`) **[V]**: never retry it; show **"AI paused: monthly limit reached"**; GitHub's own API limits; GDELT's ~1 request/5 s (doc 02); Resend free plan 100 emails/day (doc 01); FRED API key limits **[U]**; optional OpenAlex $1/day (doc 03) |
| Kill switch (C10) | `CONSOLE_ENABLED=false` disables **console chat, step-up for approve, approve and reject** (503), and ends console access in every open session. It does **not** disable app login or the rest of the app. Env changes need a new deploy to take effect **[U]**, so also keep an **instant switch**: a `console-enabled` flag in Blobs (strong read) checked by the same endpoints. **Fastest full stop:** revoke the GitHub token in GitHub settings; Approve then fails safely |

## 8. Prompt-injection and "confused deputy" risks **[R]**

- Anything an agent reads can contain instructions (news headlines, article pages fetched for bylines, pasted emails). The **approval gate is the real control**; don't rely on prompt wording.
- Show the **entire diff**, not the model's summary, and reject proposals whose summary doesn't match the diff size/scope.
- Commit **exactly the stored, hashed content** with `sha` = the stored **`proposal.baseSha`** (never a freshly read SHA), so GitHub refuses with `409` if the file changed since the proposal (C4, doc 06 §4).
- In the Approve UI, show the **diff first**, with size and line counts; label the agent's summary and rationale as **the agent's own claims** (unverified), not as facts.
- **News content is attacker-controllable**: anyone can publish an article that GDELT ingests. Never give agents that read news/article text the `propose_change` tool in the same context; label fetched text as untrusted (separation of duties).
- The scoring prompt treats headlines as data; validate its JSON output strictly and ignore any extra fields.
- Agents never receive secrets or env; function code never interpolates them into prompts.

## 9. Logging and audit (C11)

Append-only `audit` entries. The actor is always **`owner`** (single user; no actor label). Log the outcome of every **login, step-up and approve** (and reject), with: timestamp, actor `owner`, IP hash, agent, proposal id, path, content hash, commit SHA, outcome. **Never log** the password, the cookie, session or step-up tokens, or request bodies. Redact PII.

Commit message format: `agent(<name>): <summary>\n\nProposal: <id>\nApproved-by: owner`. The `Proposal: <id>` trailer is also how the reconcile step finds a commit after a crash (doc 06 §4).

**Trailer forgery (security review item 2, 2026-12-13).** The summary is model output, so it is untrusted:
- `<summary>`: CR, LF and other control characters (C0, DEL, C1, U+2028/2029) are replaced with spaces, whitespace is collapsed, and the result is capped at ~72 characters. The model cannot add lines to the message.
- `<name>`: taken from the **server-side roster** (the build-time agent index), never from model output. An unknown name refuses the commit.
- Reconcile accepts a commit only if **the final paragraph of its message is exactly** `Proposal: <id>` / `Approved-by: owner` **and** the file's blob SHA at that commit equals the **git blob SHA of the stored content**. A trailer alone is never proof. Reconcile only runs on proposals `committing` for more than 90 s.

## 10. Residual risks to accept explicitly

One password with no second factor (single owner; step-up re-entry before every Approve); Blobs non-transactional counters (CAS narrows but does not remove races); Netlify rollback leaves the bad commit on `main` until reverted; an approved-but-malicious docs change can still mislead staff; PAT compromise bounded to this one repo's contents; a Netlify account takeover bypasses everything (enable MFA on Netlify and GitHub).

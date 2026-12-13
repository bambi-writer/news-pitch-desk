# 07 · Agent Console security

Evidence legend: **[V]** verified in docs (GitHub, Netlify, MDN, Supabase), **[R]** our recommendation, **[U]** unverified. This is a threat-model-driven checklist; the build team should treat every **[R]** item as a requirement unless the owner explicitly accepts the risk.

## 1. What we're protecting

| Asset | Worst case if abused |
|---|---|
| `ANTHROPIC_API_KEY` | Unbounded spend; abuse of the key |
| `GITHUB_TOKEN` | Arbitrary code pushed → deployed to every user's phone |
| `OPENALEX_API_KEY`, `VAPID_PRIVATE_KEY`, `RESEND_API_KEY` | Budget drain; spoofed push alerts or emails sent in the app's name |
| Faculty list (names, FAU emails/phones) in Blobs | Exposure of colleagues' contact details; keep out of the repo and out of alert emails |
| Reporter notes, pitches, push subscriptions in Blobs | Privacy, relationship damage, public-records exposure |
| The deployed site itself | A malicious commit (or service worker) persists on users' devices |
| Supabase accounts and `profiles.role` | A `user` promoted to `super_admin` gets every key-backed action; account emails and names are personal data |
| Supabase access/refresh tokens in the browser | Session theft: read access to all data until the session ends (Approve still needs a fresh TOTP) |

The riskiest capability is **"an LLM output can become a commit that auto-deploys."** Everything below exists to make that path require a human, a narrow scope, and an audit trail.

## 2. Control summary

| # | Control | Stops |
|---|---|---|
| 1 | Supabase sign-in + **`super_admin` role checked in every Function** (Bearer token verified, role read under RLS) + two-step login and fresh step-up for the admin | Public and signed-up-but-unapproved access to data, chat and proposals |
| 2 | Fine-grained token, **one repo, Contents: write only** | Token abuse beyond this repo |
| 3 | **Server-side path allow-list** + deny-list | Agents rewriting auth, functions, workflows |
| 4 | Human **Approve** that commits the *stored* proposal | Tampering between review and commit; prompt-injected commits |
| 5 | No secrets in the browser | Key theft via DevTools/XSS |
| 6 | Layered rate limits and spend caps | Cost and abuse |
| 7 | Audit log + kill switch | Forensics, fast shutdown |

## 3. Sign-in, roles and step-up before Approve (Supabase Auth)

**Owner request (2026-12-13), replaces the one-password gate:** sign-in moves to **Supabase Auth** (email + password with sign-up, log-in, log-out and forgot-password, plus **Continue with Google**). `auth-login.mts`, `APP_PASSWORD_HASH` and the HMAC CSRF token are dropped. Design, schema and RLS are in **doc 11** (`docs/11-supabase-auth.md`); this section is the security contract the Functions must meet. Facts marked **[V]** were checked on supabase.com on 2026-12-13 (JWT fields, sessions, MFA pages).

Netlify platform protection (basic password, team login) stays an optional *extra* layer **[U plan availability]**; it is not the gate.

### 3.1 Sign-in happens at Supabase, never in our Functions

- The browser uses **supabase-js with the PKCE flow**. OAuth and email links return to `https://<site>/auth/callback`; the Supabase redirect allow-list holds that exact URL plus `http://localhost:8888/auth/callback`, **no wildcards** (Deploy Previews are off). The Google Cloud OAuth client's redirect URI is `https://<ref>.supabase.co/auth/v1/callback`.
- Supabase stores passwords, rate-limits sign-in attempts and sends confirm/reset emails **[U: exact limits; optional CAPTCHA]**. Our Functions **never receive a password or a TOTP code**, so the old scrypt check and shared failed-attempt counter are gone.
- **Registration is open, but a new account sees nothing.** Every new account gets `profiles.role = 'user'` (database default, set by a `security definer` trigger); a `user` sees only the "no access yet" screen (§3a).
- **The owner becomes `super_admin` once, by SQL in the Supabase dashboard.** Never through the app, an API call or an agent proposal (`supabase/**` is on the deny list, §5). `role` is `check (role in ('user','super_admin'))`; RLS lets each person read only their own row (`(select auth.uid()) = id`); there are no INSERT/DELETE policies and no UPDATE of `role` for `anon`/`authenticated`; roles are never read from `user_metadata` (doc 11).

### 3.2 Every request: `netlify/functions/_lib/supabase-auth`

One shared helper runs on **every** `/api/*` request except the public health/footer routes, and **fails closed** on any error:

| Step | Check | Fails with |
|---|---|---|
| 1. Token | `Authorization: Bearer <access token>` only. Never a cookie, query string or body field; never logged | 401 |
| 2. Verify locally | Signature via the project's JWKS (`<SUPABASE_URL>/auth/v1/.well-known/jwks.json`, cached) or supabase-js `getClaims()`; **allow-listed algorithms only: ES256 (recommended) or RS256; HS256 is rejected**, so the owner migrates the project to asymmetric signing keys and revokes the legacy secret; `iss === <SUPABASE_URL>/auth/v1`, `aud === "authenticated"`, `exp` in the future (≤ 60 s skew), `sub` a UUID, `session_id` present **[V claim names]**. A JWKS fetch failure refuses the request | 401 |
| 3. Role | `GET <SUPABASE_URL>/rest/v1/profiles?select=role&id=eq.<sub>` with `apikey: SUPABASE_PUBLISHABLE_KEY` and the **user's own** Bearer token, so RLS applies. Exactly one row with `role = 'super_admin'` for **every data endpoint** (stories, faculty, reporters, pitches, digests, jobs) **and every console endpoint**. Read on every request, not cached, so a demotion takes effect at once. Never from the JWT's `user_metadata` | 403 "no access yet" |
| 4. Revocation | **Chat, step-up, approve and reject** also call `getUser()` (`GET /auth/v1/user`), which fails once the session is signed out or revoked. Other endpoints accept a signed-out token until it expires (access-token lifetime, see §10) | 401 |
| 5. Two-step login | Option A (preferred): a `super_admin` token must have `aal === "aal2"` **[V claim]**; an `aal1` admin is sent to finish two-step login | 403 "finish two-step login" |
| 6. Timeouts | **30 min idle / 12 h absolute, enforced here** because Supabase's time-box and inactivity timeout are **Pro-plan only [V]**. Blobs `sessions/<session_id>` `{sub, firstSeen, lastSeen, ended}` (strong read). Idle: `now − lastSeen > 30 min` → mark `ended`. Absolute: the earlier of the **oldest** primary sign-in `amr` timestamp (`password`, `oauth`) and `firstSeen`, plus 12 h; no sign-in entry → refuse → `ended` (whether the `amr` timestamp survives refreshes is **[U]**, hence the `firstSeen` backstop). An `ended` session id is never revived: the person signs in again, which creates a new `session_id`. `lastSeen` writes are throttled to about one a minute **[R]** | 401 "sign in again" |
| 7. Sign out everyone | A Blobs `auth/not-before` timestamp: any session whose `firstSeen` is earlier is refused. Setting it signs everyone out of our Functions at once, without the Supabase secret key (finding H2) **[R]** | 401 |

The helper returns `{userId: sub, role, sessionId, aal}`; nothing else from the token is trusted. Supabase access tokens usually last 5 min to 1 h (default 1 h) **[V]**; we recommend about 10-15 min **[R; U: minimum the dashboard allows]**.

### 3.3 CSRF: Fetch Metadata + Origin only

The access token travels in the `Authorization` header, which browsers never attach on their own, so a hostile site cannot ride on a signed-in tab; the HMAC `X-CSRF-Token` is dropped. Kept as defence in depth on **every state-changing request** (including step-up):
- `Sec-Fetch-Site` must be exactly `same-origin` when present (`same-site`, `cross-site` and `none` are rejected).
- When the header is absent, `Origin` must equal the **fixed production origin** (a constant; `http://localhost:8888` only in local dev builds), never the `Host` header (finding M4).
- `/api/*` sends **no CORS headers** and answers no cross-origin preflight, so other sites can neither send the `Authorization` header nor read responses.

### 3.4 Step-up before every Approve (`auth-stepup.mts`)

`POST /api/auth/step-up {proposalId}` is the only path in `auth-stepup.mts`; it carries Netlify rate-limit **rule 1** (~10/min/IP, §7). It mints a step-up token only when **all** of these hold:
1. Fetch Metadata/Origin (§3.3); kill switch off (§7).
2. §3.2 steps 1-7 pass, **including `getUser()`**, and the role is `super_admin`.
3. **Fresh authentication**, read from the verified token's `amr` array (`[{method, timestamp}]` **[V]**):
   - **Option A (preferred): TOTP two-step login is required for the `super_admin`.** The Approve screen asks for a fresh code; the browser calls `mfa.challenge` + `mfa.verify`, and Supabase issues a new token. Step-up requires `aal === "aal2"` and an `amr` entry with `method === "totp"` and `timestamp` ≤ 5 min old. That a re-verify on an `aal2` session refreshes the `totp` timestamp is **[U]**: test it before build.
   - **Option B (fallback if the owner declines two-step login):** an `amr` entry with `method` `password` or `oauth` and `timestamp` ≤ 5 min old, meaning the owner signs in again just before Approve.
   - **Not** `reauthenticate()`: its nonce is only usable by `updateUser`, so it cannot prove anything to our Functions **[U]**.
4. The **stored** proposal (strong read) is `pending` and < 24 h old; the `contentHash` bound into the token comes from it, never from the client.

The token is **≥ 256 bits random, single-use, TTL ≤ 5 min**, stored in the `sessions` store under its SHA-256 (strong reads), **bound to `{userId, session_id, proposalId, contentHash}`**. Approve **consumes** it with `onlyIfMatch` **before** calling GitHub; a reused, expired or mismatched token fails. **5 refused step-ups in one session end that session** (`ended` in Blobs). The approve body stays `{proposalId, contentHash, stepUpToken}` (doc 06 §4).

### 3.5 Where the browser keeps the session (open for security review)

supabase-js keeps the session (access **and refresh** token) in `localStorage` by default (key `supabase.auth.token`; knowledge/supabase-auth-engineer/docs/supabase-js-auth-methods.md, from the auth-js source). That conflicts with the old rule that no session secret lives in `localStorage` (condition C3): any script that runs in our origin (XSS, a compromised dependency) could read the refresh token and keep the session alive elsewhere. **Ruby to decide:**

| Option | For | Against |
|---|---|---|
| **A. `localStorage` + strict CSP** (`script-src 'self'`, no inline or third-party script, `connect-src 'self' https://<ref>.supabase.co`) | Works with PKCE redirects and page reloads; standard | A single XSS still steals the refresh token; relies on CSP and dependency hygiene |
| **B. Memory-only custom storage** | Nothing persists on the device | The owner signs in again on every reload and app restart; the PKCE code verifier must survive the OAuth redirect, so it would need `sessionStorage` or similar **[U]** |

Whichever is chosen, idle/absolute timeouts (§3.2), `getUser()` on sensitive endpoints, fresh TOTP at step-up and refresh-token reuse detection **[V]** limit what a stolen token can do: it can read data, but it **cannot approve** without the authenticator app.

### 3.6 Sign out

The browser calls `supabase.auth.signOut()` (default scope is `global`, every device; a "this device only" button would use `local`; choice for Diamond and Ruby) and forgets the token. Supabase cannot revoke an access token before it expires. Chat, step-up, approve and reject see the sign-out at once through `getUser()`; other endpoints accept the old access token until it expires. No cookies are set, so there is nothing to clear on the server.

### 3.7 Accountability

Every person has their own Supabase account, so the audit actor is **`{userId: <Supabase user UUID>, role}`**, never an email (§9). Only a `super_admin` can approve; commit trailers stay `Approved-by: owner`.

### 3.8 What no endpoint or agent may do

No Function holds or uses the **Supabase secret (service-role) key**; Functions act only as the signed-in person, under RLS. No endpoint changes `profiles.role`. No agent tool reads `profiles` or `auth.*`.

### 3a. The main app is private too
This tool holds faculty contacts, reporter notes, pitch drafts and push subscriptions, so **every data and console `/api/*` route requires `super_admin`** (§3.2). Public: the static app shell, the sign-in, sign-up, forgot-password and `/auth/callback` pages, and the attribution/footer. A signed-in **`user` sees only the "no access yet" screen** (copy in `docs/auth-screens.md`): the Functions return **403 with no data**, so hiding pages in the UI is never the control. Faculty, reporter and pitch data stay in Netlify Blobs; Supabase holds only accounts and `profiles`. Add `X-Robots-Tag: noindex` site-wide.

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

**Decided (owner, 2026-12-10, per the assignment): Approve commits straight to `main`.** The owner's review is the Approve screen itself (full diff, path, rationale) with a fresh step-up (TOTP code, §3.4); the commit triggers the production deploy, and Netlify's one-click rollback is the undo. **Rollback caveat:** a Netlify rollback only republishes an older deploy; the bad commit **stays on `main`**, and the next deploy would bring it back. Always follow a rollback with a revert commit (a new proposal restoring the file, or a revert made in GitHub by the owner). Consequences: the path allow-list, content checks and re-validation at approve time are the main safety net, so they must be strict; do **not** add GitHub branch protection that blocks the token, or Approve will fail.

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
  docs/05-*.md, docs/06-*.md, docs/07-*.md, docs/10-*.md, docs/11-*.md, docs/expert-roster.md   decision docs (owner decision 2026-12-13; docs/11 added with Supabase Auth)
  docs/test-plans/**          QA test plans (owner decision 2026-12-13); like the decision docs, matched case-insensitively
  .github/**                  workflows = arbitrary code with repo secrets
  netlify.toml, _headers, _redirects
  netlify/functions/**        includes auth, console, github, push, ingest code
  .claude/**                  agent prompts: letting agents edit agents = persistent prompt injection
  supabase/**                 migrations: schema, RLS policies and the role column (owner request 2026-12-13)
  package.json, *lock*, scripts/**   supply-chain / build-time execution
  public/sw.js, public/manifest.webmanifest   a bad service worker persists on devices
  .env*, **/*.pem, **/*.key
```

Path hygiene: normalise before matching; reject absolute paths, `..`, backslashes, NUL, percent-encoded separators, leading `./`, and anything outside the repo; compare case-sensitively *and* case-insensitively against the deny list; **no directory creation outside allowed prefixes**; reject paths longer than 200 chars. GitHub also supports symlink entries, so never write to a path whose existing entry type isn't `file`.

Content limits: ≤ 200 KB per file, UTF-8 text only, 1 file per proposal (v1), **at most 10 approved commits per calendar month, America/New_York** (counter `approvals/<YYYY-MM>` in Blobs; limit is a constant in `netlify/functions/_lib`; only commits that go live count; owner decisions 2026-12-13; doc 06 §4). Secret scan on proposed content: reject patterns such as `sk-ant-`, `ghp_`, `github_pat_`, `-----BEGIN`, and strings that equal any env-var *value* present in the function. **[R]**

Review tiers **[R]**: *docs/content* proposals need one click and a diff; anything in a future `code` tier needs a second confirmation (type the filename) and should be disabled by default.

## 6. No secrets in the browser

- Only `fetch("/api/...")`, plus supabase-js talking to `https://<ref>.supabase.co` for sign-in; no other vendor SDKs or keys in client bundles. `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are **not secret** and are shipped to the browser as build constants; the Supabase **secret key is never set** anywhere. CI step greps the built `dist/` for `sk-ant-`, `github_pat_`, `ghp_`, `Bearer ` and the names of every env var. **[R]**
- `Cache-Control: no-store` on all `/api/console/*` responses; no secrets or system prompts in responses; generic upstream error messages with a `requestId` (`context.requestId` **[V]**) for log lookup.
- Strict CSP (`default-src 'self'; script-src 'self'; connect-src 'self' https://<ref>.supabase.co; frame-ancestors 'none'`; Google sign-in is a top-level redirect, so it needs no CSP entry **[R]**), `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin` via Netlify headers. Render agent output as **text/Markdown with sanitisation**, never `innerHTML` of raw model output. **[R]**
- Environment variables set via UI/CLI, scope = Functions, marked secret. `netlify.toml` values would be committed to the repo and override UI values. **[V]**

## 7. Rate limits and cost controls

Layered **[R]** (Netlify facts **[V]**):

| Layer | Setting |
|---|---|
| Netlify code rules (Free plan: **2 rules/project**; Pro/Enterprise 5) | **Rule 1:** `auth-stepup.mts` (`POST /api/auth/step-up`, its only path), ~10/min/IP. **Rule 2:** `console-chat.mts`, ~20/min/IP. Via `config.rateLimit` (`aggregateBy: ["ip","domain"]`). Counting is asynchronous: **up to ~10 s of overshoot**. Sign-in, sign-up and password reset are rate-limited by **Supabase** (built-in limits, optional CAPTCHA **[U]**), not by a Netlify rule |
| No third Netlify rule for approve (C7) | Approve is protected by: the step-up token (fresh TOTP, rate-limited by rule 1), Bearer token + `getUser()` + `super_admin` + Fetch Metadata/Origin, **one approve in flight** (status lock, doc 06 §4), and the **10 approved commits/month** counter in Blobs (ET calendar month; each production deploy costs 15 of the Free plan's 300 monthly credits) (CAS-reserved at the lock; **only changes that go live count**: the slot is released by CAS when the attempt is refused, stale (409/422) or reconcile finds it not committed, and a full cap sends the proposal back to `pending` with "Monthly limit reached… The limit resets on the 1st"; owner 2026-12-13, doc 06 §4). Reject, pitch-draft and experts-import get the same in-app limits (`super_admin` + Fetch Metadata/Origin, one in flight; pitch-draft also has its daily cap, default 10/day, see next row) |
| App-level shared daily AI budget (owner 2026-12-13, doc 10 §4) | One **shared daily budget of about $0.35 of Claude usage per Eastern-time day**, shared across all sessions (not per login), plus a **pitch-draft cap** (default **10/day [R]**). Counters in Blobs keyed by ET date (CAS with `onlyIfMatch`, strong reads); best effort, since Blobs isn't transactional. The limits are **constants in `netlify/functions/_lib`**, never in `config/*.json` (agents can propose config edits). The $10/month Anthropic spend cap stays the backstop |
| Per-request caps | `max_tokens`, max history, max proposal size, max 1 in-flight chat per session (`session_id`) |
| Vendor-side | Anthropic monthly spend cap **$10** (owner, 2026-12-13), set in Claude Console → Spending → Spend limits **[V]** (steps: how-to-set-anthropic-spend-cap.md). At the cap the API returns **HTTP 400 `invalid_request_error`, "You have reached your specified API usage limits"** (not 429, no `retry-after`) **[V]**: never retry it; show **"AI paused: monthly limit reached"**; GitHub's own API limits; GDELT's ~1 request/5 s (doc 02); Resend free plan 100 emails/day (doc 01); FRED API key limits **[U]**; optional OpenAlex $1/day (doc 03) |
| Kill switch (C10) | `CONSOLE_ENABLED=false` disables **console chat, step-up for approve, approve and reject** (503), for every session. It does **not** disable sign-in or the rest of the app. Turning it back on needs a fresh step-up (finding L2). Env changes need a new deploy to take effect **[U]**, so also keep an **instant switch**: a `console-enabled` flag in Blobs (strong read) checked by the same endpoints. **Fastest full stop:** revoke the GitHub token in GitHub settings; Approve then fails safely |

## 8. Prompt-injection and "confused deputy" risks **[R]**

- Anything an agent reads can contain instructions (news headlines, article pages fetched for bylines, pasted emails). The **approval gate is the real control**; don't rely on prompt wording.
- Show the **entire diff**, not the model's summary, and reject proposals whose summary doesn't match the diff size/scope.
- Commit **exactly the stored, hashed content** with `sha` = the stored **`proposal.baseSha`** (never a freshly read SHA), so GitHub refuses with `409` if the file changed since the proposal (C4, doc 06 §4).
- In the Approve UI, show the **diff first**, with size and line counts; label the agent's summary and rationale as **the agent's own claims** (unverified), not as facts.
- **News content is attacker-controllable**: anyone can publish an article that GDELT ingests. Never give agents that read news/article text the `propose_change` tool in the same context; label fetched text as untrusted (separation of duties).
- The scoring prompt treats headlines as data; validate its JSON output strictly and ignore any extra fields.
- Agents never receive secrets or env; function code never interpolates them into prompts.

## 9. Logging and audit (C11)

Append-only `audit` entries. The actor is **`{userId: <Supabase user UUID>, role}`** from the verified token and the `profiles` read (never an email, never a name). Log the outcome of every **step-up, approve and reject**, every **403 on a console endpoint** (a `user` probing the console) and every **session ended** by the idle/absolute/not-before checks, with: timestamp, actor, `session_id`, IP hash (`HMAC(SESSION_SECRET, "ip:"+ip)`), agent, proposal id, path, content hash, commit SHA, outcome. Sign-ins themselves are logged by Supabase (Auth logs **[U retention on Free]**). **Never log** access or refresh tokens, `Authorization` headers, step-up tokens, TOTP codes, emails or request bodies. Redact PII.

Commit message format: `agent(<name>): <summary>\n\nProposal: <id>\nApproved-by: owner` (unchanged: the trailer says `owner`, not a UUID, so no account id enters the commit history; the audit entry links the commit to the UUID). The `Proposal: <id>` trailer is also how the reconcile step finds a commit after a crash (doc 06 §4).

**Trailer forgery (security review item 2, 2026-12-13).** The summary is model output, so it is untrusted:
- `<summary>`: CR, LF and other control characters (C0, DEL, C1, U+2028/2029) are replaced with spaces, whitespace is collapsed, and the result is capped at ~72 characters. The model cannot add lines to the message.
- `<name>`: taken from the **server-side roster** (the build-time agent index), never from model output. An unknown name refuses the commit.
- Reconcile accepts a commit only if **the final paragraph of its message is exactly** `Proposal: <id>` / `Approved-by: owner` **and** the file's blob SHA at that commit equals the **git blob SHA of the stored content**. A trailer alone is never proof. Reconcile only runs on proposals `committing` for more than 90 s.

## 10. Residual risks to accept explicitly

- **Supabase account takeover** of the `super_admin` (stolen password or session): read access to all data; Approve still needs the authenticator app (option A). Under option B a stolen password alone is enough to approve. Turn on MFA for the Supabase **dashboard** account too: whoever controls the dashboard can promote any account by SQL.
- **Google account takeover** of the owner's Google login: same as above for "Continue with Google". Keep two-step verification on that Google account.
- **Sign-out lag:** endpoints without `getUser()` accept a signed-out access token until it expires (~10-15 min recommended, default 1 h). `auth/not-before` (§3.2) closes this for our Functions.
- **Token in `localStorage`** (if §3.5 option A is chosen): one XSS or bad dependency can steal the refresh token. CSP, timeouts and the TOTP step-up limit the damage, not the theft.
- **Supabase Free project pausing** after about 7 days without activity **[U]**: sign-in and every role check fail (closed) until the owner restores the project in the dashboard; scheduled digests, which do not need a sign-in, keep sending.
- **Open sign-up:** strangers can create accounts. They see nothing, but their email addresses become personal data we hold in Supabase, and they can trigger Supabase account emails (very low built-in hourly limit **[U]**).
- Unchanged: Blobs non-transactional counters (CAS narrows but does not remove races); Netlify rollback leaves the bad commit on `main` until reverted; an approved-but-malicious docs change can still mislead staff; PAT compromise bounded to this one repo's contents; a Netlify, GitHub or Supabase account takeover bypasses everything (enable MFA on all three).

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

## 3. Password gate

Netlify offers platform-level protection (basic password protection, or "team login protection" which exposes `context.user`, available for functions deployed on/after **Oct 5, 2026**) **[V]**; plan availability for each was not verified **[U]**. This app has a single owner, so platform protection of the whole site is a reasonable *extra* layer. Still implement an **application-level gate for `/console` and `/api/console/*`** **[R]**:

1. `POST /api/console/login {password}`.
2. Compare to `CONSOLE_PASSWORD_HASH` (scrypt or argon2id hash, per-secret salt) with constant-time comparison. Never store or log the plaintext password.
3. On success set a session cookie via `context.cookies.set`: **`HttpOnly; Secure; SameSite=Strict; Path=/api/console` (or `/`); Max-Age ≤ 8 h**, value = `base64url(payload).HMAC-SHA256(SESSION_SECRET)` with `{sid, iat, exp}`; store `sid` in `sessions` (strong consistency) so logout and the kill switch can revoke.
4. **Brute-force defense:** per-IP and global failed-login counters in Blobs (compare-and-swap with `onlyIfMatch`), exponential lockout, plus the Netlify code-based rate limit on the login function (e.g. 10/min/IP). Return the same error for every failure.
5. **CSRF** (cookie auth): `SameSite=Strict` **and** require a custom header (`X-Console: 1`) **and** verify `Origin`/`Host` on every state-changing request. MDN warns that push/subscription-style endpoints in particular need CSRF protection. **[V]**
6. Cookies are scoped to one host; cross-subdomain cookies would need a custom domain, because `netlify.app` is on the Public Suffix List. **[V]**
7. **Limitation to document:** one shared password gives no per-person accountability. Record an `actor` label chosen at login (not trusted for security) and plan an upgrade to individual identity (Netlify Identity / SSO) **[R]**.

### 3a. The main app is private too
This is a single-owner tool holding reporter notes, pitch drafts and push subscriptions, so **every page and `/api/*` route requires the owner session** (same scheme, `APP_PASSWORD_HASH`). The Agent Console can share that login or use a second password; recommend the same login plus a re-entry of the password before **Approve** **[R]**. Only the attribution/footer and a login page are public. Add `X-Robots-Tag: noindex` site-wide.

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

**Decided (owner, 2026-12-10, per the assignment): Approve commits straight to `main`.** The owner's review is the Approve screen itself (full diff, path, rationale) with password re-entry; the commit triggers the production deploy, and Netlify's one-click rollback is the undo. Consequences: the path allow-list, content checks and re-validation at approve time are the main safety net, so they must be strict; do **not** add GitHub branch protection that blocks the token, or Approve will fail.

## 5. Path allow-list

Enforced **server-side on both proposal creation and approval**; the model's output is untrusted input. **[R]**

```
ALLOW (examples; owner to finalise)
  docs/**                     (markdown only)
  config/beats.json, config/outlets.json, config/calendar.json   (validate as JSON + schema before commit)
  src/content/**              (copy, pitch templates, help text)
  public/images/**            (no SVG with scripts; or disallow svg)

DENY (always wins over ALLOW)
  .github/**                  workflows = arbitrary code with repo secrets
  netlify.toml, _headers, _redirects
  netlify/functions/**        includes auth, console, github, push, ingest code
  .claude/**                  agent prompts: letting agents edit agents = persistent prompt injection
  package.json, *lock*, scripts/**   supply-chain / build-time execution
  public/sw.js, public/manifest.webmanifest   a bad service worker persists on devices
  .env*, **/*.pem, **/*.key
```

Path hygiene: normalise before matching; reject absolute paths, `..`, backslashes, NUL, percent-encoded separators, leading `./`, and anything outside the repo; compare case-sensitively *and* case-insensitively against the deny list; **no directory creation outside allowed prefixes**; reject paths longer than 200 chars. GitHub also supports symlink entries, so never write to a path whose existing entry type isn't `file`.

Content limits: ≤ 200 KB per file, UTF-8 text only, 1 file per proposal (v1). Secret scan on proposed content: reject patterns such as `sk-ant-`, `ghp_`, `github_pat_`, `-----BEGIN`, and strings that equal any env-var *value* present in the function. **[R]**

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
| Netlify code rule on each console function | e.g. login 10/min/IP; chat 20/min/IP via `config.rateLimit` (`aggregateBy: ["ip","domain"]`). Counting is asynchronous: **up to ~10 s of overshoot**. Plan limits: **2 rules/project (Free/Personal), 5 (Pro/Enterprise)**; spend them on login and chat first (then approve, pitch-draft, experts-import on Pro) |
| App-level per-session budget | N messages/hour and a **daily input+output token budget** stored in Blobs (CAS with `onlyIfMatch`, strong reads). Best effort, since Blobs isn't transactional |
| Per-request caps | `max_tokens`, max history, max proposal size, max 1 in-flight chat per session |
| Vendor-side | Spend limit on the Anthropic workspace **[U]** (verify exact setting); GitHub's own API limits; GDELT's ~1 request/5 s (doc 02); Resend free plan 100 emails/day (doc 01); FRED API key limits **[U]**; optional OpenAlex $1/day (doc 03) |
| Kill switch | `CONSOLE_ENABLED=false` → all console endpoints return 503; redeploy-free via UI env change (new deploy needed for env changes to take effect; verify) **[U]** |

## 8. Prompt-injection and "confused deputy" risks **[R]**

- Anything an agent reads can contain instructions (news headlines, article pages fetched for bylines, pasted emails). The **approval gate is the real control**; don't rely on prompt wording.
- Show the **entire diff**, not the model's summary, and reject proposals whose summary doesn't match the diff size/scope.
- Commit **exactly the stored, hashed content**; refuse if the file's current SHA changed since the proposal.
- **News content is attacker-controllable**: anyone can publish an article that GDELT ingests. Never give agents that read news/article text the `propose_change` tool in the same context; label fetched text as untrusted (separation of duties).
- The scoring prompt treats headlines as data; validate its JSON output strictly and ignore any extra fields.
- Agents never receive secrets or env; function code never interpolates them into prompts.

## 9. Logging and audit

Append-only `audit` entries (actor label, IP hash, agent, proposal id, path, content hash, commit SHA, outcome). Commit message format: `agent(<name>): <summary>\n\nProposal: <id>\nApproved-by: <actor>`. Redact PII and never log request bodies of login/chat.

## 10. Residual risks to accept explicitly

Shared password; Blobs non-transactional counters; an approved-but-malicious docs change can still mislead staff; PAT compromise bounded to this one repo's contents; a Netlify account takeover bypasses everything (enable MFA on Netlify and GitHub).

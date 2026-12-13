---
name: web-app-security
description: "Security model: owner login, sessions, CSRF, CSP, secrets, path allow-list, rate limits, prompt injection, audit. Use for any auth, console, commit, key or data-handling change."
user-invocable: false
---

# Web app security

- **One owner login** (`auth-login.mts`: `/api/auth/login`, `/api/auth/step-up`, `/api/auth/logout`; Netlify rate-limit rule 1) gates every page and `/api/*`: scrypt check against `APP_PASSWORD_HASH`, after a shared failed-attempt counter in Blobs (capped backoff, generic errors). Session = 256-bit random ID in the `sessions` store, rotated at login, cookie `__Host-npd_session; Secure; HttpOnly; SameSite=Strict; Path=/`, **30 min idle / 12 h absolute** server-side, never in localStorage.
- **Step-up before every Approve:** password re-entry returns a single-use token (≥256 bits, ≤5 min) bound to `{sessionId, proposalId, contentHash}`; approve consumes it with `onlyIfMatch` and never sees the password. 5 failed step-ups end the session.
- **CSRF (one scheme):** `Sec-Fetch-Site: same-origin` (or `Origin` match when absent) **plus** `X-CSRF-Token = HMAC(SESSION_SECRET, sessionId)` compared in constant time, on every state-changing request including step-up and logout (login: Fetch Metadata/Origin only). SameSite=Strict is defence in depth.
- **No secrets in the browser or repo.** Fine-grained GitHub token limited to this one repo, Contents write only.
- **Path allow-list** for proposals (doc 07 §5), enforced at proposal *and* approval: allow `docs/**/*.md`, `config/beats.json`, `config/outlets.json`, `config/calendar.json` (JSON + schema validated), `src/content/**` as `.md`/`.json`/`.txt` only (**no images or SVG in v1**); **deny wins**: `docs/README.md` and decision docs 05, 06, 07, 10, `expert-roster.md`, `.github/**`, `netlify.toml`, `_headers`, `_redirects`, `netlify/functions/**`, `.claude/**`, `package.json`, lockfiles, `scripts/**`, `public/sw.js`, the manifest, `.env*`, keys. Normalise paths (`..`, `%2e`, backslashes, case, Unicode) before matching; ≤ 200 KB, one file per proposal; reject on doubt.
- Content checks: size cap, secret-pattern scan, no new external script origins.
- **Approve:** body only `{proposalId, contentHash, stepUpToken}`; re-hash and re-validate the stored proposal (pending, < 24 h); lock `pending → committing` with `onlyIfMatch`; commit with the **stored `baseSha`** (409 → stale; new file sends no sha); reconcile by `Proposal: <id>` trailer, never commit twice; ≤ 20 approved commits/day. Diff built server-side, shown first, as plain text; agent summary labelled as the agent's claim.
- **Rate limits:** Netlify rule 1 on `auth-login.mts`, rule 2 on console chat (Free plan allows 2); no third rule for approve; in-app limits (session + CSRF, one in flight, daily counters in Blobs) for approve, reject, pitch-draft, experts-import.
- **Prompt injection:** news headlines, article pages and uploads are untrusted; agents may only propose, and the owner's Approve is the control.
- **CSP:** default-src 'self'; no inline scripts; connect-src 'self'.
- **Audit log** (append-only): actor always `owner`; login/step-up/approve outcomes with IP hash, proposal id, path, content hash, commit SHA. Never log passwords, cookies, tokens, request bodies or personal data. Commit trailer `Approved-by: owner`.
- **Kill switch:** `CONSOLE_ENABLED=false` (needs redeploy) or the Blobs flag (instant) disables console chat, step-up for approve, approve and reject, not app login. Fastest stop: revoke the GitHub token. Netlify rollback leaves the commit on `main`: follow it with a revert.

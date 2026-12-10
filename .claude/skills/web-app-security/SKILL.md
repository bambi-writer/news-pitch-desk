---
name: web-app-security
description: "Security model: owner login, sessions, CSRF, CSP, secrets, path allow-list, rate limits, prompt injection, audit. Use for any auth, console, commit, key or data-handling change."
user-invocable: false
---

# Web app security

- **Owner login** gates every page and `/api/*`: password verified against `APP_PASSWORD_HASH` (scrypt/argon2), signed HttpOnly Secure `SameSite=Strict` session cookie (`SESSION_SECRET`), short expiry. Re-enter the password before **Approve**.
- **CSRF:** SameSite=Strict + required custom header (`X-Console: 1`) + Origin/Host check on every state-changing request.
- **No secrets in the browser or repo.** Fine-grained GitHub token limited to this one repo, Contents write only.
- **Path allow-list** for proposals (doc 07 §5), enforced at proposal *and* approval: allow `docs/**` (markdown), `config/beats.json`, `config/outlets.json`, `config/calendar.json` (JSON + schema validated), `src/content/**`, `public/images/**` (no scripted SVG); **deny wins**: `.github/**`, `netlify.toml`, `_headers`, `_redirects`, `netlify/functions/**`, `.claude/**`, `package.json`, lockfiles, `scripts/**`, `public/sw.js`, the manifest, `.env*`, keys. Normalise paths (`..`, `%2e`, backslashes, case, Unicode) before matching; ≤ 200 KB, one file per proposal; reject on doubt.
- Content checks: size cap, secret-pattern scan, no new external script origins.
- **Rate limits:** Netlify rule on login and chat (Free plan allows 2), plus app-level per-session budgets in Blobs.
- **Prompt injection:** news headlines, article pages and uploads are untrusted; agents may only propose, and the owner's Approve is the control.
- **CSP:** default-src 'self'; no inline scripts; connect-src 'self'.
- **Audit log** (append-only): who, what, path, hash, commit SHA, outcome. Never log secrets, cookies or personal data.
- `CONSOLE_ENABLED=false` kill switch.

---
name: netlify-deploy-config
description: "Netlify site setup, netlify.toml, env vars, deploy contexts and rollbacks on the Free plan. Use for configuration, deploys and environment questions."
user-invocable: false
---

# Netlify deploy and config

- Site is connected to GitHub `bambi-writer/news-pitch-desk`; push to `main` → build → production deploy. Deploys are atomic and immutable; **rollback is instant** from the Netlify UI [V].
- **Free plan decisions:** env-var *scopes* are Pro/Enterprise only, so on Free every variable is visible to builds as well as functions. Keep build scripts free of secret logging; never echo env. 2 rate-limit rules per project. Watch usage credits.
- Set env vars in the Netlify UI/CLI, **not** in `netlify.toml` (that file is in the repo and its values override UI values) [V]. Values ≤ 5,000 chars. Mark secrets "Contains secret values" if available on the plan **[U]**.
- Env vars: `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `GITHUB_REPO=bambi-writer/news-pitch-desk`, `GITHUB_BRANCH=main`, `RESEND_API_KEY`, `ALERT_EMAIL_TO`, `ALERT_EMAIL_FROM`, `FRED_API_KEY`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (not secret; also a browser build constant), `SESSION_SECRET` (job HMAC and IP hash, no longer CSRF), `CONSOLE_ENABLED`, optional `OPENALEX_API_KEY`, `VAPID_*` (doc 05). `APP_PASSWORD_HASH` is dropped. **Never** set the Supabase secret/service-role key.
- Deploy Previews for pull requests use test credentials (Deploy Preview context).
- Env changes need a new deploy to take effect **[U]**; `CONSOLE_ENABLED=false` is the console kill switch (console chat, step-up, approve, reject; not sign-in); a Blobs flag is the instant switch.
- **Rate-limit rules (Free = 2):** rule 1 `auth-stepup.mts` (step-up for Approve; sign-in is rate-limited by Supabase), rule 2 console chat. Both are single paths, so the multi-path question is moot **[U]**.
- Rollback leaves the bad commit on `main`; follow it with a revert.
- Add `X-Robots-Tag: noindex` site-wide; headers and CSP in `netlify.toml` (`[[headers]]`).

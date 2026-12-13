# Environment variables and custom headers

Sources (retrieved 2026-12-10):
- Environment variables overview: https://docs.netlify.com/build/environment-variables/overview/
- Custom headers: https://docs.netlify.com/manage/routing/headers/

## Environment variables
- Set them in the **UI, CLI or API** (stored on Netlify). Netlify recommends this over `netlify.toml` so values stay out of the repo.
- Only UI/CLI/API variables reach **Functions**. Variables in `netlify.toml` are build-only.
- **Scopes** (Builds, Functions, Runtime, Post processing) are a **Pro and Enterprise feature**. On our Free plan every variable is visible to builds as well as Functions. That is one reason the build must never print env values.
- Values can differ per deploy context: Production, Deploy Previews, Branch deploys, Preview server, Local development.
- You can mark a variable "Contains secret values" (Secrets Controller).
- Keys use letters, digits and underscores and must start with a letter. Keys are ≤255 characters and values ≤5,000 characters.
- `netlify.toml` values override UI values with the same key.

Our variables:
- `ANTHROPIC_API_KEY`
- `GITHUB_TOKEN` (fine-grained, this one repository, Contents read/write)
- `GITHUB_REPO=bambi-writer/news-pitch-desk`
- `GITHUB_BRANCH=main`
- `RESEND_API_KEY`, `ALERT_EMAIL_TO` (owner's university inbox, the only recipient), `ALERT_EMAIL_FROM`
- `FRED_API_KEY`
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (added 2026-12-13, Supabase Auth; the publishable key is designed to be exposed to browsers, so no "secret" flag; both also become build-time constants for the front end). **Never set the Supabase secret key (`sb_secret_`) or `service_role`.** Setup: docs/how-to-set-up-supabase-auth.md. Source: https://supabase.com/docs/guides/api/api-keys (2026-12-13).
- `SESSION_SECRET` (job HMAC and IP hash; no longer CSRF). `APP_PASSWORD_HASH` is dropped once Supabase sign-in works (the old one-password login and `CONSOLE_PASSWORD_HASH` are gone).
- `CONSOLE_ENABLED` (console kill switch; does not disable app login)
- optional `OPENALEX_API_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`

The canonical list is docs/05-netlify-architecture.md §5; if this note and doc 05 disagree, doc 05 wins.

## Custom headers
- Set them in `_headers` (publish dir) or in `[[headers]]` tables in `netlify.toml`.
- They apply **only to static files**. Responses from Functions must set their own headers (CSP, `Cache-Control`, etc.).
- Some headers can't be overridden, including `Content-Length`, `Location` (use redirects instead) and `Set-Cookie` (may be overridden).
- Headers are global. They can't be scoped per deploy context without the copy-a-file build workaround.
- Netlify collapses multi-value headers into one comma-joined header.

## CSP with Supabase (added 2026-12-13)
- supabase-js in the browser calls `https://<ref>.supabase.co` (Auth, PostgREST). Set `connect-src 'self' https://<ref>.supabase.co` (exact host, not `*.supabase.co`). Keep `default-src 'self'`, `script-src 'self'`, no inline script.
- Google sign-in is a full-page redirect (`signInWithOAuth`), not a script or frame, so it needs no `script-src`/`frame-src` entry **[U: confirm in a browser test]**. `form-action` must allow nothing extra unless a form posts off-site.
- Optional CAPTCHA (hCaptcha or Turnstile) would add the provider's script, frame and connect origins; Supabase's page does not cover CSP, so check the provider's docs before enabling (https://supabase.com/docs/guides/auth/auth-captcha).
- `<ref>` is the project's short code; the header is static, so put the real host in `netlify.toml` (it is not secret). Functions set their own headers.

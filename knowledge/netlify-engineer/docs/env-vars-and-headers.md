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
- `RESEND_API_KEY`, `DIGEST_TO` (owner's university inbox)
- `FRED_API_KEY`
- `SESSION_SECRET`, `OWNER_PASSWORD_HASH`
- optional `OPENALEX_EMAIL`

## Custom headers
- Set them in `_headers` (publish dir) or in `[[headers]]` tables in `netlify.toml`.
- They apply **only to static files**. Responses from Functions must set their own headers (CSP, `Cache-Control`, etc.).
- Some headers can't be overridden, including `Content-Length`, `Location` (use redirects instead) and `Set-Cookie` (may be overridden).
- Headers are global. They can't be scoped per deploy context without the copy-a-file build workaround.
- Netlify collapses multi-value headers into one comma-joined header.

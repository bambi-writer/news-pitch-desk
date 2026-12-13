# Knowledge: supabase-auth-engineer (Garnet)

Supabase Auth for News Pitch Desk: publishable key only, email + password and Continue with Google (PKCE), `profiles` table with RLS roles, token checks in Netlify Functions, step-up, session limits.

The agent reads **every file** in this folder before answering and prefers it over memory (see "Before you answer" in `.claude/agents/supabase-auth-engineer.md`).

Notes in `docs/` summarize official documentation (supabase.com, developers.google.com), each with source links, retrieved 2026-12-13. Some facts were confirmed by reading the `@supabase/auth-js` 2.120.0 source from npm; those say so. Anything not confirmed is marked **[U]**.

## docs/

- [`docs/supabase-api-keys.md`](docs/supabase-api-keys.md): publishable vs secret keys, `apikey` header, what the publishable key can do under RLS
- [`docs/supabase-js-auth-methods.md`](docs/supabase-js-auth-methods.md): signUp, signInWithPassword, signInWithOAuth, PKCE exchange, reset, updateUser, signOut scopes, onAuthStateChange, getSession / getClaims / getUser (what getClaims does **not** check)
- [`docs/google-sign-in.md`](docs/google-sign-in.md): Google Cloud OAuth client, consent screen, redirect URI rules, publishing/verification, `prompt` / `max_age`
- [`docs/sessions-and-jwts.md`](docs/sessions-and-jwts.md): claims, `amr`, asymmetric keys and JWKS caching, token lifetimes, refresh rotation, paid-only session limits
- [`docs/row-level-security.md`](docs/row-level-security.md): policies, `(select auth.uid())`, grants with auto-grant off, column privileges, security-definer trigger, metadata
- [`docs/mfa-and-reauthentication.md`](docs/mfa-and-reauthentication.md): TOTP on Free, `aal2`, `amr`, `reauthenticate()` nonce, password policy
- [`docs/auth-emails-and-rate-limits.md`](docs/auth-emails-and-rate-limits.md): built-in email limits, custom SMTP (Resend), auth rate limits, CAPTCHA, Free project pausing

## examples/

- [`examples/profiles-rls.sql`](examples/profiles-rls.sql): the `profiles` migration (table, explicit grants, one SELECT policy, signup trigger in a private schema, owner promotion SQL).
- [`examples/profiles-rls.test.mjs`](examples/profiles-rls.test.mjs): 12 tests against PGlite with a small Supabase emulation (auth schema, `anon`/`authenticated` roles, `auth.uid()` from `request.jwt.claims`). Skips with a message if PGlite isn't installed.
- [`examples/verify-supabase-jwt.mjs`](examples/verify-supabase-jwt.mjs): `node:crypto`-only ES256 verification against a JWKS, issuer/audience pinning, role lookup through PostgREST (publishable key + user bearer), step-up and idle/absolute limits. Fails closed.
- [`examples/verify-supabase-jwt.test.mjs`](examples/verify-supabase-jwt.test.mjs): 28 tests, mocked `fetch`, keys generated per run.
- [`examples/auth-client-snippet.md`](examples/auth-client-snippet.md): browser `createClient` with PKCE, sign-up/in/out, Google button, `/auth/callback` page. Not executed.
- `examples/package.json`: dev-only dependency `@electric-sql/pglite` for the RLS test. `node_modules/` is git-ignored (root `.gitignore`).

## Run the examples

From the repository root:

```bash
(cd knowledge/supabase-auth-engineer/examples && npm install)   # once, for the RLS test
node --test "knowledge/supabase-auth-engineer/**/*.test.mjs"
```

Last run 2026-12-13: 40 tests passed (12 RLS + 28 JWT), Node 22, PGlite 0.3.16. No live keys, no network calls.

## Limits of these examples

- PGlite emulates only what the test needs. Real Supabase adds `service_role`, `supabase_auth_admin` (which actually inserts into `auth.users`), and its own default grants. Re-check grants on the live project with the Dashboard's Security Advisor **[U: name of the advisor screen]**.
- Whether `amr` keeps the original sign-in timestamp across token refreshes is **[U]**; the verifier fails closed if no sign-in entry is present. QA must confirm on a live project.

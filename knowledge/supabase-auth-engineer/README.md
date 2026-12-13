# Knowledge: supabase-auth-engineer (Garnet)

Supabase Auth for News Pitch Desk: publishable key only, email + password and Continue with Google (PKCE), `profiles` table with RLS roles, token checks in Netlify Functions, step-up, session limits.

The agent reads **every file** in this folder before answering and prefers it over memory (see "Before you answer" in `.claude/agents/supabase-auth-engineer.md`).

Notes in `docs/` summarize official documentation (supabase.com, developers.google.com), each with source links, retrieved 2026-12-13. Some facts were confirmed by reading the `@supabase/auth-js` 2.120.0 source from npm; those say so. Anything not confirmed is marked **[U]**.

## docs/

- [`docs/supabase-api-keys.md`](docs/supabase-api-keys.md): publishable vs secret keys, `apikey` header, what the publishable key can do under RLS
- [`docs/supabase-js-auth-methods.md`](docs/supabase-js-auth-methods.md): signUp, signInWithPassword, signInWithOAuth, PKCE exchange, reset, updateUser, signOut scopes, onAuthStateChange, getSession / getClaims / getUser (what getClaims does **not** check; not used in Functions)
- [`docs/google-sign-in.md`](docs/google-sign-in.md): Google Cloud OAuth client, consent screen, redirect URI rules, publishing/verification, `prompt` / `max_age`
- [`docs/sessions-and-jwts.md`](docs/sessions-and-jwts.md): claims, `amr`, asymmetric keys and JWKS caching, token lifetimes, refresh rotation, paid-only session limits
- [`docs/row-level-security.md`](docs/row-level-security.md): policies, `(select auth.uid())`, grants with auto-grant off, column privileges, security-definer trigger, metadata
- [`docs/mfa-and-reauthentication.md`](docs/mfa-and-reauthentication.md): TOTP on Free, `aal2`, `amr`, `reauthenticate()` nonce, password policy
- [`docs/auth-emails-and-rate-limits.md`](docs/auth-emails-and-rate-limits.md): built-in email limits, custom SMTP (Resend), auth rate limits, CAPTCHA, Free project pausing

## examples/

- **The real migration is `supabase/migrations/20261213000000_profiles.sql`** (repo root): table, one-super_admin index, explicit grants, one SELECT policy, sign-up trigger in a private schema, all in one `begin; … commit;`, pasteable into the SQL Editor as-is. No promotion SQL (that is how-to Step 8).
- [`examples/profiles-rls.sql`](examples/profiles-rls.sql): **test-only** Supabase emulation (roles `anon`, `authenticated`, `supabase_auth_admin`; `auth.users`; `auth.uid()` from `request.jwt.claims`). Never run it in Supabase.
- [`examples/profiles-rls.test.mjs`](examples/profiles-rls.test.mjs): 17 tests. Loads the emulation, then runs the migration file unchanged; covers the transaction wrapper (statements sent one by one, late failure leaves nothing), one-super_admin index, owner promotion returning exactly 1 row, sign-up by the auth role, RLS. Skips with a message if PGlite isn't installed.
- [`examples/verify-supabase-jwt.mjs`](examples/verify-supabase-jwt.mjs): the Function gate in Ruby's R3 order: Fetch-Metadata/Origin → bearer → local **ES256-only** verify (`node:crypto`, no `getClaims`, no `exp` grace) → Blobs session record (ended, not-before, 12 h absolute, 30 min idle) → role under RLS → `aal2` for `super_admin` → TOTP-only step-up (≤ 5 min; 5 refusals end the session) → `getUser()` hook → `lastSeen` written last. `gate()`/`toAuthFailure()` turn any error into a generic 401/403/503.
- [`examples/verify-supabase-jwt.test.mjs`](examples/verify-supabase-jwt.test.mjs): 43 tests, mocked `fetch`, in-memory session store, keys generated per run.
- [`examples/auth-client-snippet.md`](examples/auth-client-snippet.md): browser `createClient` with PKCE, sign-up/in/out, Google button, `/auth/callback` page. Not executed.
- `examples/package.json`: dev-only dependency `@electric-sql/pglite` for the RLS test. `node_modules/` is git-ignored (root `.gitignore`).

## Run the examples

From the repository root:

```bash
(cd knowledge/supabase-auth-engineer/examples && npm install)   # once, for the RLS test
node --test knowledge/supabase-auth-engineer/examples/*.test.mjs
```

Last run 2026-12-13: 60 tests passed (17 RLS + 43 JWT), Node 22, PGlite 0.3.16. No live keys, no network calls.

## Ruby's binding rulings (wave 3, 2026-12-13)

- **R1** Step-up = TOTP only; the fresh-sign-in fallback (option B) is withdrawn. Every `super_admin` request needs `aal2`.
- **R2** localStorage session + the strict CSP; "Log out" = global sign-out after `POST /api/auth/logout`.
- **R3** No `getClaims()` in Functions; ES256 only; no `exp` grace; check order as in the verifier example.
- **R4** Migration in `supabase/migrations/`, one transaction, one-super_admin index, promotion moved to the how-to.
- **R5** Absolute = earlier of `amr` sign-in and `firstSeen`; `ended` never revived; not-before refuses if either is earlier.
- **R6** Owner-only email, built-in Supabase email, no custom SMTP, sign-ups off after promotion, Google Audience in Testing.

## Limits of these examples

- PGlite emulates only what the test needs. Real Supabase adds `service_role`, its own default grants and the real `supabase_auth_admin`. Whether the trigger fires correctly under Supabase's auth role from the `private` schema is **[U]** until the owner's first live sign-up (migration checklist). Re-check grants with the Dashboard's Security Advisor **[U: name of the advisor screen]**.
- Whether `amr` keeps the original sign-in timestamp across token refreshes is **[U]**; the verifier fails closed if no sign-in entry is present, and `firstSeen` is the backstop. Whether a second TOTP verify on an `aal2` session writes a fresh `totp` entry is **[U]**. QA must confirm both on a live project.
- `iat` and `amr` timestamps get a 5 s future tolerance for clock differences; `exp` gets none **[R: Ruby to confirm]**.

# Supabase Auth: security rulings R1-R7 (Ruby, 2026-12-13)

Summary of binding rulings for the Supabase login (design: `docs/11-supabase-auth.md`). Details, examples and tests: `knowledge/supabase-auth-engineer/`. Source: team review, not an external doc; items marked [U] need live verification.

- **R1 Step-up = TOTP only.** Fresh TOTP (`amr` within 5 min, `aal2`) before every Approve. Fresh-sign-in fallback withdrawn (Google has no `prompt=login`). No TOTP, no Approve. Owner enrolls TOTP before running the promotion SQL. Every super_admin request needs `aal2`. [U] whether a second TOTP verify on an aal2 session writes a new `amr` timestamp (if not: sign out, sign in, TOTP).
- **R2 Token storage.** supabase-js localStorage with the exact CSP: `default-src 'self'; script-src 'self'; connect-src 'self' https://<ref>.supabase.co; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`. No inline or third-party scripts, no CDN, lockfile-pinned deps, model/news text via `textContent`, Log out uses global scope. Overrides "never localStorage" in `owasp-session-management.md`.
- **R3 Check order.** Fetch-Metadata/Origin, bearer, local ES256 verify via JWKS with `node:crypto` (iss + aud pinned, role=authenticated, UUID `sub`/`session_id`, not anonymous; ES256 only; no `getClaims()` in Functions; no exp grace), Blobs session record, role under RLS (no cache), aal2, `getUser()` for chat/step-up/approve/reject/logout, write `lastSeen` last.
- **R4 Migration.** `supabase/migrations/20261213000000_profiles.sql`: header, `begin; ... commit;`, unique index `profiles_one_super_admin`; promotion SQL lives in the how-to (Step 8, `returning id, role`, expect 1 row).
- **R5 Sessions.** Absolute = earlier of oldest primary `amr` time and `firstSeen`; ended never revived; 5 refused step-ups end the session; not-before refuses if either time is earlier; sign-out-everyone = not-before + global sign-out, no SQL on `auth`.
- **R6 Email.** Built-in Supabase email only, no custom SMTP; sign-ups OFF after promotion; Google Audience stays Testing with the owner as sole test user.
- **R7 Deny list.** `supabase/**`, `docs/11-*.md`, `docs/how-to-*.md`, `docs/security-rules-and-env-vars.md`, `docs/auth-screens.md` (case-insensitive).

Examples: `examples/fetch-metadata.mjs` and `examples/stepup-token.mjs` (current); `csrf.mjs`, `password-hash.mjs`, `session-cookie.mjs` are historical.

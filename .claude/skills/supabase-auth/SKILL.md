---
name: supabase-auth
description: "Supabase Auth in this app: publishable key only, PKCE, redirect allow-list, token-check order in Functions, step-up and session limits. Use for login, roles, tokens or sessions."
user-invocable: false
---

# Supabase Auth

- **Accounts and roles only.** Supabase holds `auth.users` and `profiles`; faculty, reporter, pitch and digest data stay in Netlify Blobs. Email + password and Google (`signInWithOAuth`, provider `google`).
- **Keys:** `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` only (public by design; also a browser build constant). **Never** the secret or service-role key, anywhere. The publishable key grants nothing: RLS and the token do.
- **PKCE** flow in the browser (supabase-js). Callback `https://<site>/auth/callback` plus `http://localhost:8888/auth/callback`; **exact redirect allow-list, no wildcards** (Deploy Previews off). Google Cloud redirect URI is `https://<ref>.supabase.co/auth/v1/callback`.
- **Roles:** `profiles.role` is `user` (default; sees only "no access yet") or `super_admin` (data, Agents page, chat, Approve). The owner promotes themself once with SQL in the dashboard. Never read a role from `user_metadata` or the token body.
- **Token-check order in every Function** (`_lib/supabase-auth`, fail closed): bearer token present → verify JWT locally (JWKS or `getClaims`; allow-listed algs, `iss` pinned, `aud=authenticated`, `exp`) → read `role` from `profiles` through PostgREST with the publishable key and the user's own token → require `super_admin` → idle check (Blobs) → for chat, step-up and Approve also `getUser()` to catch revoked sessions. Any failure is 401 or 403 with a generic error.
- **CSRF:** bearer token in `Authorization` (no cookie); keep Fetch-Metadata and fixed-origin checks.
- **Step-up before Approve:** `auth-stepup.mts` mints a single-use token (5 min, bound to `{session_id, proposalId, contentHash}`) only after a fresh check: preferred TOTP (`amr` totp within 5 min, `aal2`); fallback fresh sign-in within 5 min. Not `reauthenticate()` **[U]**.
- **Session limits:** 30 min idle and 12 h absolute, enforced in Functions (Supabase time-box and inactivity are paid-only **[U]**). Access-token lifetime about 10-15 min **[U]**.
- **Storage:** supabase-js keeps the session in localStorage by default; pair with a strict CSP (no inline or third-party script) or memory-only storage; Ruby decides.
- Details: `docs/11-supabase-auth.md` and `knowledge/supabase-auth-engineer/`.

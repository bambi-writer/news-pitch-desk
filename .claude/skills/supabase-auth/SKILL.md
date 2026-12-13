---
name: supabase-auth
description: "Supabase Auth in this app: publishable key only, PKCE, redirect allow-list, token-check order in Functions, TOTP step-up and session limits. Use for login, roles, tokens or sessions."
user-invocable: false
---

# Supabase Auth

- **Accounts and roles only.** Supabase holds `auth.users` and `profiles`; faculty, reporter, pitch and digest data stay in Netlify Blobs. Email + password and Google (`signInWithOAuth`, provider `google`).
- **Keys:** `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` only (public by design; also a browser build constant). **Never** the secret or service-role key, anywhere. The publishable key grants nothing: RLS and the token do.
- **PKCE** flow in the browser (supabase-js). Callback `https://<site>/auth/callback` plus `http://localhost:8888/auth/callback`; **exact redirect allow-list, no wildcards** (Deploy Previews off). Google Cloud redirect URI is `https://<ref>.supabase.co/auth/v1/callback`.
- **Roles:** `profiles.role` is `user` (default; sees only "no access yet") or `super_admin` (data, Agents page, chat, Approve). The owner promotes themself once with SQL in the dashboard. Never read a role from `user_metadata` or the token body.
- **Token-check order in every Function** (`_lib/supabase-auth`, fail closed): bearer token present → verify JWT locally with node:crypto against the JWKS (ES256 only, no RS256; `iss` + `aud=authenticated` pinned, `role=authenticated`, `sub`/`session_id` UUIDs, not anonymous, no exp grace; **no `getClaims()` in Functions**) → Blobs session record (ended, not-before, idle, absolute) → read `role` from `profiles` under RLS (no cache) with the publishable key and the user's own token → require `super_admin` and `aal2` → write `lastSeen` only after all checks pass → for chat, step-up, approve, reject and logout, step-up and Approve also `getUser()` to catch revoked sessions. Any failure is 401 or 403 with a generic error.
- **Request origin:** bearer token in `Authorization` (no cookie); Fetch-Metadata/Origin check runs first. Logout is `POST /api/auth/logout` in `auth-stepup.mts` (Blobs `ended` tombstone, `getUser()`, global signOut).
- **Step-up before Approve:** `auth-stepup.mts` mints a single-use token (5 min, bound to `{session_id, proposalId, contentHash}`) only after a fresh TOTP (`amr` totp within 5 min, `aal2`). **TOTP is required; the fresh-sign-in fallback (option B) is withdrawn** (Google has no `prompt=login`; a stolen password alone must never approve). No TOTP, no Approve; the owner enrolls TOTP **before** the promotion SQL. 5 refused step-ups end the session. Not `reauthenticate()`. **[U]** whether a second TOTP verify on an aal2 session writes a new `amr` timestamp (if not: sign out, sign in, TOTP).
- **Session limits:** 30 min idle and 12 h absolute (absolute = earlier of the oldest primary `amr` time and `firstSeen`; an ended session is never revived; `auth/not-before` refuses a session if either is earlier; only the super_admin sets it; sign-out-everyone = not-before + global sign-out, no ad-hoc SQL on `auth`), enforced in Functions (Supabase time-box and inactivity are paid-only **[U]**). Access-token lifetime about 10-15 min **[U]**.
- **Storage (R2, decided):** supabase-js localStorage plus the exact CSP in `web-app-security`; model/news text via `textContent` only; Log out uses global scope.
- **Email (R6):** built-in Supabase email only (2/hour, team members only), no custom SMTP; turn sign-ups OFF right after promotion (screen shows "sign-ups are closed"); Google Audience stays Testing with the owner as the only test user.
- **Signing keys:** switch to ES256, wait at least 1 h 15 min, revoke the legacy HS256 secret, disable legacy anon/service_role keys (JWKS is empty until then). Rate limits: /token 150 per 5 min per IP, signup/recover 30 per 5 min, MFA verify 15/min.
- Details: `docs/11-supabase-auth.md` and `knowledge/supabase-auth-engineer/`.

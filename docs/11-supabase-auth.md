# 11 · Accounts and sign-in: Supabase Auth

Evidence legend: **[V]** verified in Supabase docs (retrieved 2026-12-13, sources in §12), **[R]** recommendation, **[U]** unverified (how to check is given).

> **Owner decision (2026-12-13):** add Supabase Auth with email + password (sign up, log in, log out, forgot password) and **Continue with Google**. A `profiles` table holds each account's `role`. Only `super_admin` may use the app's data, the Agents page, console chat and Approve. Every Netlify Function checks the Supabase access token and the role on every request. Only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are used; the Supabase secret / service-role key is never set. **This replaces** the single-password login (`auth-login.mts`, `APP_PASSWORD_HASH`, the session cookie and the CSRF HMAC), which is recorded as *replaced 2026-12-13*.
>
> Design note by Onyx (software-architect). Ruby (security-expert) reviews it before anything is built.

## 1. Limits we design to

| Limit | Value | Consequence |
|---|---|---|
| Access-token (JWT) lifetime | default **1 h**; Supabase says values under **5 min** should not be used **[V]** | We set **~10-15 min [R]**, so a signed-out or demoted token dies quickly. supabase-js refreshes it automatically |
| Time-boxed sessions / inactivity timeout | **Pro plan and up only [V]** | Our 30 min idle / 12 h absolute rules are enforced **in Functions** (§6) |
| Built-in email (confirm, reset) | **2 emails per hour**, all plans, and it **delivers only to members of the Supabase project team** **[V]** | Fine for an owner-only app: the owner is the team member. **No custom SMTP** (Ruby R6, §9) |
| `/token` (password sign-in, refresh, PKCE code exchange) | **150 requests / 5 min / IP** (burst 30) **[V]** | Supabase protects the login itself; our Netlify rule 1 moves to step-up |
| `/signup`, `/recover` (and `/resend`, `/otp`, `/user`) | **30 requests / 5 min / IP** **[V]** | `/user` (our `getUser()`) shares this bucket, so `getUser()` is kept to chat, step-up, approve, reject and logout **[U: whether GET /user counts]** |
| MFA challenge + verify | **15 requests / min / IP**, not configurable **[V]** | Enough for step-up |
| Free project pausing | "Free projects are paused after 1 week of inactivity" **[V]** (pricing page) | Login fails until the owner restores it; scheduled digests do not need Supabase (§10) |
| Free plan users | 50,000 MAU **[V]** | Far above need |
| JWKS cache | Supabase edge caches the JWKS 10 min, client libraries up to 10 min more **[V]** | A revoked signing key can be accepted by us for up to ~20 min; acceptable, and `getUser()` on high-risk calls closes the gap |
| JWKS contents | **Empty until the project has an asymmetric signing key** (legacy HS256 projects publish no public key) **[V]** | Owner prerequisite below; with an empty JWKS our verifier refuses every token and **nobody can sign in to the app** |

### 1a. Owner prerequisites (before go-live, in this order)

1. **Signing keys:** in the Supabase dashboard switch the project to **ES256 (P-256) asymmetric signing keys** **[V]**.
2. **Wait at least 1 h 15 min** (the 1 h default token lifetime plus margin) so no live token is still signed with the old secret, then **revoke the legacy HS256 JWT secret** **[V]**.
3. **Disable the legacy `anon` and `service_role` API keys**; the app uses only the publishable key **[V: legacy keys stay valid until disabled]**.
4. Set Auth → JWT expiry to ~10-15 min **[R]** (§1 first row).
5. Run the migration `supabase/migrations/20261213000000_profiles.sql` (§4).
6. Sign up, **enrol TOTP**, then run the one-row promotion SQL (§5); then **turn sign-ups off** (§9).
7. Google Auth Platform → Audience stays in **Testing** with the owner as the **only test user** (§9).

If step 1 is skipped, the JWKS is empty and every `/api/*` call returns 401. Steps are written out for the owner in `docs/how-to-set-up-supabase-auth.md`.

## 2. Components

```
Browser (static PWA)
  supabase-js (publishable key, PKCE)  ── sign up / log in / Google / reset / refresh ──▶ Supabase Auth (accounts, sessions, TOTP)
  fetch /api/*  with  Authorization: Bearer <access token>
        │
        ▼
Netlify Functions ── _lib/supabase-auth.mts (every request)
        │   1. Fetch-Metadata / Origin, bearer present
        │   2. verify ES256 JWT locally (node:crypto) ──▶ <SUPABASE_URL>/auth/v1/.well-known/jwks.json
        │   3. ended / not-before / idle / absolute   ──▶ Netlify Blobs  sessions/<session_id>, auth/not-before
        │   4. role = profiles.role               ──▶ Supabase Data API (PostgREST) as the user (RLS)
        │   5. super_admin needs aal2 (from the verified token)
        │   6. high-risk only: getUser()          ──▶ Supabase Auth
        │   7. all passed → write lastSeen       ──▶ Netlify Blobs
        ▼
   Netlify Blobs (all app data, unchanged)   ·   Claude · GitHub · GDELT · FRED · Resend · (OpenAlex)
```

- **Supabase holds accounts and `profiles` only [R].** Stories, faculty, reporters, pitches, digests, proposals, audit and job records stay in Netlify Blobs (doc 05 §4). No faculty or reporter data ever goes to Supabase.
- **Keys:** only the publishable key, which is safe in the browser because RLS limits what it can do **[U: confirm in Supabase's "API keys" guide]**. The secret / service-role key is **never** created as an env var: nothing in the app needs to bypass RLS.
- **New files [R]:** `netlify/functions/_lib/supabase-auth.mts` (shared check), `netlify/functions/auth-stepup.mts` (two paths: `POST /api/auth/step-up` and `POST /api/auth/logout`; Netlify rate-limit rule 1), `supabase/migrations/20261213000000_profiles.sql` (written by Garnet; includes the one-`super_admin` unique index), front-end pages `/login`, `/signup`, `/forgot`, `/reset`, `/auth/callback`, `/no-access` (screens: `docs/auth-screens.md`).
- **Removed:** `auth-login.mts`, `APP_PASSWORD_HASH`, the `__Host-npd_session` cookie and the CSRF HMAC token (replaced 2026-12-13).

## 3. Sequences

All browser ↔ Supabase calls use supabase-js with `flowType: "pkce"` **[R]**. The callback URL is `https://<site>/auth/callback` (plus `http://localhost:8888/auth/callback` for `netlify dev`), listed **exactly** in Supabase's Redirect URLs; Supabase recommends exact URLs in production **[V]**, and we use no wildcards because Deploy Previews are off **[R]**. Site URL = the production URL (used for confirm and reset emails) **[V]**.

### 3a. Sign up (email + password)
```
Browser ──signUp(email, password, {emailRedirectTo: /auth/callback})──▶ Supabase Auth
Supabase Auth ──insert auth.users──▶ trigger private.handle_new_user() ──▶ public.profiles (id, role='user')
Supabase Auth ──confirmation email (to the account holder)──▶ inbox
User clicks link ──▶ /auth/callback?code=… ──exchangeCodeForSession(code)──▶ session in browser
Browser ──GET /api/me (Bearer)──▶ Function: verify, role='user' ──▶ 200 {role:"user"} ──▶ "No access yet" screen
```
If the trigger fails, sign-up fails with "Database error saving new user" **[V]**; the migration is tested locally first (§4). After the owner is promoted, **sign-ups are turned off** in Supabase (§9); the sign-up screen stays and shows a friendly "Sign-ups are closed" message when Supabase refuses **[R]** (copy: `docs/auth-screens.md`). The confirmation email only reaches project team members (§1), so in practice only the owner can complete sign-up anyway.

### 3b. Password log in
```
Browser ──signInWithPassword(email, password)──▶ Supabase Auth (its own rate limits; optional CAPTCHA [U])
  ◀── access token (amr=[{method:"password", timestamp}], aal1, session_id) + refresh token
Browser ──GET /api/me (Bearer)──▶ Function: verify → create sessions/<session_id> {sub, firstSeen} (onlyIfNew) → role
  super_admin at aal1 ──▶ 200 {role:"super_admin", needsTotp:true}, no data ──▶ app asks for the 6-digit code
       (mfa.challengeAndVerify) ──▶ aal2 token ──▶ app
  super_admin with no TOTP factor ──▶ cannot happen by design (TOTP is enrolled before promotion, §5);
       if it does, every data/console call is 403 and the app shows "Set up two-step sign-in" [R]
  user ──▶ "No access yet"
```

### 3c. Continue with Google
```
Browser ──signInWithOAuth({provider:"google", options:{redirectTo:"https://<site>/auth/callback"}})──▶ Supabase ──▶ Google consent
Google ──▶ https://<ref>.supabase.co/auth/v1/callback  (the URI registered in Google Cloud) ──▶ https://<site>/auth/callback?code=…
Browser ──exchangeCodeForSession(code)──▶ session (amr method for OAuth [U: expected "oauth"]) ──▶ same as 3b from /api/me
```
`redirectTo` must be on the allow-list or Supabase falls back to the Site URL **[V]**. The Google Auth Platform **Audience stays in Testing** with the owner as the only test user (§9), so no one else can finish Google sign-in. A Google sign-in is `aal1` like a password one; a `super_admin` still needs the TOTP code (aal2) before any data. Whether a Google sign-in with the same email links to an existing password account is **[U]** (check Supabase "Identity linking" docs); either way the new or linked account starts as `user` unless it is the promoted one.

### 3d. Forgot password
```
Browser ──resetPasswordForEmail(email, {redirectTo:"https://<site>/reset"})──▶ Supabase ──email──▶ account holder
Link ──▶ /reset?code=… ──exchangeCodeForSession──▶ updateUser({password}) ──▶ signOut({scope:"others"}) [R]
```
Same generic message whether or not the email exists **[R]**. Built-in email allows only 2 per hour and reaches only project team members (the owner) **[V]**. A password reset does not bypass TOTP: the new session is `aal1` until the code is entered.

### 3e. Every request to a Function (`_lib/supabase-auth.mts`)
```
1. State-changing method?  Sec-Fetch-Site must be same-origin (or Origin == production URL)        else 403
2. Authorization: Bearer <jwt> present                                                               else 401
3. Verify JWT locally against JWKS: alg ∈ {ES256, RS256}; iss == SUPABASE_URL + "/auth/v1";
   aud == "authenticated"; exp in future; role == "authenticated"; sub, session_id, amr present;
   is_anonymous != true. Any error, missing claim or JWKS fetch failure → fail closed            else 401
4. Blobs sessions/<session_id> (strong read): create {userId, createdAt, lastSeen} with onlyIfNew if absent;
   ended (logout tombstone)? idle > 30 min? now − signInTime > 12 h?                                else 401 "session expired"
5. role = GET <SUPABASE_URL>/rest/v1/profiles?select=role&id=eq.<sub>
          headers: apikey: <publishable key>, Authorization: Bearer <jwt>   (RLS: own row only)
   no row / error → treat as no access; endpoint needs super_admin and role != super_admin        else 403
6. High-risk endpoints (console chat, step-up, approve, reject, logout): supabase.auth.getUser(jwt)
   to catch a revoked session or deleted user [U: confirm getUser rejects a signed-out session_id]  else 401
7. Update lastSeen at most once per 60 s (plain write; last-write-wins is fine for a timestamp)
```
- **No role cache [R]:** step 5 runs on every request so a demotion works on the next call. Cost: one PostgREST round trip (~tens of ms **[U: benchmark from `cmh`]**); acceptable for one active user.
- Signature verification is local for asymmetric keys; with a legacy symmetric key `getClaims` calls the Auth server every time **[V]**, so the project must use an **asymmetric signing key (ES256 recommended) [V]**.
- Implementation may use `supabase.auth.getClaims(jwt)` or `jose` `createRemoteJWKSet` + `jwtVerify`; either way the issuer, audience and algorithm list are pinned in our code **[R]**.
- Data endpoints (`api.mts`, `jobs.mts`, `pitch-draft`, `experts-import`, `push-subscribe`) and all console endpoints require `super_admin`. Only `GET /api/me` answers a plain `user` (with `{role:"user"}`, nothing else).

### 3f. Step-up, then Approve
```
Approve sheet (diff already shown)
  Option A (preferred, super_admin has TOTP): owner types the current 6-digit code
     Browser ──mfa.challengeAndVerify(factorId, code)──▶ Supabase ──▶ refreshed token: aal2, amr[0] = {totp, now}
  Option B (fallback, no TOTP enrolled): owner signs in again (password or Google)
     ──▶ new token, amr[0].timestamp = now (this is a NEW session_id; the browser uses it from here on)
Browser ──POST /api/auth/step-up {proposalId}  (Bearer)──▶ auth-stepup.mts  [Netlify rule 1, ~10/min/IP]
  checks 3e steps 1-6 (incl. getUser), kill switch, role super_admin;
  fresh-auth check:  A: aal == "aal2" and an amr entry method "totp" with timestamp ≥ now − 5 min
                     B: (no TOTP factor) an amr entry password/oauth with timestamp ≥ now − 5 min
                     super_admin WITH a verified TOTP factor must pass A (B is not accepted)   [R]
  strong-load proposals/<proposalId>: status pending
  mint token: 256-bit random, stored sessions/stepup/<hash(token)> {session_id, sub, proposalId,
              contentHash (from the stored proposal, never the client), exp: now + 5 min}   (onlyIfNew)
  ◀── {stepUpToken}
Browser ──POST /api/console/proposals/:id/approve {proposalId, contentHash, stepUpToken} (Bearer)──▶ console-proposals.mts
  3e steps 1-6, kill switch, body.proposalId == :id, consume step-up token (onlyIfMatch; must match
  session_id + sub + proposalId + contentHash, unexpired) ──▶ the rest of doc 06 §4 unchanged
```
- Not `supabase.auth.reauthenticate()`: its nonce is meant for `updateUser` (password change), not for our own endpoints **[U: check the JS reference for `reauthenticate`]**.
- Whether a repeated TOTP verify on an already-aal2 session writes a fresh `amr` totp timestamp is **[U]**: test it on the real project before building Option A; if it does not, Option A becomes "sign in again + TOTP".
- 5 failed step-ups in one session end that session (tombstone in Blobs) **[R]**, as before.

## 4. `profiles` table and RLS (in words; SQL lives in `supabase/migrations/`)

- **Table `public.profiles`:** `id uuid` primary key referencing `auth.users(id)` on delete cascade; `role text not null default 'user'` with `check (role in ('user','super_admin'))`; `created_at timestamptz default now()`. No email, name or other personal data **[R]** (the email already lives in `auth.users`).
- **Grants (project has auto-grant OFF, so the migration must grant explicitly):** revoke all on `profiles` from `anon` and `authenticated`; grant **select only** to `authenticated`. No insert, update or delete grants to either role, so `role` cannot be changed through the Data API even if a policy were added later **[R]**.
- **RLS:** enabled (auto-enable is ON; the migration also says `enable row level security` so it never depends on a setting) **[R]**. One policy: `SELECT` for `authenticated` using `(select auth.uid()) = id` (the `select` wrapper is Supabase's performance advice **[V]**). No INSERT, UPDATE or DELETE policies.
- **Trigger:** `after insert on auth.users` runs `private.handle_new_user()`, `security definer`, `set search_path = ''`, schema-qualified names, inserting `(new.id)` with the default role. Supabase advises an empty `search_path` and **not** placing `security definer` functions in an exposed schema **[V]**, so it lives in a non-exposed `private` schema **[R]** (Supabase's own example uses `public` **[V]**; we deviate on purpose). `execute` revoked from `public`, `anon`, `authenticated`.
- **Never** read roles from `user_metadata` / `raw_user_meta_data`: users can change it with `updateUser()` **[V]**. The trigger ignores metadata entirely.
- **Optional hardening [R]:** a restrictive policy requiring `aal2` once a user has a verified factor (Supabase pattern **[V]**). Not needed in v1 because the role check is in our Functions.
- Migration is applied by the owner (or Garnet with the owner) through the Supabase dashboard SQL editor or CLI, never by the app or an agent proposal. `supabase/**` is on the console deny list (doc 07 §5).

## 5. Role model

| Role | Gets | How |
|---|---|---|
| `user` (default) | Sign in, `/api/me`, the "No access yet" screen | Every new account, password or Google |
| `super_admin` | Everything: Today, stories, faculty, reporters, pitches, digests settings, Agents page, chat, step-up, Approve | Promoted **once by the owner** in the Supabase dashboard SQL editor: `update public.profiles set role = 'super_admin' where id = '<owner uuid>';` (the editor runs as a privileged role, so RLS does not block it **[U: confirm in dashboard]**) |

- Never promoted via the app, an API, a Function or an agent proposal **[R]**. There is no "make admin" button.
- Demotion is the same SQL with `'user'`; it takes effect on the next request (no role cache).
- Audit actor = `sub` (user UUID) + role, never the email **[R]**. Whether the commit trailer adds the UUID next to `Approved-by: owner` is for Topaz to decide in doc 06 **[R]**.
- Because only one person should ever be `super_admin`, the owner may later turn off public sign-ups in Supabase **[R; owner question]**.

## 6. Sessions (enforced in Functions)

| Rule | Where | Source of truth |
|---|---|---|
| **30 min idle** | `_lib/supabase-auth` step 4 | Blobs `sessions/<session_id>.lastSeen` (strong read), updated ≤ once per 60 s |
| **12 h absolute** | same | sign-in time = the **oldest** `amr` timestamp in the token (the first-factor sign-in) **[R]**; no `amr` → 401 (fail closed) **[R]** |
| Logout | `POST /api/auth/logout` in `auth-stepup.mts` writes `sessions/<session_id>.ended = true`; browser calls `signOut()` | tombstone kept until 12 h after `createdAt`, then pruned by the maintenance job |
| Step-up tokens | `sessions/stepup/<sha256(token)>` | single use, ≤ 5 min |

- When idle or absolute fails, the Function returns 401 `session_expired`; the browser calls `signOut()` and shows login. The refresh token alone cannot bring the session back because our Blobs record is keyed by `session_id` and stays expired **[R]**.
- **Token storage in the browser:** supabase-js keeps the session in `localStorage` by default **[U: confirm in the supabase-js `createClient` reference]**. This conflicts with the old rule "never in localStorage" (C3). **Open for Ruby (security-expert):** (a) keep localStorage + strict CSP (`script-src 'self'`, no inline or third-party scripts, `connect-src 'self' https://<ref>.supabase.co`), or (b) memory-only custom `storage` (safer against XSS, but every reload or new tab means signing in again). My lean: **(a)**, because the CSP already forbids every script source but our own and the access token lives ~10-15 min **[R]**.

## 7. Environment variables

| Variable | Secret? | Used by |
|---|---|---|
| `SUPABASE_URL` | No | Functions (JWKS, issuer pin, PostgREST, getUser) and the browser (build-time constant) |
| `SUPABASE_PUBLISHABLE_KEY` | No (RLS protects data) | same |
| `SESSION_SECRET` | Yes | job HMAC (`X-Job-Auth`, M1) and IP hashing (L3); **no longer CSRF** |
| `CONSOLE_ENABLED` | No | kill switch for chat, step-up, approve, reject (plus the instant Blobs flag) |
| ~~`APP_PASSWORD_HASH`~~ | — | **replaced 2026-12-13** by Supabase Auth |
| Supabase secret / service-role key | — | **never set** anywhere |

Google OAuth client ID and secret are entered **in the Supabase dashboard** (Auth → Providers → Google), not in Netlify **[U: confirm in the Google provider guide]**. Setup steps: `docs/how-to-set-up-supabase-auth.md`.

## 8. Rate limits

- **Netlify rule 1 → `auth-stepup.mts`** (`/api/auth/step-up`, `/api/auth/logout`), ~10/min/IP. If one rule on a multi-path function does not cover every path **[U]**, use a single `/api/auth` path with a strict `action` enum (`step-up | logout`).
- **Netlify rule 2 → `console-chat.mts`**, unchanged.
- **Log in, sign up, reset, refresh, MFA** are rate-limited by Supabase itself (§1) **[V]**; optional CAPTCHA (hCaptcha / Turnstile) **[U: plan availability]**.
- The old shared failed-login counter in Blobs is dropped for login (Supabase owns it); the **failed step-up counter per session** stays.

## 9. Emails

Supabase sends **confirmation and password-reset emails to the account holder**. This is the only exception to "the app emails only the owner" and it carries no pitch or app data **[owner to confirm]**. Built-in sending is 2/hour **[V]**; optional custom SMTP through Resend (counts against Resend's 3,000/month) **[R]**.

## 10. Failure modes

| Failure | Effect | Handling |
|---|---|---|
| **Supabase down or project paused** (Free: after 1 week idle **[V]**) | Nobody can sign in, refresh or pass the role check; every `/api/*` returns 401/503 (fail closed) | **Scheduled ingest, digests and the Sunday Wrap-up still run and email the owner**: they are triggered by cron and authenticated by HMAC, not by Supabase. The owner restores the project in the Supabase dashboard. Opening the app at least weekly keeps it awake **[R]**; a scheduled "keep-alive" ping is **[U: check Supabase terms before adding]** |
| JWKS fetch fails | Cannot verify → 401 | Cache JWKS in memory per function instance; never skip verification |
| PostgREST role read fails | Role unknown → 403 | Fail closed; UI says "Can't check your access right now" |
| **Google outage** | "Continue with Google" fails | **Password login still works**; the owner sets a password once via forgot-password so both work **[R]** |
| Built-in email limit (2/h) reached | Reset email delayed | Wait, or set up Resend SMTP |
| Trigger bug | Sign-ups fail "Database error saving new user" **[V]** | Test migration locally first; existing users unaffected |
| Owner loses TOTP device | Cannot pass Option A step-up | Recovery: owner unenrols the factor in the Supabase dashboard **[U: confirm dashboard action]**, then re-enrols |
| Token stolen (XSS) | Up to token lifetime of access as that user | Strict CSP; short tokens; step-up needs a fresh TOTP or sign-in; Approve also needs the step-up token |

## 11. Alternatives rejected

- **Keep the single-password login:** the owner asked for accounts, sign-up and Google.
- **Service-role key in Functions** to read roles: one leaked env var would bypass all RLS. The user's own token + RLS is enough for reading one row.
- **Role in a custom JWT claim (Auth hook):** saves one round trip but a demotion waits for token expiry, and it adds a Postgres hook. Not needed yet.
- **Role in `app_metadata`:** safe from users, but changes need the secret key or SQL on `auth.users`; a plain table is clearer.
- **Move app data into Supabase Postgres:** out of scope; Blobs stays (doc 05).
- **`@supabase/ssr` cookies:** the app is a static PWA with bearer calls to Functions; cookies would bring CSRF back.
- **Supabase time-boxed sessions:** Pro only **[V]**.

## 12. Sources (retrieved 2026-12-13)

- JWT fields: https://supabase.com/docs/guides/auth/jwt-fields
- Sessions (expiry, time-box Pro only): https://supabase.com/docs/guides/auth/sessions
- Signing keys / JWKS: https://supabase.com/docs/guides/auth/signing-keys
- `getClaims`: https://supabase.com/docs/reference/javascript/auth-getclaims
- Rate limits: https://supabase.com/docs/guides/auth/rate-limits
- MFA (aal, amr, enforcement): https://supabase.com/docs/guides/auth/auth-mfa
- Google login: https://supabase.com/docs/guides/auth/social-login/auth-google
- Redirect URLs: https://supabase.com/docs/guides/auth/redirect-urls
- RLS (user_metadata, `select auth.uid()`, security definer): https://supabase.com/docs/guides/database/postgres/row-level-security
- Managing user data (profiles + trigger): https://supabase.com/docs/guides/auth/managing-user-data
- Pricing (Free pausing, MAU): https://supabase.com/pricing

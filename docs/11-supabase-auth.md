# 11 · Accounts and sign-in: Supabase Auth

Evidence legend: **[V]** verified in Supabase docs (retrieved 2026-12-13, sources in §12), **[R]** recommendation, **[U]** unverified (how to check is given).

> **Owner decision (2026-12-13):** add Supabase Auth with email + password (sign up, log in, log out, forgot password) and **Continue with Google**. A `profiles` table holds each account's `role`. Only `super_admin` may use the app's data, the Agents page, console chat and Approve. Every Netlify Function checks the Supabase access token and the role on every request. Only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are used; the Supabase secret / service-role key is never set. **This replaces** the single-password login (`auth-login.mts`, `APP_PASSWORD_HASH`, the session cookie and the CSRF HMAC), which is recorded as *replaced 2026-12-13*.
>
> Design note by Onyx (software-architect). Updated 2026-12-13 (wave 3) for Ruby's rulings R1-R7: TOTP-only step-up, ES256 `node:crypto` verifier, fixed check order, not-before, owner-only email, strict CSP. Ruby (security-expert) reviews it before anything is built.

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
Browser ──signInWithPassword(email, password)──▶ Supabase Auth (its own rate limits: /token 150 per 5 min per IP; no CAPTCHA in v1)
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

Order fixed by Ruby (R3, 2026-12-13). Every step fails closed with a generic error. Before step 9 the only Blobs writes are creating the session record (step 4) and the `ended` tombstone; `lastSeen` is written only in step 9.
```
1. State-changing method?  Sec-Fetch-Site must be same-origin (or, if absent, Origin == production URL)  else 403
2. Authorization: Bearer <jwt> present                                                                   else 401
3. Verify the JWT locally with node:crypto against the JWKS (<SUPABASE_URL>/auth/v1/.well-known/jwks.json):
   header alg == "ES256" ONLY (no RS256, no HS256, no "none"); kid present and found in the JWKS
   (unknown kid → refetch JWKS once, rate-limited, then refuse); key kty EC / crv P-256;
   ES256 signature (ieee-p1363); iss == SUPABASE_URL + "/auth/v1"; aud == "authenticated";
   exp > now with NO grace / clock skew; role == "authenticated"; sub and session_id are UUIDs;
   is_anonymous != true; amr present. Any error, missing claim or JWKS fetch failure                  else 401
4. Blobs (strong reads) sessions/<session_id> and auth/not-before:
   absent → create {sub, firstSeen: now} with onlyIfNew (no lastSeen yet); record.sub != sub → refuse;
   ended?  not-before > firstSeen OR not-before > amr sign-in time?
   idle: now − (lastSeen ?? firstSeen) > 30 min?  absolute: now − min(amr sign-in, firstSeen) > 12 h?
   any yes → write ended (never revived)                                                     else 401 "session_expired"
5. role = GET <SUPABASE_URL>/rest/v1/profiles?select=role&id=eq.<sub>
          headers: apikey: <publishable key>, Authorization: Bearer <jwt>   (RLS: own row only, no cache)
   no row / error → no access; endpoint needs super_admin and role != super_admin               else 403
6. role == super_admin → token aal must be "aal2" (only GET /api/me answers aal1, with needsTotp:true)  else 403
7. High-risk endpoints (console chat, step-up, approve, reject, logout): supabase.auth.getUser(jwt)
   to catch a signed-out session or deleted user (403 session_not_found / user_not_found)       else 401
8. Endpoint-specific checks (kill switch, body checks, ...)
9. Only now: write lastSeen = now (at most once per 60 s; plain write, last-write-wins is fine for a timestamp)
```
- **Verifier [R]:** our own small ES256 verifier on `node:crypto` (`createPublicKey({key: jwk, format: "jwk"})`, `verify("sha256", …, {key, dsaEncoding: "ieee-p1363"}, sig)`), JWKS cached in memory per function instance (≤ 10 min). **No `getClaims()` in Functions** and no `jose` dependency: one less package to trust, and the algorithm, issuer and audience pins live in our code. Reference and tests: `knowledge/supabase-auth-engineer/examples/verify-supabase-jwt.mjs` (+ `.test.mjs`). (Earlier drafts allowed `getClaims` or `jose`; withdrawn 2026-12-13 per R3.)
- **Signing key:** the project must use an **ES256 asymmetric signing key** (§1a). With only the legacy HS256 secret the JWKS is empty and step 3 refuses every token; HS256 is never accepted.
- **No role cache [R]:** step 5 runs on every request so a demotion works on the next call. Cost: one PostgREST round trip (~tens of ms **[U: benchmark from `cmh`]**); acceptable for one active user.
- **`lastSeen` only after every check passes (R3):** a refused request never extends the idle window.
- Data endpoints (`api.mts`, `jobs.mts`, `pitch-draft`, `experts-import`, `push-subscribe`) and all console endpoints require `super_admin` at `aal2`. Only `GET /api/me` answers a plain `user` (`{role:"user"}`) or an `aal1` `super_admin` (`{role:"super_admin", needsTotp:true}`), nothing else.
- `POST /api/auth/logout` runs steps 1-4 and 7 but **not** 5-6 (any signed-in person may end their own session); see §6.

### 3f. Step-up, then Approve

**TOTP only (Ruby R1, 2026-12-13).** The fresh-sign-in fallback (old option B) is **withdrawn**: Google documents no `prompt=login` value, so a Google re-sign-in cannot be forced to be fresh, and a stolen password alone must never approve. **No TOTP factor → Approve stays off.**
```
Approve sheet (diff already shown)
  owner types the current 6-digit code
     Browser ──mfa.challengeAndVerify(factorId, code)──▶ Supabase ──▶ refreshed token: aal2, newest amr = {totp, now}
Browser ──POST /api/auth/step-up {proposalId}  (Bearer)──▶ auth-stepup.mts  [Netlify rule 1, ~10/min/IP]
  3e steps 1-7 (incl. aal2 and getUser), kill switch;
  fresh-auth check: aal == "aal2" AND an amr entry method "totp" with timestamp ≥ now − 5 min   else 403 "stale_totp" (counts as a failed step-up; Ruby L2 build item, 2026-12-13: the token is valid, the proof is old, so 403 not 401)
  strong-load proposals/<proposalId>: status pending
  mint token: 256-bit random, stored sessions/stepup/<sha256(token)> {session_id, sub, proposalId,
              contentHash (from the stored proposal, never the client), exp: now + 5 min}   (onlyIfNew)
  ◀── {stepUpToken}
Browser ──POST /api/console/proposals/:id/approve {proposalId, contentHash, stepUpToken} (Bearer)──▶ console-proposals.mts
  3e steps 1-7, kill switch, body.proposalId == :id, consume step-up token (onlyIfMatch; must match
  session_id + sub + proposalId + contentHash, unexpired) ──▶ the rest of doc 06 §4 unchanged
```
- **TOTP is required for `super_admin`.** The owner enrols TOTP **before** running the promotion SQL (§5); every `super_admin` request needs `aal2` (3e step 6). If the owner has no verified factor, the Approve button is off with "Set up two-step sign-in to approve" **[R]**.
- **[U] TOTP re-verify and `amr`:** whether a second `challengeAndVerify` on a session that is already `aal2` writes a new `amr` totp timestamp is unverified. Test on the real project before building. If it does not, the Approve sheet tells the owner to sign out, sign in again and enter the code (a new session with a fresh totp entry); the server rule above does not change.
- Not `supabase.auth.reauthenticate()`: its nonce is meant for `updateUser` (password change), not for our own endpoints **[U: check the JS reference for `reauthenticate`]**.
- **5 failed step-ups in one session end that session** (`ended` tombstone in Blobs, never revived) **[R]**.

## 4. `profiles` table and RLS (in words; SQL in `supabase/migrations/20261213000000_profiles.sql`)

The migration file is written by Garnet (supabase-auth-engineer) from `knowledge/supabase-auth-engineer/examples/profiles-rls.sql` and reviewed by Ruby and Quartz (R4). It has a header (purpose, run once in the SQL Editor, reviewers and date) and its body runs inside `begin; … commit;`. The **promotion SQL is not in the file** (§5).


- **Table `public.profiles`:** `id uuid` primary key referencing `auth.users(id)` on delete cascade; `role text not null default 'user'` with `check (role in ('user','super_admin'))`; `created_at timestamptz default now()`. No email, name or other personal data **[R]** (the email already lives in `auth.users`).
- **Grants (project has auto-grant OFF, so the migration must grant explicitly):** revoke all on `profiles` from `anon` and `authenticated`; grant **select only** to `authenticated`. No insert, update or delete grants to either role, so `role` cannot be changed through the Data API even if a policy were added later **[R]**.
- **RLS:** enabled (auto-enable is ON; the migration also says `enable row level security` so it never depends on a setting) **[R]**. One policy: `SELECT` for `authenticated` using `(select auth.uid()) = id` (the `select` wrapper is Supabase's performance advice **[V]**). No INSERT, UPDATE or DELETE policies.
- **At most one `super_admin` (R4):** `create unique index profiles_one_super_admin on public.profiles (role) where role = 'super_admin';` A second promotion fails instead of silently creating a second admin **[R]**.
- **Trigger:** `after insert on auth.users` runs `private.handle_new_user()`, `security definer`, `set search_path = ''`, schema-qualified names, inserting `(new.id)` with the default role. Supabase advises an empty `search_path` and **not** placing `security definer` functions in an exposed schema **[V]**, so it lives in a non-exposed `private` schema **[R]** (Supabase's own example uses `public` **[V]**; we deviate on purpose). `execute` revoked from `public`, `anon`, `authenticated`.
- **Never** read roles from `user_metadata` / `raw_user_meta_data`: users can change it with `updateUser()` **[V]**. The trigger ignores metadata entirely.
- **Optional hardening [R]:** a restrictive policy requiring `aal2` once a user has a verified factor (Supabase pattern **[V]**). Not needed in v1 because our Functions already require `aal2` for `super_admin` (§3e step 6).
- **Post-run checks (R4):** Security Advisor shows nothing for `profiles`; a test sign-up creates a `user` row. Whether the trigger in the `private` schema runs correctly under Supabase's auth role is **[U]** until seen live.
- Migration is applied by the owner (or Garnet with the owner) through the Supabase dashboard SQL editor or CLI, never by the app or an agent proposal. `supabase/**` is on the console deny list (doc 07 §5).

## 5. Role model

| Role | Gets | How |
|---|---|---|
| `user` (default) | Sign in, `/api/me`, the "No access yet" screen | Every new account, password or Google |
| `super_admin` | Everything: Today, stories, faculty, reporters, pitches, digests settings, Agents page, chat, step-up, Approve Promoted **once by the owner** in the Supabase dashboard SQL editor, **after enrolling TOTP**: `update public.profiles set role = 'super_admin' where id = '<owner uuid>' returning id, role;` expect exactly 1 row (how-to Step 8; the editor runs as a privileged role, so RLS does not block it **[U: confirm in dashboard]**) |

- Never promoted via the app, an API, a Function or an agent proposal **[R]**. There is no "make admin" button.
- Demotion is the same SQL with `'user'`; it takes effect on the next request (no role cache).
- Audit actor = `sub` (user UUID) + role, never the email **[R]**. Whether the commit trailer adds the UUID next to `Approved-by: owner` is for Topaz to decide in doc 06 **[R]**.
- **Order is fixed (R1):** sign up → enrol TOTP → promotion SQL → turn sign-ups off. A `super_admin` without a verified TOTP factor cannot pass §3e step 6, so sees no data and cannot Approve.
- Only one `super_admin` can exist (unique index, §4).

## 6. Sessions (enforced in Functions)

| Rule | Where | Source of truth |
|---|---|---|
| Session record | `_lib/supabase-auth` step 4 | Blobs `sessions/<session_id>` = `{sub, firstSeen, lastSeen?, ended?, failedStepUps}` (strong read), created with `onlyIfNew` |
| **30 min idle** | step 4 | `now − (lastSeen ?? firstSeen) > 30 min`. `lastSeen` is written **only after every check passes** (§3e step 9), ≤ once per 60 s |
| **12 h absolute** | step 4 | from the **earlier** of the oldest primary sign-in `amr` timestamp (`password`, `oauth`) and `firstSeen` (R5); no sign-in `amr` entry → 401 (fail closed) |
| **Not-before (sign out everyone)** | step 4 | Blobs `auth/not-before` (strong read). A session is refused if **either** its `firstSeen` **or** its `amr` sign-in time is earlier than it (R5) |
| **Ended** | step 4 | `ended` is a tombstone: idle, absolute, not-before, logout and 5 failed step-ups all set it, and it is **never revived** (a new sign-in gets a new `session_id`) |
| Logout | `POST /api/auth/logout` in `auth-stepup.mts` (§3e steps 1-4 and 7, incl. `getUser`) writes `ended`; the browser then calls `signOut({scope: "global"})` (R2) | tombstone kept until 12 h after `firstSeen`, then pruned by the maintenance job |
| Step-up tokens | `sessions/stepup/<sha256(token)>` | single use, ≤ 5 min |

- **`auth-stepup.mts` has two paths**, not one: `POST /api/auth/step-up` (§3f) and `POST /api/auth/logout`. Logout is not blocked by the kill switch and needs no role, so anyone signed in can end their own session.
- **Sign out everyone (R5):** `POST /api/auth/logout {everywhere: true}` from a `super_admin` at `aal2` (full §3e checks) also writes `auth/not-before = now`; only a `super_admin` can set it **[R]**. The browser's `signOut({scope: "global"})` ends the Supabase sessions too. No ad-hoc SQL against the `auth` schema.
- When ended, idle, absolute or not-before fails, the Function returns 401 `session_expired`; the browser calls `signOut()` and shows login. The refresh token alone cannot bring the session back because our Blobs record is keyed by `session_id` and stays expired **[R]**.
- **Token storage in the browser (decided by Ruby, R2, 2026-12-13):** supabase-js default `localStorage` plus this exact CSP: `default-src 'self'; script-src 'self'; connect-src 'self' https://<ref>.supabase.co; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`. No inline, third-party or CDN scripts; lockfile-pinned dependencies; model and news text rendered with `textContent` only; Log out uses global scope. Memory-only storage was rejected (every reload would mean signing in again).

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

- **Netlify rule 1 → `auth-stepup.mts`** (`POST /api/auth/step-up`, `POST /api/auth/logout`), ~10/min/IP. If one rule on a multi-path function does not cover every path **[U]**, use a single `/api/auth` path with a strict `action` enum (`step-up | logout`).
- **Netlify rule 2 → `console-chat.mts`**, unchanged.
- **Log in, sign up, reset, refresh, MFA** are rate-limited by Supabase itself **[V]**: `/token` 150 per 5 min per IP; `/signup` and `/recover` 30 per 5 min per IP; MFA verify 15 per min per IP (not configurable) (§1). No CAPTCHA in v1: its script would break `script-src 'self'` (R2), and sign-ups are off after promotion.
- The old shared failed-login counter in Blobs is dropped for login (Supabase owns it); the **failed step-up counter per session** stays.

## 9. Emails

**Owner-only (Ruby R6, 2026-12-13).**
- Supabase's **built-in email** sends confirm and reset emails: **2 per hour**, and it **delivers only to members of the Supabase project team** **[V]**, which here is the owner. So no account email ever reaches anyone but the owner, and "the app emails only the owner" holds without an exception.
- **No custom SMTP** (Resend SMTP was optional in the first draft; withdrawn): it would let Supabase email anyone and would put another secret in Supabase.
- **Sign-ups are turned off** in Supabase right after the owner is promoted (§5). The sign-up screen stays and shows a friendly "Sign-ups are closed" message.
- **Google Auth Platform → Audience stays in Testing** with the owner as the **only test user**, so no one else can complete Continue with Google **[V: Testing limits sign-in to listed test users]**. Testing-mode refresh-token expiry does not matter here, because Supabase issues its own session after the Google step **[U: confirm]**.

## 10. Failure modes

| Failure | Effect | Handling |
|---|---|---|
| **Supabase down or project paused** (Free: after 1 week idle **[V]**) | Nobody can sign in, refresh or pass the role check; every `/api/*` returns 401/503 (fail closed) | **Scheduled ingest, digests and the Sunday Wrap-up still run and email the owner**: they are triggered by cron and authenticated by HMAC, not by Supabase. The owner restores the project in the Supabase dashboard. Opening the app at least weekly keeps it awake **[R]**; a scheduled "keep-alive" ping is **[U: check Supabase terms before adding]** |
| JWKS fetch fails | Cannot verify → 401 | Cache JWKS in memory per function instance; never skip verification |
| PostgREST role read fails | Role unknown → 403 | Fail closed; UI says "Can't check your access right now" |
| **Google outage** | "Continue with Google" fails | **Password login still works**; the owner sets a password once via forgot-password so both work **[R]** |
| Built-in email limit (2/h) reached | Reset email delayed | Wait an hour (no custom SMTP, §9) |
| Signing keys not switched to ES256 (JWKS empty) | Every token refused → nobody gets past `/api/me` | Owner prerequisite §1a; the how-to checks the JWKS URL returns one ES256 key before go-live |
| A second account promoted by mistake | Promotion SQL fails on the unique index | Intended; demote first if the owner really changes accounts |
| Trigger bug | Sign-ups fail "Database error saving new user" **[V]** | Test migration locally first; existing users unaffected |
| Owner loses TOTP device | Cannot reach aal2 → no data, no step-up, no Approve | Recovery: owner unenrols the factor in the Supabase dashboard **[U: confirm dashboard action]**, then re-enrols; scheduled digests keep arriving meanwhile |
| Token stolen (XSS) | Up to token lifetime of access as that user | Strict CSP (§6); short tokens; data needs aal2; step-up needs a fresh TOTP (a password or Google session alone is not enough); Approve also needs the step-up token |

## 11. Alternatives rejected

- **Keep the single-password login:** the owner asked for accounts, sign-up and Google.
- **Service-role key in Functions** to read roles: one leaked env var would bypass all RLS. The user's own token + RLS is enough for reading one row.
- **Role in a custom JWT claim (Auth hook):** saves one round trip but a demotion waits for token expiry, and it adds a Postgres hook. Not needed yet.
- **Role in `app_metadata`:** safe from users, but changes need the secret key or SQL on `auth.users`; a plain table is clearer.
- **Move app data into Supabase Postgres:** out of scope; Blobs stays (doc 05).
- **`@supabase/ssr` cookies:** the app is a static PWA with bearer calls to Functions; cookies would bring CSRF back.
- **Supabase time-boxed sessions:** Pro only **[V]**.
- **Fresh sign-in as a step-up fallback (old option B):** withdrawn (R1). Google cannot force a re-login through Supabase, and a stolen password alone must never approve.
- **`getClaims()` or `jose` in Functions:** replaced by our pinned `node:crypto` ES256 verifier (R3); `getClaims` falls back to a network call for symmetric keys, and we want the algorithm, issuer and audience pins visible in our own code.
- **RS256 or HS256 support:** not needed; accepting more algorithms only widens the attack surface (R3).
- **Custom SMTP (Resend):** withdrawn (R6); built-in email reaching only the team is the safer limit for an owner-only app.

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

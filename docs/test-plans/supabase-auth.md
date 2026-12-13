# Test plan: Supabase Auth, roles and step-up

Written 2026-12-13 by Quartz (qa-engineer) for the owner-approved Supabase Auth change (brief: scratchpad `supabase-plan.md`; design doc `docs/11-supabase-auth.md`, written in parallel). There is no app code yet: this plan is the definition of done for the build. It replaces the password, session-cookie and CSRF-HMAC rows of `docs/test-plans/console-approve-security.md` (that plan now points here). Evidence tags: **[V]** verified, **[R]** recommendation, **[U]** unverified.

**Status column:** **B** = build backlog (test not written yet; nothing here counts as passing until it is written and green). **E** would mean a runnable test exists today; there is none.

**Owner column:** **unit** = Node `node:test` with injected `fetchImpl`, fake Blobs and a fake clock, run in CI. **browser** = Playwright (WebKit iPhone profile, Chromium Pixel profile, `--trace off`) with mocked Supabase and mocked `/api/*`. **manual** = a person with real devices or the real Supabase project, result recorded with a date in the Manual section. Rows marked "unit (local DB)" run against a throwaway local Postgres, never the hosted project **[U: pgTAP via `supabase test db` needs Docker; confirm it is available in CI, else use a plain Postgres container with an `auth` schema stub]**.

## Ground rules

- **No live vendors in automated tests.** Supabase is mocked: unit tests build JWTs with a test key pair (library such as `jose`) and serve a fake JWKS through the injected `fetchImpl`; browser tests mock `https://<ref>.supabase.co/auth/v1/**` and `/api/*` with `page.route`, registered before `page.goto` (knowledge/qa-engineer/docs/playwright-mock-apis.md). The real project is touched only in the Manual section, with throwaway test accounts.
- **Never the secret key.** Tests use only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` fixtures (fake values). A test that needs the secret/service-role key is a bug in the design (see MAN-8).
- **Fail closed.** Every "cannot verify" case (Supabase unreachable, JWKS fetch fails, profile row missing, Blobs unavailable) must end in a refusal, never in an allow.
- **Fixture hygiene:** fake keys and passwords are test-only strings; logs and audit never contain a token, email, password or request body (LOG-1).
- **Fake clock** for every time rule (token `exp`, `amr` timestamps, idle, absolute, step-up TTL).
- **Browser profiles:** WebKit iPhone and Chromium Pixel (newest device names the installed Playwright ships **[U: `Object.keys(devices)`]**), light and dark, once with `reducedMotion: 'reduce'`; Desktop Chrome is a smoke run only. Use the preinstalled browser; never `playwright install`.
- **Coverage guard:** one unit test (ROLE-G) lists `netlify/functions/*.mts` and fails if any file is not in the role-gate table below. A new function cannot ship ungated by accident.

## 1. Database: profiles table, RLS, GRANTs (unit, local DB)

Technique: in a transaction, `set local role authenticated` (or `anon`), then `select set_config('request.jwt.claims', '{"sub":"<uuid>","role":"authenticated"}', true)`; assert on results or on the SQLSTATE. Check the migration under `supabase/migrations/` itself, not a hand-copied schema.

| ID | Check | Pass if | Fail if | Status | Owner |
|---|---|---|---|---|---|
| RLS-1 | `profiles` has RLS enabled | `pg_class.relrowsecurity = true` | false (auto-enable RLS is ON in the project, but the migration must not rely on it) | B | unit (local DB) |
| RLS-2 | User A runs `select * from profiles` | exactly 1 row, A's own | any other row visible | B | unit (local DB) |
| RLS-3 | User A selects `where id = <B>` | 0 rows | B's row returned | B | unit (local DB) |
| RLS-4 | `super_admin` runs `select * from profiles` | still only their own row (no admin read-all policy) | other rows visible | B | unit (local DB) |
| RLS-5 | A runs `update profiles set role = 'super_admin' where id = A` | error `42501` (permission denied, column privilege revoked); row unchanged | success, or silent 0-row update that hides a policy gap (error is the required result) | B | unit (local DB) |
| RLS-6 | A updates B's role; A updates `id`; A updates every other column | refused or 0 rows; nothing changes. If the design allows a display-name column, only that column is updatable and only on own row | any change to `role`, `id` or another person's row | B | unit (local DB) |
| RLS-7 | `authenticated` runs `insert into profiles` (own id, role `user`; and role `super_admin`) | permission denied | any row created by a client | B | unit (local DB) |
| RLS-8 | `authenticated` runs `delete from profiles` (own row, other row) | permission denied | row deleted | B | unit (local DB) |
| RLS-9 | `anon` runs select, insert, update, delete | all permission denied (no GRANT) | any rows or success | B | unit (local DB) |
| RLS-10 | Explicit GRANTs (auto-grant to new tables is OFF in this project) | `has_table_privilege('authenticated','public.profiles','select')` true; `anon` select false; table-level insert/update/delete false for both; `has_column_privilege('authenticated','public.profiles','role','update')` false; migration contains the GRANT statements, not just policies | a privilege exists that is not listed in the migration; or the migration relies on dashboard defaults | B | unit (local DB) |
| RLS-11 | Control: a throw-away table created in the test with RLS on but **no** GRANT | `authenticated` select fails with permission denied | readable (would mean auto-grant is on in the test DB, so RLS-10 proves nothing) | B | unit (local DB) |
| RLS-12 | Policy list for `profiles` | exactly one policy, SELECT, USING `(select auth.uid()) = id`; no INSERT, UPDATE or DELETE policy; no policy for `anon` | any extra policy, or `auth.uid()` used without the `select` wrapper | B | unit (local DB) |
| RLS-13 | `check (role in ('user','super_admin'))` and default `'user'` | inserting role `admin`, `''`, NULL as the table owner fails; omitting role yields `user` | other values stored | B | unit (local DB) |
| TRG-1 | Sign-up trigger on `auth.users` | new user gets one `profiles` row with role `user` | no row (then ROLE-12 must still fail closed) or role not `user` | B | unit (local DB) |
| TRG-2 | Sign-up with `raw_user_meta_data = {"role":"super_admin"}` and `raw_app_meta_data` likewise | profile role is `user` | role copied from metadata | B | unit (local DB) |
| TRG-3 | Trigger function attributes | `security definer`, fixed `search_path` in `proconfig`, `execute` revoked from `public`, `anon`, `authenticated` (a client cannot call it as RPC) | any missing | B | unit (local DB) |
| TRG-4 | Delete a user in `auth.users` | profile removed (cascade) **[U: confirm the FK action chosen]** | orphan profile that a re-created id could inherit | B | unit (local DB) |
| RLS-14 | Same RLS-5, RLS-7, RLS-8 through PostgREST with a real user token on the **real project** | 401/403 each; role unchanged afterwards | any success | B | manual (MAN-6) |

## 2. Token verification helper (`_lib/supabase-auth`)

All unit. Test key pair and fake JWKS; `iss = <SUPABASE_URL>/auth/v1`, `aud = authenticated`. Each failure returns **401** with a generic body, no stack, and the function body (Claude, GitHub, Blobs writes) is never reached.

| ID | Case | Pass if | Fail if | Status | Owner |
|---|---|---|---|---|---|
| TOK-1 | Valid token | accepted, claims returned (`sub`, `role` claim ignored for app roles, `aal`, `amr`, `session_id`) | rejected | B | unit |
| TOK-2 | `exp` one second in the past; `exp` equal to now; `exp` in the future | past and equal rejected; future accepted (fake clock) | expired token accepted; any clock-skew leeway above the documented value **[U: choose 0 to 30 s and record it]** | B | unit |
| TOK-3 | `nbf` in the future; missing `exp`; missing `sub` | rejected | accepted | B | unit |
| TOK-4 | Wrong `iss` (other project, other host, trailing-slash variant, `http://`) | rejected | accepted | B | unit |
| TOK-5 | Wrong `aud` (`anon`, `service_role`, missing, array containing `authenticated` plus another) | rejected except exact `authenticated` **[U: confirm array handling]** | accepted | B | unit |
| TOK-6 | `alg: none` | rejected | accepted | B | unit |
| TOK-7 | Algorithm swap: HS256 token signed using the public key bytes as the HMAC secret | rejected (algorithm list is fixed to the algorithms the project's signing key uses, ES256/RS256 **[U: confirm]**) | accepted | B | unit |
| TOK-8 | Unknown `kid` | one JWKS refresh attempt at most, then rejected; no refresh storm (N bad tokens cause ≤ 1 fetch per cool-down) | accepted, or one JWKS fetch per request | B | unit |
| TOK-9 | JWKS endpoint down or returns HTML/200 or empty keys | rejected (fail closed); cached good keys keep working for the cache lifetime | accepted without verification | B | unit |
| TOK-10 | Missing `Authorization` header; `Authorization: Basic …`; `Bearer` with empty value; two `Authorization` values; token in query string or cookie | all 401; query-string and cookie tokens ignored | any accepted | B | unit |
| TOK-11 | Tampered signature (flip one byte); tampered payload (role/sub edited, signature kept); truncated token; token with extra segment | rejected | accepted | B | unit |
| TOK-12 | Key signed by an attacker key that is **not** in the JWKS but whose `kid` matches a real one | rejected | accepted | B | unit |
| TOK-13 | Anon key (publishable key or legacy anon JWT) sent as the bearer | rejected (not a user token) | treated as a user | B | unit |
| TOK-14 | Error responses and logs for TOK-2 to TOK-13 | same status and same generic body for every cause; log has a reason code only, never the token | cause leaked to the client, token logged | B | unit |

## 3. Role gate on every function

`ROLE-n` below are one test each, run for three callers: **none** (no token), **user** (valid token, profile role `user`), **super_admin** (valid token, profile role `super_admin`). Profile role is read from `profiles` through PostgREST with the publishable key plus the caller's own bearer token (RLS applies), on **every request**; the fake serves it. "Gate passes" means the request reaches the handler (business rules are tested in the other plan).

| ID | Endpoint (function) | none | user | super_admin | Status | Owner |
|---|---|---|---|---|---|---|
| ROLE-1 | `GET /api/me` (name **[U]**; returns only the caller's own role so a `user` sees "no access yet") | 401 | 200, role only, no other data | 200 | B | unit |
| ROLE-2 | Data reads in `api.mts`: stories, reporters, experts, alerts, digests, inbox | 401 | 403 | 200 | B | unit |
| ROLE-3 | `pitch-draft.mts` (POST) and `jobs.mts` (GET `/api/jobs/:id`) | 401 | 403 | 200 | B | unit |
| ROLE-4 | `experts-import.mts` (POST upload), `experts-enrich.mts` | 401 | 403 | 200 | B | unit |
| ROLE-5 | `push-subscribe.mts` (save, delete) | 401 | 403 | 200 | B | unit |
| ROLE-6 | `console-agents.mts` | 401 | 403 | 200 | B | unit |
| ROLE-7 | `console-chat.mts` (POST, SSE) | 401 | 403, no Claude call, no stream opened | 200 | B | unit |
| ROLE-8 | `console-proposals.mts` list and read one | 401 | 403 | 200 | B | unit |
| ROLE-9 | `console-proposals.mts` reject | 401 | 403 | 200 | B | unit |
| ROLE-10 | `console-proposals.mts` approve | 401 | 403, no GitHub call, no step-up token consumed, no slot reserved | 200 gate passes only with a valid step-up token (STEP rows) | B | unit |
| ROLE-11 | `auth-stepup.mts` (mint a step-up token) | 401 | 403, no token minted | 200 gate passes only with fresh credentials (STEP rows) | B | unit |
| ROLE-12 | Edge profiles: row missing; role value `admin` or empty; role NULL; PostgREST returns 5xx/timeout; PostgREST returns `[]` for the caller | n/a | n/a | **all refused** (403 for unknown role, 503 for upstream failure); never an allow | B | unit |
| ROLE-13 | Role is read per request: caller is `super_admin`, profile is changed to `user`, next request with the **same** token | n/a | n/a | 403 immediately (no role cached in the token or in memory across requests) | B | unit |
| ROLE-14 | Token claims `app_metadata.role` / `user_metadata.role` = `super_admin` on a profile role `user` | n/a | 403 | n/a | B | unit |
| ROLE-15 | Background functions (`ingest-job`, `bylines-job`, `weekly-wrap` job, pitch-draft background half) | refused without the job HMAC | refused even with a valid user token | refused even with a valid super_admin token (user tokens are not job credentials) | B | unit |
| ROLE-16 | Scheduled functions (`ingest-schedule`, `alert-digest`) | no HTTP route: config has no `path`; direct request to a guessed `/api/…` or `/.netlify/functions/…` URL is refused or 404 | same | same | B | unit |
| ROLE-17 | Retired routes `/api/auth/login`, `/api/auth/logout` and `auth-login.mts` | 404 for every caller; file absent | 404 | 404 | B | unit |
| ROLE-18 | Public routes: `/`, `/auth/callback`, static assets, manifest, `sw.js` | 200 | 200 | 200 and **no data**: none of these responses contains story, expert, reporter or proposal content | B | unit |
| ROLE-19 | Methods: wrong method on each gated endpoint (PUT, DELETE, OPTIONS, HEAD) | 401 before method handling | 403 | 405 | B | unit |
| ROLE-20 | Order of checks: for a `user` caller, send an oversized or malformed body to ROLE-2 to ROLE-10 | n/a | 403 (role refusal comes before body parsing, Claude, GitHub, Blobs) | n/a | B | unit |
| ROLE-G | Coverage guard: every `netlify/functions/*.mts` is listed above, and every HTTP handler calls the shared helper | list matches the directory exactly | a function file is missing from the table | B | unit |
| ROLE-21 | Console off (`CONSOLE_ENABLED=false`) | 401 | 403 | 503 for console routes; app routes unaffected | B | unit |

## 4. Step-up before Approve

New `auth-stepup.mts` mints the single-use token (≥ 256 bits, ≤ 5 min) bound to `{sessionId, proposalId, contentHash}`; hash and proposal come from the **stored** proposal. Design A (preferred): TOTP two-step login required for `super_admin`, `amr` shows `totp` within 5 min and `aal` is `aal2`. Design B (fallback): fresh sign-in within 5 min. Run every row against the design chosen **[U: Ruby/Garnet decide A or B; if A, B-only rows are skipped, and vice versa]**. The token-binding tests from the old S-1 still apply.

| ID | Case | Pass if | Fail if | Status | Owner |
|---|---|---|---|---|---|
| STEP-1 | Fresh credentials: A: `amr` totp 1 min old, `aal2`; B: password sign-in 1 min old | token minted; stored hash used | refused | B | unit |
| STEP-2 | Stale `amr`: totp (A) or password (B) timestamp 5 min + 1 s old; exactly 5 min; 4 min 59 s | 5:01 refused, 5:00 per the documented boundary, 4:59 allowed (fake clock) | stale credentials mint a token | B | unit |
| STEP-3 | Token has `aal1` only (A): password login, no TOTP step | refused with a "second step needed" message; no token | token minted | B | unit |
| STEP-4 | `amr` lists totp but `aal` claim is `aal1`, or `aal2` with an old totp entry | refused | accepted | B | unit |
| STEP-5 | Session created by Google sign-in (`amr` oauth) | A: refused unless TOTP done in this session; B: refused unless a fresh password sign-in (decide and record whether Google users can approve) | oauth login alone mints a token | B | unit |
| STEP-6 | `user` role asks for a step-up token | 403 (ROLE-11); no token | token minted | B | unit |
| STEP-7 | Reuse: approve with a token a second time (also after a refusal) | second use refused (consumed with `onlyIfMatch`); one PUT at most | token works twice | B | unit |
| STEP-8 | Token used after 5 min + 1 s | refused | accepted | B | unit |
| STEP-9 | Wrong proposal: token minted for P1 used on P2; `body.proposalId` ≠ URL id | refused; no lock; no PUT | accepted | B | unit |
| STEP-10 | Wrong content: proposal content changed after minting (hash differs); browser sends another `contentHash` at step-up | refused; token's hash is the stored one | accepted | B | unit |
| STEP-11 | Wrong session: token minted in session S1 used with the token of session S2 (same user, other `session_id`) | refused | accepted | B | unit |
| STEP-12 | Other user: token minted for super_admin X used by super_admin Y | refused | accepted | B | unit |
| STEP-13 | Step-up for a non-pending proposal (committing, committed, rejected, stale, refused, expired) | refused; no token (old C6-23) | token minted | B | unit |
| STEP-14 | Approve body carries a password, TOTP code, access token or refresh token | rejected or ignored; field never stored or logged; inspect the browser request: only `{proposalId, contentHash, stepUpToken}` | secret in the body is accepted or logged | B | unit |
| STEP-15 | Step-up and approve call `getUser()` (REV rows) | spy shows exactly one `getUser` per step-up and per approve | skipped | B | unit |
| STEP-16 | Brute force: N wrong TOTP codes or wrong passwords at step-up | limited by Supabase and by Netlify rule 1 on `auth-stepup.mts` (~10/min/IP); in-app: after 5 failures the step-up session is refused for a cool-down **[U: choose and record]**; generic error text each time | unlimited attempts | B | unit |
| STEP-17 | Rate-limit rule 1 sits on `auth-stepup.mts`, rule 2 on `console-chat.mts`; `netlify.toml` has exactly 2 rules | config parse matches; no rule on approve | third rule or rule on a removed `auth-login.mts` path | B | unit |
| STEP-18 | Kill switch on: step-up | 503 "Agent Console is turned off"; no token | token minted | B | unit |
| STEP-19 | Audit for each step-up outcome | actor = user UUID + role (never email); outcome, proposal id, content hash; no token or code | PII or secrets in the entry | B | unit |

## 5. Idle and absolute limits (enforced in Functions)

Supabase time-box and inactivity limits are paid-only **[U]**, so Functions enforce 30 min idle and 12 h absolute. Idle: Blobs `sessions/<session_id>.lastSeen` updated on **every authenticated request** (including chat). Absolute: sign-in time derived from `amr`.

| ID | Case | Pass if | Fail if | Status | Owner |
|---|---|---|---|---|---|
| LIM-1 | Idle 29 min 59 s then request | accepted; `lastSeen` updated | refused | B | unit |
| LIM-2 | Idle 30 min 01 s with a still-valid access token | 401 "session expired"; the check uses Blobs, not the token `exp` | token validity overrides the idle rule | B | unit |
| LIM-3 | Idle clock reset by console chat: idle 29 min, chat, 29 min, approve | still valid; control: 31 min of silence then 401 | chat does not reset the clock | B | unit |
| LIM-4 | Absolute: sign-in 11 h 59 min ago and 12 h 01 min ago, with activity every 10 min throughout | first allowed; second 401 | activity extends past 12 h | B | unit |
| LIM-5 | Token refresh: refresh token keeps working at 12 h + 1 min on Supabase's side | Functions still refuse (absolute time comes from the original sign-in `amr`, not from the refreshed `iat`) | refreshed token restarts the 12 h | B | unit |
| LIM-6 | Re-sign-in after expiry | new `session_id`, fresh `lastSeen`, fresh 12 h | old `lastSeen` reused | B | unit |
| LIM-7 | Blobs unavailable or `lastSeen` missing for a valid token | refused for console routes and fails closed for data routes (record the exact status) | allowed without an idle check | B | unit |
| LIM-8 | Two concurrent requests update `lastSeen` | no error; value is the later time (last-write-wins is acceptable here; no lock needed) | one request fails with a Blobs conflict | B | unit |
| LIM-9 | Boundaries across DST (2027-03-14 02:00 and 2026-11-01 01:30 ET) | limits measured in elapsed UTC time, unaffected by the clock change | an hour added or lost | B | unit |
| LIM-10 | Browser: server says 401 "session expired" mid-use | app clears the local Supabase session, shows the sign-in screen with a polite "Please sign in again" message in a live region; no loop of retries | blank screen, token left in storage, retry loop | B | browser |
| LIM-11 | Access-token lifetime is 10 to 15 min **[U: minimum]** | auto-refresh happens in the browser; Functions accept the refreshed token; no 401 flicker | user logged out every 10 min | B | browser |

## 6. Fetch Metadata and Origin (CSRF without the HMAC)

The bearer token in `Authorization` is not sent by a cross-site form, so the old `X-CSRF-Token` HMAC is dropped; Fetch Metadata and Origin checks stay on every **state-changing** request (POST, PUT, PATCH, DELETE), with the allowed origin **fixed to the production URL** (and `http://localhost:8888` only when running locally).

| ID | Case | Pass if | Fail if | Status | Owner |
|---|---|---|---|---|---|
| FM-1 | `Sec-Fetch-Site: cross-site` on step-up, approve, reject, chat, experts-import, pitch-draft, push-subscribe (valid token) | 403 on each | any 2xx | B | unit |
| FM-2 | `Sec-Fetch-Site: same-site` (sibling subdomain) | 403 | accepted | B | unit |
| FM-3 | `Sec-Fetch-Site: same-origin`; `none` on a GET navigation | allowed | refused | B | unit |
| FM-4 | `Sec-Fetch-Site` absent, `Origin` = production URL | allowed | refused | B | unit |
| FM-5 | `Sec-Fetch-Site` absent, `Origin` foreign, `null`, `http://` variant of production, production with port, production as a prefix of another host (`https://site.example.evil.test`) | 403 | accepted | B | unit |
| FM-6 | Both headers absent on a state-changing request | 403 (reject on doubt) **[U: confirm non-browser clients are not needed]** | accepted | B | unit |
| FM-7 | `Host` header spoofed to a foreign value with a correct `Origin`: allowed origin is the fixed production constant, not derived from `Host` or `X-Forwarded-Host` | refused when `Origin` differs from the constant | origin check follows `Host` | B | unit |
| FM-8 | GET endpoints return no state change (no write on GET) | pass: GET never writes except `lastSeen` | a GET approves, rejects or mints a token | B | unit |
| FM-9 | CORS: cross-origin `fetch` preflight to `/api/*` | no `Access-Control-Allow-Origin` header returned; no wildcard | wildcard or reflected origin | B | unit |
| FM-10 | Browser: a foreign page auto-submits a form POST to the approve URL while signed in | request lacks the bearer token, refused 401; nothing committed | any effect | B | browser |

## 7. Revoked session caught by `getUser()`

Local JWT verification cannot see a revoked session (valid until `exp`). Chat, step-up and Approve also call `getUser()`; other data routes rely on local verification and so accept a revoked token until `exp` (accepted window = access-token lifetime **[U]**; record it).

| ID | Case | Pass if | Fail if | Status | Owner |
|---|---|---|---|---|---|
| REV-1 | Fake `getUser` returns 401/403 (session signed out everywhere) while the JWT is still valid | chat, step-up and approve each return 401; no Claude/GitHub call; no token minted | request proceeds | B | unit |
| REV-2 | User deleted or banned: `getUser` fails; JWT still valid | same as REV-1 | proceeds | B | unit |
| REV-3 | `getUser` returns a different `id` than the JWT `sub` | refused | accepted | B | unit |
| REV-4 | `getUser` times out or Supabase returns 5xx | refused (503) for chat, step-up, approve; data routes still verify locally **[U: confirm intended]** | approve allowed without the check | B | unit |
| REV-5 | Spy counts: `getUser` calls on stories read, pitch draft, console list | 0 (local verification only) | needless calls (cost and rate limits) | B | unit |
| REV-6 | Sign-out in the app | local session cleared; later request with the old token to chat/approve: 401 via `getUser` | old token still works for approve | B | unit |
| REV-7 | Manual: sign out of all devices from Supabase (or delete the test user), then try chat and Approve on the real project | 401 within seconds | succeeds | B | manual |

## 8. OAuth callback and open redirect

Callback is `https://<site>/auth/callback`; PKCE flow. The page exchanges `?code=` for a session, then navigates to a **fixed** post-login path.

| ID | Case | Pass if | Fail if | Status | Owner |
|---|---|---|---|---|---|
| OA-1 | `/auth/callback?code=ok&next=https://evil.example` | lands on the app home (`/`); `next` ignored or restricted to a same-origin relative allow-list | navigates off-site | B | browser |
| OA-2 | `next` variants: `//evil.example`, `/\evil.example`, `\\evil.example`, `/%2f%2fevil.example`, `javascript:alert(1)`, `data:text/html,…`, `https:evil.example`, `%00`, whitespace and tab before the scheme, very long value | none navigates off-origin or runs script; all land on `/` | any off-site navigation | B | browser |
| OA-3 | `redirect_to` in the `signInWithOAuth` call and the `authorize` URL requested | equals the fixed callback URL constant; user-controlled query string never copied into it | built from `location.search` or `document.referrer` | B | browser |
| OA-4 | Missing `code`; invalid `code` (mock returns 400); reused code; wrong PKCE verifier (storage cleared) | plain "Sign-in did not finish, try again" with a link to sign in; no session; no loop | blank page, raw error, infinite redirect | B | browser |
| OA-5 | `?error=access_denied&error_description=<img src=x onerror=alert(1)>` | description shown as text only, or replaced by a generic message; no script runs; no HTML injected | rendered as HTML | B | browser |
| OA-6 | After exchange, URL contains no `code` or tokens (`history.replaceState`); tokens never in a URL hash left in history | address bar is clean; `document.referrer` for the next navigation has no code | code or token remains in URL | B | browser |
| OA-7 | Callback page with query code but already signed in (replay while signed in as another user) | does not switch accounts silently; shows signed-in state or asks to sign out | session overwritten without notice | B | browser |
| OA-8 | Supabase redirect allow-list holds only the production callback and `http://localhost:8888/auth/callback`, no wildcard, no Deploy Preview URL | matches (checked by hand against the real project) | wildcard or extra origin | B | manual (MAN-9) |
| OA-9 | Callback response headers | CSP and `Referrer-Policy: no-referrer` (or `strict-origin`) set on `/auth/callback` so the code is not leaked in `Referer` | missing | B | unit |
| OA-10 | Google link in standalone PWA mode (installed PWA starts OAuth, returns through a callback that may open in Safari/Chrome, with a separate storage) | documented behaviour recorded; the user ends signed in, or sees clear guidance to sign in inside the PWA | silent failure | B | manual (MAN-10) |

## 9. Account enumeration

The app must not reveal whether an email has an account. All checks compare **status, body text, headings, focus target and live-region text** between a known and an unknown email. Timing is not asserted.

| ID | Case | Pass if | Fail if | Status | Owner |
|---|---|---|---|---|---|
| ENUM-1 | Log in: known email + wrong password vs unknown email | identical UI text and state ("Email or password is incorrect") | different | B | browser |
| ENUM-2 | Supabase error strings mapped: `Invalid login credentials`, `Email not confirmed`, `User not found`, `User banned`, 400/422/429 variants | login screen shows the generic text for credentials errors; "Email not confirmed" and ban are only shown in a form that does not reveal existence **[U: Supabase returns "Email not confirmed" only after the right password; verify on the real project]**; raw `error.message` is never shown | raw Supabase text displayed | B | browser |
| ENUM-3 | Sign up: new email vs already-registered email (mock both documented Supabase behaviours: confirmation on returns an obfuscated user for an existing email **[U]**) | identical "Check your email" screen | "already registered" text, or a different screen | B | browser |
| ENUM-4 | Forgot password: known vs unknown email | identical "If that address has an account, we sent a link" message and same focus | different | B | browser |
| ENUM-5 | Google-only account tries email+password (and the reverse) | same generic message as ENUM-1; no "use Google" hint tied to a specific address | hint shows the account exists | B | browser |
| ENUM-6 | Same checks against the real project (status, text) | same as above | any difference | B | manual (MAN-5) |
| ENUM-7 | Rate-limit message (429) | generic "Too many tries, wait a minute" regardless of email | message names the email or its state | B | browser |
| ENUM-8 | Form validation errors | only about format (e.g. password length), never about the existence of an account | existence leaked | B | browser |

## 10. Browser checks with mocked Supabase

Mock `https://<ref>.supabase.co/auth/v1/{token,signup,recover,user,logout,authorize,verify}` and `/rest/v1/profiles` (the browser may read its own role through the publishable key and its token; or via `GET /api/me`, whichever the design uses **[U]**), plus `/api/*`. WebKit iPhone and Chromium Pixel, light and dark, reduced motion once. Locators by role and name.

| ID | Flow | Pass if | Fail if | Status | Owner |
|---|---|---|---|---|---|
| BR-1 | Sign up with email and password | labelled fields; `autocomplete` values `email` and `new-password`; paste allowed; success shows the "Check your email" screen in a polite live region; no access to app screens until confirmed | unlabelled fields, no live region, access granted unconfirmed | B | browser |
| BR-2 | Log in (role `super_admin`) | lands on Today; Agents tab visible; `autocomplete="current-password"`; Enter submits; button disabled while in flight | any of those false | B | browser |
| BR-3 | Log in with wrong password | generic error tied with `aria-describedby` and `aria-invalid`, announced once, focus stays on the field, password field not cleared of the email | error colour-only, focus lost | B | browser |
| BR-4 | Forgot password and reset | request screen shows the generic message (ENUM-4); `/auth/callback` recovery link leads to a set-new-password screen (`autocomplete="new-password"`, confirm field optional); success then sign-in | reset leaves the user signed in on an unexpected route | B | browser |
| BR-5 | Continue with Google | button has a visible text name; click navigates to the mocked `authorize` URL with `provider=google`, a PKCE `code_challenge` and `code_challenge_method=S256`, `redirect_to` = fixed callback; no secret in the URL | missing PKCE or wrong redirect | B | browser |
| BR-6 | Role `user` after login | only the "No access yet" screen (explains the owner must grant access, with a sign-out button); no Agents tab; **zero** requests to data or console endpoints (assert on routed requests) | any data or console request is made | B | browser |
| BR-7 | Role `user` types `/agents` (and other app routes) in the URL bar | same "No access yet" screen; no flash of owner content; still zero data requests | content flashes before redirect | B | browser |
| BR-8 | Role changes from `super_admin` to `user` mid-session (mock `/api/*` returns 403) | app drops to "No access yet", console UI disabled, no retry loop | stale Agents page stays usable | B | browser |
| BR-9 | Log out | session cleared (Supabase storage keys removed; no token left in `localStorage`, `sessionStorage`, IndexedDB or cookies); sign-in screen shown; Back button does not reveal owner pages | token remains, or cached page visible via Back | B | browser |
| BR-10 | Where the session lives | assertion records the chosen storage; if supabase-js default (localStorage), BR-11 and CSP rows are mandatory and the decision is recorded **[U: open issue for Ruby]**; if memory-only, a page reload requires sign-in | undocumented storage | B | browser |
| BR-11 | CSP and scripts | response header has `script-src 'self'` (no `unsafe-inline`, no third-party origin), `connect-src 'self' https://<ref>.supabase.co` only, `frame-ancestors 'none'`; no inline script in any page; no console CSP violations on any auth screen | a violation or looser CSP | B | browser |
| BR-12 | No secret in the bundle (automated) | built JS/HTML contains the publishable key at most, never `sb_secret_`, `service_role`, `SUPABASE_SECRET`, or a JWT whose payload role is `service_role` | any found | B | unit (build output grep in CI) |
| BR-13 | Token refresh and 401 | mocked token endpoint refresh works once; second failing refresh signs out cleanly | loop | B | browser |
| BR-14 | Supabase unreachable (mock `abort`/503 on `auth/v1/**`) | plain "Sign-in is temporarily unavailable, try again later" in a live region; no raw error; the rest of the static shell loads; offline fallback unaffected | stack trace, spinner forever | B | browser |
| BR-15 | In-app browser detection (UA fixtures for typical email and social in-app browsers **[U: list of UA tokens]**) | "Open in Safari or Chrome to sign in with Google" message shown before Google is attempted, with a copy-link button; email and password sign-in still available | Google flow attempted inside the in-app browser | B | browser |
| BR-16 | Accessibility: axe (`wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa`) on: sign in, sign up, check-your-email, forgot, reset, callback error, "No access yet", sign-in-unavailable, error states open | serious/critical = 0 after opening each state; results attached with `testInfo.attach` | any | B | browser |
| BR-17 | Manual-style checks automated where possible | targets ≥ 44×44 px (hard fail < 24×24); focus not obscured by sticky bars (2.4.11); password managers and paste allowed, no CAPTCHA (3.3.8); error summary text, not colour only; light and dark contrast; reduced motion honoured | any | B | browser |
| BR-18 | Console on a `user`-role token with the old UI cached | Agents code is lazy-loaded only for `super_admin` (assert the console bundle is not requested for `user`) | console bundle fetched for `user` (cosmetic, but record it) | B | browser |

## 11. Privacy and logs

| ID | Case | Pass if | Fail if | Status | Owner |
|---|---|---|---|---|---|
| LOG-1 | Capture logs and audit during every unit test in sections 2 to 9 | no access or refresh token, no email address, no password or TOTP code, no request body, no `Authorization` header; audit actor is `user UUID + role` | any present | B | unit |
| LOG-2 | Digest and other emails | still sent only to `ALERT_EMAIL_TO`; app code never sends mail to a signed-up user; the only mail to account holders is Supabase's own confirmation/reset mail | app sends to any other address | B | unit |
| LOG-3 | Build log with sentinel values | `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` may appear (public); all other sentinels (`SESSION_SECRET`, `GITHUB_TOKEN`, `ANTHROPIC_API_KEY`, `RESEND_API_KEY`) never printed; no env var named like a Supabase secret/service key exists | secret printed | B | unit |

## Manual checks (real project and real devices) **[U until done]**

Use throwaway accounts. Never paste tokens or keys into chat, tickets or the repo. Record date, who, device and result under each item once done.

| ID | Check | Pass if | Status | Owner |
|---|---|---|---|---|
| MAN-1 | Real Continue with Google: new Google account and existing one, desktop and phone | lands signed in; profile row exists with role `user`; "No access yet" shown; Google consent screen shows the expected app name | B | manual |
| MAN-2 | Reset email: request, receive (inbox, not spam), open once, set a new password, open the same link again | arrives within a few minutes; works once; reuse and an expired link fail with a plain message; sign-in works with the new password. Note the built-in sender's hourly limit **[U]** and whether custom SMTP (Resend) is needed | B | manual |
| MAN-3 | Project pause behaviour (Free projects pause after about 7 days idle **[U]**): pause the test project from the dashboard, then try to sign in, open the app with an existing session, and wait for a digest slot | sign-in shows BR-14 text; already signed-in requests fail closed (ROLE-12), no data shown; **digests still send** (they do not depend on Supabase); after restore, sign-in works again. Record the restore time and any user-visible error | B | manual |
| MAN-4 | Owner promotion SQL: run the documented `update profiles set role = 'super_admin' where id = '<uuid>'` once in the Supabase dashboard SQL editor on a test account | the account sees the Agents tab on the next request without re-login (ROLE-13); no app screen or agent proposal can perform this; the SQL file lives under `supabase/` or docs and agents cannot edit it (deny list) | B | manual |
| MAN-5 | Enumeration on the real project: sign-up, login and reset with a known and unknown email | identical screens and text (ENUM-6) | B | manual |
| MAN-6 | Self-promotion attempt with a real `user` token against the real PostgREST (RLS-14), using a throwaway account and a local script that does not print the token | 401/403; role unchanged in the dashboard | B | manual |
| MAN-7 | Project settings still as decided: Data API ON, auto-grant to new tables OFF, auto-enable RLS ON; `profiles` shows RLS on and the policies and grants from RLS-10 and RLS-12; Supabase advisors (security) report nothing on `profiles` | matches | B | manual |
| MAN-8 | **Secret key absent** from the repo, the built bundle (`grep -r` for `sb_secret_`, `service_role` in the deployed JS), the first real Netlify build log and the Deploy log, and from the Netlify environment variable list (only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` exist) | none found; record date and checker | B | manual |
| MAN-9 | Redirect allow-lists: Supabase URL configuration lists only the production callback and `http://localhost:8888/auth/callback`, no wildcard, Site URL is production; Google Cloud OAuth client lists only `https://<ref>.supabase.co/auth/v1/callback` (OA-8) | matches | B | manual |
| MAN-10 | Installed PWA on iPhone (Safari Add to Home Screen) and Android (Chrome): sign in with email and with Google from the installed app | ends signed in inside the app, or the documented workaround is shown; record whether the OAuth return opens a browser tab with separate storage **[U]** | B | manual |
| MAN-11 | **Gmail and Outlook in-app browsers** (iOS and Android): open the app link from an email, try Continue with Google, then email and password | Google refuses embedded WebViews (`disallowed_useragent`) **[U: confirm current policy at developers.google.com]**; the app shows the "open in Safari/Chrome" guidance (BR-15) before Google fails; email sign-in works or guides to the browser; confirmation and reset links opened in the in-app browser still complete or give clear guidance | B | manual |
| MAN-12 | Screen readers: VoiceOver on iPhone and TalkBack on Android on sign in, sign up, forgot, reset, "No access yet": labels, errors announced once, focus order, sign-out reachable | pass; record date, device, OS | B | manual |
| MAN-13 | Time-boxes on the real project: confirm Supabase time-box and inactivity settings are not enabled on the Free plan **[U]** and that Function-enforced limits apply (LIM rows) | recorded | B | manual |
| MAN-14 | Real TOTP enrolment and use for `super_admin` (design A): enrol, sign in with the second step, Approve a test proposal against a scratch repository, confirm a password-only session cannot Approve | as STEP rows | B | manual |

## Pass / fail

The Supabase auth change may go to the owner for approval only when: every unit row (RLS, TRG, TOK, ROLE including ROLE-G, STEP, LIM, FM, REV, LOG, BR-12) has a passing automated test; every browser row (BR, OA, ENUM, LIM-10/11, FM-10) passes on WebKit iPhone and Chromium Pixel in light and dark; and every manual row has a dated record. Rows marked **B** are not yet written; none counts as passing until it is. Quartz (qa-engineer) signs off; Ruby (security-expert) reviews any row marked failed or skipped, and the open decisions marked **[U]** (session storage, TOTP vs fresh sign-in, clock-skew leeway, fail-closed status codes) must be recorded in the design doc before the related rows are finalised.

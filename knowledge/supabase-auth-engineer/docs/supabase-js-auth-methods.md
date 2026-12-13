# supabase-js auth methods we use (for Garnet)

Sources (retrieved 2026-12-13):
- https://supabase.com/docs/reference/javascript/auth-signup
- https://supabase.com/docs/reference/javascript/auth-signinwithoauth
- https://supabase.com/docs/guides/auth/sessions/pkce-flow
- https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail
- https://supabase.com/docs/reference/javascript/auth-updateuser
- https://supabase.com/docs/reference/javascript/auth-signout
- https://supabase.com/docs/reference/javascript/auth-onauthstatechange
- https://supabase.com/docs/reference/javascript/auth-getsession
- https://supabase.com/docs/reference/javascript/auth-getclaims
- https://supabase.com/docs/reference/javascript/auth-getuser
- https://supabase.com/docs/guides/auth/server-side/creating-a-client
- https://supabase.com/docs/guides/auth/passwords
- Source code read: `@supabase/auth-js` 2.120.0 from npm, `dist/main/GoTrueClient.js` (`getClaims`, `fetchJwk`, `signOut`) and `lib/helpers.js` (`validateExp`, `getAlgorithm`).

## Client set-up

- `createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { flowType: 'pkce', detectSessionInUrl: true, ... } })`.
- auth-js default `flowType` is **`'implicit'`** (source, 2.120.0), so set `'pkce'` explicitly.
- Default storage key is `supabase.auth.token` in `localStorage` (source). **Decided (Ruby R2):** keep localStorage, with the strict CSP `default-src 'self'; script-src 'self'; connect-src 'self' https://<ref>.supabase.co; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`, no inline/third-party/CDN script, lockfile-pinned deps, model and news text only via `textContent`.

## Sign up / sign in

| Method | Notes |
|---|---|
| `signUp({ email, password, options: { emailRedirectTo, data } })` | "Creates a new user." Email sign-up supports PKCE, but PKCE "cannot be used when autoconfirm is enabled." If the account exists the error is deliberately vague. Email confirmation is **on by default on hosted projects** (passwords guide). `options.data` → user metadata: **never** use it for roles. Session returned when confirmation is required: **[U]** (expected `null`). |
| `signInWithPassword({ email, password })` | Plain password sign-in. `amr` gets `password` **[U: exact amr entry not confirmed from the method page; `password` is a documented amr method]**. |
| `signInWithOAuth({ provider: 'google', options: { redirectTo, scopes, queryParams } })` | "This method supports the PKCE flow." Redirects the browser. `redirectTo` must be on the redirect allow-list, otherwise Supabase falls back to the site root (if allowed) or the Site URL (redirect-urls guide). `queryParams` is documented on the Google guide, not on the method page. |
| `exchangeCodeForSession(code)` | PKCE callback. "the code has a validity of 5 minutes and can only be exchanged for an access token once." "the code exchange must be initiated on the same browser and device where the flow was started." The code verifier is stored locally when the flow starts. With `detectSessionInUrl: true` the client may exchange automatically **[U]**; calling it yourself on `/auth/callback` is the documented pattern. |

## Password reset

1. `resetPasswordForEmail(email, { redirectTo: 'https://<site>/auth/reset' })`; "supports the PKCE flow". `captchaToken` option: **[U]** on this page.
2. On return, listen for `PASSWORD_RECOVERY` in `onAuthStateChange`, show the new-password form.
3. `updateUser({ password })`.
- Server-side variant (passwords guide): email template link `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=...`, then `verifyOtp({ token_hash, type })`. `next` must be same-site.
- `updateUser` also accepts `current_password` (supabase-js v2.102.0+) and `nonce` (from `reauthenticate()`, see mfa-and-reauthentication.md).

## Sign out

- Scopes: `local`, `global`, `others`. **Default is `global`** (signs out every device; source confirms `signOut(options = { scope: 'global' })`).
- `local` clears local session first, then best-effort revokes the refresh token.
- "There is no way to revoke a user's access token jwt until it expires." So Functions must also check the session (see below) for high-risk actions.
- **Decided (Ruby R2, 2026-12-13): "Log out" uses `global` scope.** First `POST /api/auth/logout` (in `auth-stepup.mts`: writes the Blobs `ended` tombstone, calls `getUser`), then `signOut({ scope: 'global' })` in the browser.

## Reading the session

| Method | Network? | Trust |
|---|---|---|
| `getSession()` | No; reads storage, refreshes if needed | **Not** for authorization on a server: "*Never* trust `supabase.auth.getSession()` inside server code". Fine in the browser to get the access token to send. |
| `getClaims(jwt?, options?)` | Asymmetric key: local verify with JWKS (cached 10 min in client, `JWKS_TTL`). HS* alg, missing `kid`, or no WebCrypto: falls back to `getUser()` (network). | Docs: "Always use `supabase.auth.getClaims()` to protect pages and user data." **Not used in our Functions (Ruby R3):** it accepts RS256, skips `iss`/`aud`, and silently falls back to the network. Browser-side UI hints only. |
| `getUser(jwt?)` | Always calls Auth `/user` | Returned value "is authentic and can be used to base authorization rules on". |
| `onAuthStateChange(cb)` | No | Events: `INITIAL_SESSION`, `SIGNED_IN`, `SIGNED_OUT`, `PASSWORD_RECOVERY`, `TOKEN_REFRESHED`, `USER_UPDATED`. "Safe to use without an async function as callback." Unsubscribe with `data.subscription.unsubscribe()`. Register it right after `createClient`. |

### What `getClaims` checks (read from auth-js 2.120.0 source)

- Checks: signature (ES256 or RS256 only via `getAlgorithm`; any other alg throws), `exp` present and in the future (unless `options.allowExpired`).
- Does **not** check: `iss`, `aud`, `nbf`, `role`, `session_id` revocation. **Our helper must pin `iss` and `aud` itself.**
- An unknown `kid` re-fetches JWKS; if still absent → falls back to `getUser()` (network) rather than rejecting.
- An unsupported `alg` (e.g. `none`) with a known `kid` throws a plain `Error` (not returned in `{ error }`): always wrap in `try/catch` and fail closed.
- Options seen in source: `allowExpired`, `keys`, `jwks`.

**Project rule (Ruby R3, 2026-12-13): no `getClaims()` in Netlify Functions.** Functions verify locally with `node:crypto` against the JWKS, **ES256 only**, `iss` and `aud` pinned, `role = authenticated`, `sub` and `session_id` UUIDs, not anonymous, `exp` with no grace. See `../examples/verify-supabase-jwt.mjs`.

### Revoked sessions

- `getClaims` with an asymmetric key is local, so a signed-out session's access token stays "valid" until `exp`.
- auth-js source comments: "Since supabase/auth v2.150.0 a missing session answers 403 `session_not_found`" and a missing user answers 403 `user_not_found`. So `getUser(token)` catches signed-out/deleted sessions. Use it for chat, step-up, approve, reject and logout (Ruby R3). The docs page itself does not state this **[V by source comment only]**.

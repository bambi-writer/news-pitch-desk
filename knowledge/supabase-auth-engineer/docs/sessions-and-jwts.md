# Sessions and JWTs (for Garnet)

Sources (retrieved 2026-12-13):
- https://supabase.com/docs/guides/auth/jwts
- https://supabase.com/docs/guides/auth/jwt-fields
- https://supabase.com/docs/guides/auth/signing-keys
- https://supabase.com/docs/guides/auth/sessions
- https://supabase.com/docs/reference/javascript/auth-signout
- `@supabase/auth-js` 2.120.0 source (getClaims, JWKS_TTL)

## Access-token claims

| Claim | Meaning (jwt-fields page) | Our check |
|---|---|---|
| `iss` | Issuer, e.g. `https://<ref>.supabase.co/auth/v1` (shown in examples, not stated as a rule) | Pin exactly `${SUPABASE_URL}/auth/v1` |
| `aud` | `"authenticated"` for user tokens, `"anon"` for anonymous tokens; string **or array** | Require `authenticated` (handle array) |
| `exp`, `iat` | Unix seconds | `exp > now`, **no grace or skew** (Ruby R3); `iat` at most 5 s in the future |
| `sub` | User UUID | Profile lookup key |
| `role` | `anon` / `authenticated` / `service_role` | Require `authenticated` |
| `aal` | `aal1` or `aal2`; missing = `aal1` (MFA page) | **`aal2` on every `super_admin` request** (Ruby R1) |
| `amr` | Array of `{ method, timestamp }`, **most recent first** (MFA page) | Freshness checks |
| `session_id` | Unique session id | Must be a UUID; Blobs session-record key, step-up binding |
| `is_anonymous` | Anonymous user | Reject anything but absent/`false`; also reject an `anonymous` `amr` entry |
| `app_metadata`, `user_metadata` | Optional objects | **Never** use `user_metadata` for roles |
| `email`, `phone`, `jti` | Optional | Do not log email |

`amr.method` values: `oauth`, `password`, `otp`, `totp`, `recovery`, `invite`, `sso/saml`, `magiclink`, `email/signup`, `email_change`, `token_refresh`, `anonymous`.

**[U]** Whether a token refresh keeps the original sign-in `amr` timestamps (needed for the 12 h absolute check from `amr`). The method list contains `token_refresh`, so a refresh may add an entry. Our verifier example takes the **oldest** primary sign-in entry and fails closed if none is present; QA must confirm against a live project.

## Signing keys and JWKS

- **Project rule (Ruby R3): our Functions accept ES256 only.** RS256, HS256, `none` are refused.
- Algorithms: **ES256 (P-256, recommended)**, RS256 (supported, "We recommend using the P-256 elliptic curve instead"), EdDSA "Coming soon", HS256 shared secret "Not recommended for production applications".
- JWKS: `GET https://<ref>.supabase.co/auth/v1/.well-known/jwks.json`. Returns **no keys** unless asymmetric keys are in use.
- Cache: edge 10 min, client libraries another 10 min (auth-js `JWKS_TTL` = 10 min); "this multi-level cache is cleared every 20 minutes". Wait ≥ 20 min after creating a standby key before rotating. Do not cache longer than that.
- Key states: standby → current → previously used → revoked. Both current and previously used are trusted during rotation.
- Legacy HS256 secret: tokens signed with it are accepted until revoked. **Owner action:** migrate to asymmetric keys and, after ≥ 1 h 15 min (with 1 h expiry), revoke the legacy secret, so our functions never need an HS256 path. Our verifier **rejects HS256** outright.
- Which key type new projects get by default: not stated **[U]**.
- Owner order (how-to): switch to ES256 signing keys → wait ≥ 1 h 15 min → revoke the legacy HS256 secret → disable legacy `anon`/`service_role` keys. Until an ES256 key exists the JWKS is empty and every request is refused (fail closed).

## Lifetimes and refresh

- Access token default **1 hour**. "Values below 5 minutes, and especially below 2 minutes, should not be used in most situations." So the brief's 10–15 min is within guidance; ≥ 5 min is the practical floor.
- Refresh tokens "never expire but can only be used once"; reuse interval **10 s** default ("we do not recommend changing this value"). Reuse outside the interval revokes the whole session.
- "There is no way to revoke a user's access token jwt until it expires" (signOut page).

## Session limits: paid only

- **Time-box user sessions**, **Inactivity timeout**, **Single session per user**: "This feature is only available on Pro Plans and up." Changes apply at next refresh. → Confirmed: on Free we must enforce 30 min idle / 12 h absolute in our own Functions.

## Our session record (Ruby R3 + R5, 2026-12-13)

Blobs `sessions/<session_id>` = `{ sub, firstSeen, lastSeen, ended, stepUpFailures }`, strong reads. Order in every Function: origin → bearer → local ES256 verify → **session record** → role under RLS (no cache) → `aal2` if `super_admin` → `getUser()` (chat, step-up, approve, reject, logout) → **only then** write `lastSeen` (≤ once per 60 s; the first passing request creates the record with `firstSeen`).
- `ended` → refused, never revived (sign in again = new `session_id`). Idle, absolute, not-before refusals and 5 refused step-ups set `ended`.
- **Absolute 12 h** from the **earlier** of the oldest primary `amr` sign-in and `firstSeen`.
- **Idle 30 min** from `lastSeen` (no record yet: from the sign-in time).
- **`auth/not-before`** (Blobs, set only by the super_admin): refuse if **either** `firstSeen` **or** the `amr` sign-in time is earlier. "Sign out everyone" = not-before + Supabase global sign-out; no ad-hoc SQL against the `auth` schema.
- Record of another `sub`, store outage, or no primary `amr` entry → refused (401/503).
- Sessions end on sign-out, password change / security-sensitive action, inactivity or max lifetime (paid), or sign-in on another device (single-session, paid).
- A `session_id` row in `auth.sessions` may remain after time-box/inactivity expiry, so row presence does not prove validity (not reachable from our functions anyway: `auth` schema is not exposed).

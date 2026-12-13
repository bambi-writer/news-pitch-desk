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
| `exp`, `iat` | Unix seconds | `exp > now` (small skew ok); `iat` not in the future |
| `sub` | User UUID | Profile lookup key |
| `role` | `anon` / `authenticated` / `service_role` | Require `authenticated` |
| `aal` | `aal1` or `aal2`; missing = `aal1` (MFA page) | `aal2` for step-up option A |
| `amr` | Array of `{ method, timestamp }`, **most recent first** (MFA page) | Freshness checks |
| `session_id` | Unique session id | Idle-timeout key, step-up binding |
| `is_anonymous` | Anonymous user | Reject `true` |
| `app_metadata`, `user_metadata` | Optional objects | **Never** use `user_metadata` for roles |
| `email`, `phone`, `jti` | Optional | Do not log email |

`amr.method` values: `oauth`, `password`, `otp`, `totp`, `recovery`, `invite`, `sso/saml`, `magiclink`, `email/signup`, `email_change`, `token_refresh`, `anonymous`.

**[U]** Whether a token refresh keeps the original sign-in `amr` timestamps (needed for the 12 h absolute check from `amr`). The method list contains `token_refresh`, so a refresh may add an entry. Our verifier example takes the **oldest** primary sign-in entry and fails closed if none is present; QA must confirm against a live project.

## Signing keys and JWKS

- Algorithms: **ES256 (P-256, recommended)**, RS256 (supported, "We recommend using the P-256 elliptic curve instead"), EdDSA "Coming soon", HS256 shared secret "Not recommended for production applications".
- JWKS: `GET https://<ref>.supabase.co/auth/v1/.well-known/jwks.json`. Returns **no keys** unless asymmetric keys are in use.
- Cache: edge 10 min, client libraries another 10 min (auth-js `JWKS_TTL` = 10 min); "this multi-level cache is cleared every 20 minutes". Wait ≥ 20 min after creating a standby key before rotating. Do not cache longer than that.
- Key states: standby → current → previously used → revoked. Both current and previously used are trusted during rotation.
- Legacy HS256 secret: tokens signed with it are accepted until revoked. **Owner action:** migrate to asymmetric keys and, after ≥ 1 h 15 min (with 1 h expiry), revoke the legacy secret, so our functions never need an HS256 path. Our verifier **rejects HS256** outright.
- Which key type new projects get by default: not stated **[U]**.

## Lifetimes and refresh

- Access token default **1 hour**. "Values below 5 minutes, and especially below 2 minutes, should not be used in most situations." So the brief's 10–15 min is within guidance; ≥ 5 min is the practical floor.
- Refresh tokens "never expire but can only be used once"; reuse interval **10 s** default ("we do not recommend changing this value"). Reuse outside the interval revokes the whole session.
- "There is no way to revoke a user's access token jwt until it expires" (signOut page).

## Session limits: paid only

- **Time-box user sessions**, **Inactivity timeout**, **Single session per user**: "This feature is only available on Pro Plans and up." Changes apply at next refresh. → Confirmed: on Free we must enforce 30 min idle / 12 h absolute in our own Functions.
- Sessions end on sign-out, password change / security-sensitive action, inactivity or max lifetime (paid), or sign-in on another device (single-session, paid).
- A `session_id` row in `auth.sessions` may remain after time-box/inactivity expiry, so row presence does not prove validity (not reachable from our functions anyway: `auth` schema is not exposed).

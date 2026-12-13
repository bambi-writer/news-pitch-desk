# Supabase API keys: publishable vs secret (for Garnet)

Sources (retrieved 2026-12-13):
- https://supabase.com/docs/guides/api/api-keys
- https://supabase.com/docs/guides/database/postgres/row-level-security

## The two key families

| Key | Prefix | Postgres role | Where it may live |
|---|---|---|---|
| Publishable | `sb_publishable_...` | `anon`, or `authenticated` when a user access token is also sent | Anywhere: "Safe to expose online: web page, mobile or desktop app, GitHub actions, CLIs, source code." |
| Secret | `sb_secret_...` | `service_role` (`BYPASSRLS`) | Backend only. **This project never sets it** (owner decision 2026-12-13). |
| Legacy `anon` | long-lived JWT | `anon` | Legacy version of the publishable key |
| Legacy `service_role` | long-lived JWT | `service_role` | Legacy version of the secret key |

- Both systems work at the same time. Creating new keys does not revoke the legacy ones; they stay valid until disabled in the Dashboard. Supabase plans to deprecate the legacy keys in early 2027.
- "Publishable and secret keys are short strings, not JWTs." Send them in the **`apikey`** header, never as `Authorization: Bearer`. Tools that try to verify them as JWTs fail.
- A secret key "doesn't work in a browser": Supabase matches on `User-Agent` and returns 401. The docs say this is not a reason to relax precautions; a leaked key still works from other tools.
- "A secret key bypasses RLS only when the request carries no user access token" (RLS page).

## What the publishable key can do (our design)

- Alone (no user token): requests run as **`anon`**. With RLS on and no `anon` policy/grant, `anon` reads nothing.
- With the user's access token in `Authorization: Bearer <access_token>`: requests run as **`authenticated`**, and `auth.uid()` = the token's `sub`. "Using a publishable key doesn't mean your user is anonymous."
- So a Netlify Function can read the caller's own `profiles` row with **publishable key + the caller's bearer token**, and RLS limits it to that row. No secret key needed.

```http
GET https://<ref>.supabase.co/rest/v1/profiles?select=role&id=eq.<sub>
apikey: sb_publishable_...
Authorization: Bearer <user access token>
Accept: application/json
```

## Rules for this project

- Env vars: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` only. Both are not secret and may be build constants in the browser bundle.
- Never set or paste `sb_secret_...` or the legacy `service_role` JWT anywhere (Netlify, repo, console, logs).
- The publishable key is **not** an authorization: every security decision comes from the user's verified JWT plus RLS.
- After the legacy keys are no longer needed, disable them in the Dashboard so a leaked legacy `service_role` JWT stops working **[U: owner to confirm whether the project still has legacy keys enabled]**.

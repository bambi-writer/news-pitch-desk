# OWASP Session Management (owner login)

> **Update 2026-12-13:** login and sessions now use Supabase Auth (accounts and roles), not a self-made password and cookie: see `docs/11-supabase-auth.md`. The advice below still applies to anything we store ourselves.

Source (retrieved 2026-12-10): https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html

- Session IDs need **≥64 bits of entropy**. If you make your own, use a CSPRNG with **≥128 bits**. Tokens and verifiers: ≥128 bits, preferably 160 or more.
- Cookie attributes:
  - `Secure`, because the ID must travel only over HTTPS.
  - `HttpOnly` is **mandatory**, so scripts can't read the ID.
  - `SameSite=Strict` excludes cross-site requests. It is defence in depth, not a CSRF fix on its own.
  - The **`__Host-` prefix** requires `Secure`, no `Domain` and `Path=/`. It is recommended for session IDs.
  - Example: `Set-Cookie: __Host-SessionID=<value>; Secure; HttpOnly; SameSite=Strict; Path=/`
- **Never store session IDs or tokens in `localStorage` or `sessionStorage`**, because one XSS would disclose them all.
- Regenerate the session ID after login (and after any privilege change) to prevent session fixation.
- Enforce idle and absolute timeouts on the **server**. Logout invalidates the session server-side.
- Lock down the session store and log session lifecycle events without logging the IDs.

## Applied to News Pitch Desk (HISTORICAL)

> **Historical, superseded 2026-12-13 by `docs/11-supabase-auth.md`.** The section below describes the old design (__Host- session cookie, password-based login and "never localStorage"). The OWASP summary above this section is still valid. Ruby ruling R2 (2026-12-13) overrides the "never localStorage" advice for the access token: supabase-js localStorage is accepted only with the exact strict CSP in docs/supabase-auth-security.md.
- There is one owner and one login function, `auth-login.mts` (`/api/auth/login`, `/api/auth/step-up`, `/api/auth/logout`), under Netlify rate-limit rule 1 (~10/min/IP). The password is checked against `APP_PASSWORD_HASH` with a slow hash, after the shared failed-attempt counter (docs/07 §3).
- Session: a random 256-bit ID stored in the Blobs `sessions` store (strong reads) with `createdAt` and `lastSeen`, **rotated at every login**. The cookie is `__Host-npd_session` with `Secure; HttpOnly; SameSite=Strict; Path=/`. Logout deletes the record and clears the cookie; the console kill switch ends console access.
- Idle timeout **30 minutes** and absolute timeout **12 hours**, enforced on the server (owner decision 2026-12-13).
- **Every Approve needs a step-up**, however fresh the session: the owner re-enters the password at `/api/auth/step-up`, which returns a single-use token (≥256 bits, TTL ≤ 5 min) bound to `{sessionId, proposalId, contentHash}` and stored in `sessions`. Approve consumes it with `onlyIfMatch` before calling GitHub. Five failed step-ups end the session.
- Tested example: `examples/session-cookie.mjs`.

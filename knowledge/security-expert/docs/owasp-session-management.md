# OWASP Session Management (owner login)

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

## Applied to News Pitch Desk
- There is one owner. The password is checked against `OWNER_PASSWORD_HASH` with a slow hash, behind a `rateLimit` rule on `/api/login`.
- Session: a random 256-bit ID stored in the Blobs `sessions` store with `expiresAt`. The cookie is `__Host-npd_session` with `Secure; HttpOnly; SameSite=Strict; Path=/`.
- Idle timeout 30 minutes and absolute timeout 12 hours [U: owner to confirm]. Approve needs a session younger than 15 minutes, otherwise the owner re-enters the password.

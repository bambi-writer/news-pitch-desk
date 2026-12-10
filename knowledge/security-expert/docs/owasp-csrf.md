# OWASP CSRF Prevention

Source (retrieved 2026-12-10): https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html

Summary recommendations:
- Stateful apps should use the **synchronizer token pattern**.
- Stateless apps should use a **signed double-submit cookie**, an HMAC tied to the session ID. The naive double-submit pattern can be bypassed by cookie injection.
- Send the token in a **custom request header** (e.g. `X-CSRF-Token`). Custom headers trigger the same-origin policy for cross-origin requests. Checking only a cookie is insecure.
- **Fetch Metadata:** check `Sec-Fetch-Site`, which is `same-origin`, `same-site`, `cross-site` or `none`. Fall back to `Origin`/`Referer` verification for browsers that don't send it.
- `SameSite` cookies are defence in depth only.

## Applied to News Pitch Desk
State-changing routes are `/api/approve`, `/api/reject`, `/api/logout`, `/api/upload-experts` and `/api/chat`. Each must:
1. Require the session.
2. Reject if `Sec-Fetch-Site` is present and not `same-origin`. Otherwise require `Origin` to equal the site URL.
3. Require `X-CSRF-Token` equal to `HMAC(SESSION_SECRET, sessionId)`, compared in constant time.

The runnable example is `examples/csrf.mjs`.

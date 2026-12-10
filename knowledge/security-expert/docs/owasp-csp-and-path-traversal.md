# OWASP: Content Security Policy and Path Traversal

Sources (retrieved 2026-12-10):
- CSP cheat sheet: https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html
- Path Traversal: https://owasp.org/www-community/attacks/Path_Traversal

## CSP
- Start strict:
  - `default-src 'self'`
  - Add sources only as needed.
  - Avoid `'unsafe-inline'` and `'unsafe-eval'`. Use nonces or hashes if inline code is unavoidable.
- `frame-ancestors 'none'` prevents clickjacking (it replaces `X-Frame-Options`).
- `base-uri 'self'` (or `'none'`), `form-action 'self'` and `object-src 'none'`.
- Roll out with `Content-Security-Policy-Report-Only` first, then enforce.
- CSP is defence in depth. Output encoding is still the main XSS defence, so render model and news text with `textContent`, never `innerHTML`.
- Netlify note: `_headers` covers static files only, so **Functions must set their own CSP**.

## Path traversal (the console allow-list)
- Attacks use `../`, encoded forms (`%2e%2e%2f`, `..%5c`), absolute paths, backslashes and null bytes to reach files outside the intended folder.
- Defences:
  - Don't build file paths from user input.
  - If you must, **decode once**, normalise, reject `..`, absolute paths and backslashes, and then **match against an allow-list**.
  - The deny list wins.
- Our allow-list is in docs/07-agent-console-security.md §5. The runnable example is `examples/allowlist.mjs`.

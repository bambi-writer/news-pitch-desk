# Netlify rate limiting in code (for Flint)

Source (retrieved 2026-12-12): https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/

- **Code-based rules work on all plans,** including Free. UI rules and the shared "per domain" limit are Enterprise only.
- Set limits in the function's exported `config`. **Function limits can't be set in `netlify.toml`.**
  ```js
  export const config = {
    path: "/api/login",
    rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] },
  };
  ```
- `windowSize` is in seconds, up to 180. When the limit is hit, the action is either:
  - block with **429** (the default), or
  - `action: "rewrite", to: "/rate-limited.html"`.
- On Free, aggregation is per IP + domain: each visitor gets their own limit, with no global cap.
- Rate limiting runs after DDoS, firewall and WAF rules. Counting happens off the request path, so it adds no latency.
- Redirects can also carry rate limits.

## For News Pitch Desk
- **Suggested limits:**
  - `/api/login`: 10 per 60 s.
  - `/api/console/*` (it calls Claude, which costs money): 20 per 60 s.
  - `/api/draft`: 30 per 60 s.
- A per-IP limit is not a lockout. Keep the app-level failed-login backoff in Blobs that Ruby specified.
- Scheduled functions have no public path, so they don't need limits.

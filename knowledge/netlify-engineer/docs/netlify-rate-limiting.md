# Netlify rate limiting in code (for Flint)

Source (retrieved 2026-12-12): https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/

- **Code-based rules work on all plans,** including Free. UI rules and the shared "per domain" limit are Enterprise only.
- Set limits in the function's exported `config`. **Function limits can't be set in `netlify.toml`.**
  ```js
  export const config = {
    path: ["/api/auth/login", "/api/auth/step-up", "/api/auth/logout"],
    rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] },
  };
  ```
- `windowSize` is in seconds, up to 180. When the limit is hit, the action is either:
  - block with **429** (the default), or
  - `action: "rewrite", to: "/rate-limited.html"`.
- On Free, aggregation is per IP + domain: each visitor gets their own limit, with no global cap.
- Rate limiting runs after DDoS, firewall and WAF rules. Counting happens off the request path, so it adds no latency.
- Redirects can also carry rate limits.

## One rule, several paths? (checked 2026-12-13, Flint's question)

Question: `auth-stepup.mts` serves three paths. If its `config` has one `rateLimit` and `path` is an array, does that count as **one** of our 2 Free-plan rules, and does the limit apply **across all three paths** (one shared counter) or **per path**?

What is confirmed:
- `path` accepts a string or an array (functions-limits-and-config.md, from the Functions configuration page, retrieved 2026-12-10) **[V]**.
- `rateLimit` is set per function in its exported `config`, and the Free plan allows 2 code-based rules per project (this note, from the rate-limiting page, retrieved 2026-12-12) **[V]**.

What is **not** confirmed **[U]**:
- Whether a function-level `rateLimit` counts as one rule regardless of how many paths the function has.
- Whether the counter is shared across the paths or kept per path.
- The docs page could not be re-fetched on 2026-12-13 (network policy blocked docs.netlify.com), and the notes we hold do not cover this case.

How to verify: on a Deploy Preview, set `windowLimit: 3, windowSize: 60` on a test function with two paths; send 2 requests to each path from one IP within a minute. A `429` on the 4th request means one shared counter; no `429` means per-path counters. Check the project's rate-limit page in the Netlify UI to see how many rules it reports.

Why it matters less than it seems:
- **Security does not depend on the answer.** The real brute-force defence is the shared failed-attempt counter in Blobs (checked before scrypt, capped backoff), which covers login and step-up together (docs/07 §3). Even per-path counting still limits each path to ~10/min/IP.
- **The rule budget might.** If each path counted as a separate rule, three paths would exceed the Free plan's 2. Fallback that needs no answer: give `auth-stepup.mts` **one path**, `/api/auth`, with the action in the JSON body (`{"action":"login"|"step-up"|"logout", ...}`). One function, one path, one rule.

## For News Pitch Desk
- **Rule 1 (changed 2026-12-13, Supabase Auth):** `auth-stepup.mts` (single path, e.g. `/api/auth/step-up`): ~10 per 60 s per IP. The earlier `auth-login.mts` is gone: Supabase handles sign-in and rate-limits it itself (plus optional CAPTCHA **[U on Free]**). A single path also removes the one-rule-several-paths question above for rule 1.
- **Rule 2:** `console-chat.mts` (`/api/console/chat`, it calls Claude, which costs money): 20 per 60 s per IP.
- **No third rule** (Free has 2). Approve, reject, pitch-draft and experts-import rely on in-app limits: session + CSRF, one request in flight, daily counters in Blobs; approve also needs a step-up token (docs/07 §7).
- A per-IP limit is not a lockout. Keep the app-level failed-attempt backoff in Blobs that Ruby specified.
- Scheduled functions have no public path, so they don't need limits.

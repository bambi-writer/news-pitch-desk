# Netlify Functions: limits, config object, rate limits

Sources (retrieved 2026-12-10):
- Configuration for functions: https://docs.netlify.com/build/functions/configuration/
- Functions API reference: https://docs.netlify.com/build/functions/api/

## Default limits (from the configuration page's table)

| Setting | Default | Can we change it? |
|---|---|---|
| Memory | 1024 MB | Yes (1024–4096 MB via `memory` or `vcpu`; billing scales with size) |
| Synchronous execution | **60 seconds** | No |
| Scheduled execution | **30 seconds** | No |
| Background execution | **15 minutes** | No |
| Buffered request/response payload | 6 MB (binary is Base64, so ~4.5 MB effective) | No |
| Streamed response payload | 20 MB | No |
| Background request/response payload | **256 KB** | No |

What this means for News Pitch Desk:
- Pitch drafting and console chat stream (20 MB cap, 60 s) so the owner sees text arrive.
- Scheduled scans have 30 s. They must only **kick off** a background function, never do the whole scan themselves.
- Background functions (scan, digest build) have 15 minutes but take a payload of at most 256 KB. Pass IDs, not data.

## Modern function shape (from the API reference)

```js
// netlify/functions/hello.mjs
export default async (req, context) => new Response("ok");
export const config = { path: "/api/hello", method: ["GET"] };
```

`config` fields we use:
- `path` (string or array) sets the URL route. Without it the function lives at `/.netlify/functions/<name>`.
- `method` limits which HTTP methods invoke the function.
- `preferStatic: true` runs the function only when no static file matches.
- `schedule` (cron) makes it a scheduled function. See the scheduled note.
- `background: true` makes it a background function. See the background note.
- `rateLimit` sets code-based rate limiting:
  - `windowLimit` is the number of requests allowed per window.
  - `windowSize` is the window length in seconds.
  - `aggregateBy` is `"ip"`, `"domain"` or both.
  - `action` is `"rate_limit"` (returns 429) or `"rewrite"` (with `to`).

## Context object
- `context.waitUntil(promise)` keeps the function running after the response is sent, without blocking it. It is available for deploys from 2025-03-20 on.
- Other `context` fields include `ip`, `geo`, `requestId`, `cookies`, `site` and `deploy`.
- Read secrets with `Netlify.env.get("NAME")` (or `process.env.NAME`), and only inside the function.

## Our usage rules
- Every outside call (Claude, GitHub, GDELT, FRED, Resend) goes through a Function. The browser never holds a key.
- On the Free plan we have **2 rate-limit rules** [U: re-check the plan page before launch]. Rule 1 (changed 2026-12-13, Supabase Auth): `auth-stepup.mts` (one path), ~10 per 60 s per IP; `auth-login.mts` no longer exists (Supabase handles sign-in). Rule 2: `console-chat.mts` (`/api/console/chat`), ~20 per 60 s per IP. Approve gets no Netlify rule; it relies on the step-up token and in-app limits (docs/07 §7). Whether one rule covers several paths is open: see `netlify-rate-limiting.md`.

---
name: netlify-functions
description: "Netlify Functions limits and patterns (sync, streaming, scheduled, background, rate limits). Use when writing or reviewing anything in netlify/functions."
user-invocable: false
---

# Netlify Functions

- **Limits [V]:** sync 60 s; streaming 60 s / 20 MB (one legacy page says 10 s: benchmark); **scheduled 30 s**; **background 15 min** (returns 202 immediately, no response body, retried after 1 then 2 min, payload ≤ 256 KB). Buffered payload 6 MB. Background functions are available on credit-based plans including **Free** (doc 05).
- **Pattern:** anything that may exceed ~20 s → scheduled or sync trigger that hands off to a background job; job writes status/results to Blobs; UI polls (doc 08).
- **Idempotency:** background jobs may be retried, so make them resumable and guard with an `onlyIfNew` run lock (e.g. `runs/<slot>`).
- **Schedules:** cron in the function `config.schedule`; treat times as UTC **[U]**. For ET times, schedule both DST candidates and check `America/New_York` in code, sending once per slot.
- **Rate limits:** `config.rateLimit` `{ windowLimit, windowSize ≤ 180, aggregateBy: ["ip","domain"] }`; **Free plan: 2 rules per project** (use them for login and chat); up to ~10 s enforcement lag; not settable in `netlify.toml` for functions [V].
- **Context:** `context.ip`, `cookies`, `requestId`, `waitUntil`.
- Never import secrets into front-end bundles; read `Netlify.env` / `process.env` inside functions only.
- Function inventory and file layout: doc 05.

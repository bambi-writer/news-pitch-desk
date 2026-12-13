# Claude API errors, rate limits and token counting (for Topaz)

Sources (retrieved 2026-12-12):
- https://platform.claude.com/docs/en/api/errors
- https://platform.claude.com/docs/en/api/rate-limits
- https://platform.claude.com/docs/en/build-with-claude/token-counting

## Errors
- Errors are JSON with `error.type`, `error.message` and a top-level `request_id`. Every response also has a `request-id` header. **Log the request ID, never the prompt.**
- **400 `invalid_request_error`:** also returned when *your own* spend limit is reached. The message starts "You have reached your specified API usage limits". Don't retry.
- **429 `rate_limit_error`:**
  - With a rate limit, wait at least `retry-after` seconds.
  - A tier **monthly spend cap** 429 has **no** `retry-after`, and retries keep failing until access resumes.
- **500 `api_error`:** don't retry if `x-should-retry: false`.
- **529 `overloaded_error`:** temporary; retry with backoff. A 503 carrying `overloaded_error` counts as a 5xx.
- The SDK obeys `retry-after`; otherwise it backs off exponentially from 0.5 s to 8 s. Without the SDK, follow `x-should-retry` and `retry-after` yourself, with a retry limit.

## Rate limits
- Measured per model class as RPM, input tokens per minute and output tokens per minute. Uses a **token bucket**, which refills continuously rather than resetting each minute.
- Our model families share the same per-tier limits. For example, Sonnet 5.5 and Haiku 5.5 at the lowest listed tier: 4,000 RPM, 2,000,000 input tokens/min, 400,000 output tokens/min [U: which tier our key lands in].

## Token counting
- `POST /v1/messages/count_tokens` takes the same input as a message (system, tools, messages).
- It is **free**, but has its own RPM limit.
- The count is an **estimate**.

## For News Pitch Desk
- Console chat streams through a 60-second function, so keep retries short: at most 2, and respect `retry-after` only if it fits the time left. Otherwise tell the owner "Busy. Try again in a minute."
- Our $10/month cap (owner, 2026-12-13) arrives as the **400** spend-limit error, not a 429. Never retry it; show **"AI paused: monthly limit reached"** and email nothing. A 429 without `retry-after` is not retried in a loop either.
- Use `count_tokens` before a large console request (a long diff) to stay under our per-request token cap.
- Example: `examples/claude-retry.mjs` holds the retry rule, with tests.

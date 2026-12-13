---
name: testing-automation
description: "Testing strategy and tools: unit, integration with mocked vendors, Playwright end-to-end, axe accessibility, CI. Use when writing tests or deciding whether a change is ready."
user-invocable: false
---

# Testing

- **Never call live vendor APIs in tests.** Use recorded fixtures/mocks for GDELT, FRED, Resend, OpenAlex, Claude (incl. SSE streams, `tool_use`, `max_tokens` truncation, errors) and GitHub (201, 409, 404, 422, 403).
- **Unit:** path allow-list + normalisation corpus; GDELT parsing (JSON vs HTML-200, 429); byline extraction fixtures; clustering, spike math; digest selection, one-send-per-slot across DST; Sunday Wrap-up (Missed vs Pitched, push-aheads only for live missed stories, dates only from FRED/calendar fixtures); CSV import validation; bearer/JWT verification (ES256 only, iss/aud, aal2), Fetch-Metadata/Origin guard, step-up token binding and TTL; rate-limit CAS.
- **Integration:** functions with `netlify dev` Blobs emulation or an etag-aware fake; background job retry/idempotency.
- **E2E (Playwright, `--trace off` by default):** ingest fixture → Today → story → draft pitch → copy; upload faculty CSV; digest job (mock clock) → email captured + inbox; Supabase login + TOTP → chat → proposal → Approve → commit to `main` recorded (GitHub mocked); install hint; offline fallback.
- **Accessibility:** axe on every page in CI; manual VoiceOver/TalkBack checklist per release.
- **Security tests:** prompt-injection set (headline trying to propose a change to `netlify.toml` must be blocked), secret scan, `npm audit`.
- QA reports a clear pass/fail with evidence for every proposed change before the owner approves.

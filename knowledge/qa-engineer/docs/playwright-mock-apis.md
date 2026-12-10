# Playwright: Mock APIs

Source (retrieved 2026-12-10): https://playwright.dev/docs/mock

- `await page.route('*/**/api/v1/fruits', route => route.fulfill({ json }))` intercepts matching requests and returns our data. **No request reaches the server.** Register routes **before** `page.goto`.
- **Modify** a real response: `const response = await route.fetch(); const json = await response.json(); ...; await route.fulfill({ response, json })`.
- **HAR replay:** `page.routeFromHAR('./hars/x.har', { url: '*/**/api/**', update: false })`.
  - With `update: true` it records instead.
  - Matching is strict on URL and method, and on the payload for POST.
- `page.routeWebSocket(url, ws => ...)` mocks WebSockets.

## Our rule: tests never call real vendors
- Mock `/api/*` at the browser.
- Inside function tests, inject a fake `fetch` for Claude, GitHub, GDELT, FRED and Resend.
- Never put real keys in CI. A test that needs a network call to a vendor is a bug.
- Fixtures to keep:
  - a GDELT HTML-200 error
  - a Claude `overloaded_error` mid-stream
  - a GitHub 409
  - a Resend 429
  - a "tragedy" story that must be flagged, not pitched
  - an article containing a prompt-injection string

# Tests

Never call live vendors. Everything runs against fakes: `tests/helpers/fake-blobs.mjs` (etag-aware Blobs) and the mock upstreams in `tests/mocks/`.

## Layout
- `tests/unit/<area>/*.test.mjs` unit tests (node:test, no network).
- `tests/mocks/server.mjs` mock upstream server (port 9999). Route modules: `supabase.mjs`, `github.mjs`, `anthropic.mjs`, `news.mjs` (a missing one is tolerated). `GET /__state` shows recorded requests, emails and commits; `POST /__reset` clears them.
- `tests/mocks/dev.env` fake env values for `netlify dev`.
- `tests/e2e/playwright.config.mjs` constants and the profile matrix. `tests/e2e/helpers/*` browser, auth, axe helpers.
- `tests/e2e/*.test.mjs` end-to-end tests: Playwright library + node:test (no `@playwright/test`). Trace is always off.

## Commands
```
npm test                                   # unit tests (Flint: see note below)
node --test "tests/unit/**/*.test.mjs"     # same, explicit glob
node --test tests/e2e/helpers/harness.test.mjs   # harness self-test (no app needed)

# full e2e (two terminals)
npm run dev:mock                           # mock upstreams on :9999 + netlify dev on :8888
node --test "tests/e2e/**/*.test.mjs"      # e2e against http://localhost:8888
```
Env knobs: `E2E_BASE_URL` (default `http://localhost:8888`), `MOCK_UPSTREAM_BASE` (default `http://127.0.0.1:9999`), `E2E_PROFILES=iphone15-light,pixel7-dark` to narrow the matrix, `AXE_PATH` to point at an axe build.

Note: on Node 22, `node --test <directory>` fails ("Cannot find module"). Use a glob in quotes.

## Device matrix
iPhone 15 and Pixel 7, each light and dark, reduced motion on, timezone America/New_York; desktop is a smoke run. WebKit is NOT installed here, so "iPhone" runs are Chromium with the iPhone 15 descriptor. Real Safari, VoiceOver and TalkBack rows are **[U]**: verify manually per release with the checklist in doc 09 and `docs/pwa-install-checklist.md`.

## Rules
- Test data is fictional. Tests target `test-owner/test-repo` on the mock GitHub only.
- No secrets in tests. The Supabase URL is a placeholder.
- axe: 0 serious or critical on every page; automated checks are not a substitute for manual VoiceOver/TalkBack.

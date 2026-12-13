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
node --test --test-concurrency=1 "tests/e2e/**/*.test.mjs"   # e2e against http://localhost:8888 (concurrency 1: files share one mock server)
```
Env knobs: `E2E_BASE_URL` (default `http://localhost:8888`), `MOCK_UPSTREAM_BASE` (default `http://127.0.0.1:9999`), `E2E_PROFILES=iphone15-light,pixel7-dark` to narrow the matrix, `AXE_PATH` to point at an axe build.

Note: on Node 22, `node --test <directory>` fails ("Cannot find module"). Use a glob in quotes.

## Device matrix
iPhone 15 and Pixel 7, each light and dark, reduced motion on, timezone America/New_York; desktop is a smoke run. WebKit is NOT installed here, so "iPhone" runs are Chromium with the iPhone 15 descriptor. Real Safari, VoiceOver and TalkBack rows are **[U]**: verify manually per release with the checklist in doc 09 and `docs/pwa-install-checklist.md`.

## Rules
- Test data is fictional. Tests target `test-owner/test-repo` on the mock GitHub only.
- No secrets in tests. The Supabase URL is a placeholder.
- axe: 0 serious or critical on every page; automated checks are not a substitute for manual VoiceOver/TalkBack.

## E2E files and what they cover (Wave 2; written against docs/screens-v1.md, not yet run)
- `pages.e2e.test.mjs` Today, Story, Draft (0 Resend calls, no Send wording), sensitive story, Coming up, How it works, Resources links, /guide/, header and footer. Data endpoints are routed from `helpers/fixtures.mjs`.
- `access.e2e.test.mjs` role `user` (No access yet, 0 data requests, 403 on every endpoint), 401 with no token, aal1 super_admin, mid-session demotion.
- `auth.e2e.test.mjs` log in plus code, wrong password, Google PKCE, two-step QR with zero CSP violations, sign out, storage, allowed origins, Supabase down, sign-ups closed, no secret in bundle.
- `console.e2e.test.mjs` 13 agents, chat, proposal diff, Approve (one commit in test-owner/test-repo, trailers, replay refused), wrong code, sheet accessibility, stale 409, deny-listed path, AI paused, Reject. Real functions plus mock Anthropic, GitHub and Supabase.
- `pwa.e2e.test.mjs` manifest, service worker scope, offline page, install hint.
- `demo.e2e.test.mjs` public `/demo` page signed out: Today → Story → Draft pitch on made-up data, banner on every screen, zero `/api` and Supabase requests, axe, iPhone layout. Needs only the static site (`node tests/e2e/helpers/devserver.mjs`).
- `a11y-layout.e2e.test.mjs` axe on every page and state, CSP header on every page, no inline script/style, iPhone layout, focus not obscured, forced colours.
Console and PWA run on a reduced profile set (iphone15-light, pixel7-dark, desktop-light / iphone15-light, pixel7-dark); the rest run on all five.

## When `netlify dev` cannot start (sandbox: Edge Functions helper download blocked)
Run three things instead (use `NODE_OPTIONS=` empty for the functions child; the sandbox value `--use-openssl-ca` breaks Netlify's function workers):
1. mock upstreams on :9999 (`node tests/mocks/server.mjs`) with `tests/mocks/dev.env` values in the functions' env;
2. `netlify functions:serve --port 8890 --offline` (env from `tests/mocks/dev.env`);
3. `node tests/e2e/helpers/devserver.mjs`, a stand-in for the static site on :8888 (reads `netlify.toml` headers at start, SPA fallback, proxies `/api/*` and `/.netlify/*` to :8890). Restart it after any `netlify.toml` change.
Header and redirect ORDER on a real Netlify deploy stays **[U]**.
E2E wipes the local Blobs emulation (`.netlify/blobs-serve/entries`) before every test (sessions, AI-paused flag, monthly approve cap persist there otherwise).

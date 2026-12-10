# Knowledge: mobile-pwa-expert

MDN installability and service workers; web.dev install prompt; the iOS Add to Home Screen path.

The agent reads **every file** in this folder before answering and prefers it over memory (see the "Before you answer" section in `.claude/agents/mobile-pwa-expert.md`).

Notes in `docs/` are summaries of official documentation, each with its source link and retrieval date (2026-12-10). Anything not confirmed by the source is marked **[U]**.

## docs/

- [`docs/mdn-making-pwas-installable.md`](docs/mdn-making-pwas-installable.md): MDN: Making PWAs installable
- [`docs/mdn-service-workers.md`](docs/mdn-service-workers.md): MDN: Using Service Workers
- [`docs/webdev-install-prompt-ios-android.md`](docs/webdev-install-prompt-ios-android.md): web.dev: Installation prompt (Android, desktop) and the iOS path

## examples/

- [`examples/cache-policy.mjs`](examples/cache-policy.mjs): The decision function used inside sw.js `fetch` handler. Pure so it can be unit-tested in Node.
- [`examples/cache-policy.test.mjs`](examples/cache-policy.test.mjs): cache-policy.test.mjs
- [`examples/install-hint.mjs`](examples/install-hint.mjs): Which install help to show. Inputs come from navigator.userAgent, matchMedia and whether
- [`examples/install-hint.test.mjs`](examples/install-hint.test.mjs): install-hint.test.mjs
- [`examples/manifest.test.mjs`](examples/manifest.test.mjs): Checks the example manifest against MDN's Chromium installability list.
- [`examples/manifest.webmanifest`](examples/manifest.webmanifest): manifest.webmanifest

## Run the examples

From the repository root:

```bash
node --test knowledge/mobile-pwa-expert/examples/cache-policy.test.mjs
node --test knowledge/mobile-pwa-expert/examples/install-hint.test.mjs
node --test knowledge/mobile-pwa-expert/examples/manifest.test.mjs
```

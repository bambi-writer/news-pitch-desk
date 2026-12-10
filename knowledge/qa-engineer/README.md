# Knowledge: qa-engineer

Playwright writing tests, API mocking, accessibility testing with axe.

The agent reads **every file** in this folder before answering and prefers it over memory (see the "Before you answer" section in `.claude/agents/qa-engineer.md`).

Notes in `docs/` are summaries of official documentation, each with its source link and retrieval date (2026-12-10). Anything not confirmed by the source is marked **[U]**.

## docs/

- [`docs/playwright-accessibility-testing.md`](docs/playwright-accessibility-testing.md): Playwright: Accessibility testing with axe
- [`docs/playwright-mock-apis.md`](docs/playwright-mock-apis.md): Playwright: Mock APIs
- [`docs/playwright-writing-tests.md`](docs/playwright-writing-tests.md): Playwright: writing tests, locators, assertions

## examples/

- [`examples/fixtures/today.html`](examples/fixtures/today.html): today.html
- [`examples/today.e2e.test.mjs`](examples/today.e2e.test.mjs): Runnable twin of a Playwright Test spec, using the `playwright` library + node:test so it runs
- [`examples/today.spec.ts`](examples/today.spec.ts): The same checks written for the Playwright Test runner (what the app repo will use once

## Run the examples

From the repository root:

```bash
node --test knowledge/qa-engineer/examples/today.e2e.test.mjs
```

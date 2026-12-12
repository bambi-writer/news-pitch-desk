# Knowledge: api-integration-expert

GDELT DOC 2.0 (replaces Open-Meteo), FRED release dates, Resend send-email.

The agent reads **every file** in this folder before answering and prefers it over memory (see the "Before you answer" section in `.claude/agents/api-integration-expert.md`).

Notes in `docs/` are summaries of official documentation, each with its source link and retrieval date (2026-12-10 or 2026-12-12). Anything not confirmed by the source is marked **[U]**.

## docs/

- [`docs/fred-releases.md`](docs/fred-releases.md): FRED API: release dates (for scheduled economic data)
- [`docs/gdelt-doc-api.md`](docs/gdelt-doc-api.md): GDELT DOC 2.0 API (our news source; replaces Open-Meteo)
- [`docs/gdelt-terms-of-use.md`](docs/gdelt-terms-of-use.md): GDELT terms of use and attribution (for Jade)
- [`docs/openalex-authors.md`](docs/openalex-authors.md): OpenAlex authors API (optional faculty enrichment, for Jade)
- [`docs/resend-send-email.md`](docs/resend-send-email.md): Resend: send email (digests only, to the owner only)
- [`docs/resend-verified-domains.md`](docs/resend-verified-domains.md): Resend: verified sending domains (for Jade)

## examples/

- [`examples/fred.mjs`](examples/fred.mjs): FRED release calendar -> upcoming push-ahead hooks for the next N days.
- [`examples/fred.test.mjs`](examples/fred.test.mjs)
- [`examples/gdelt.mjs`](examples/gdelt.mjs): GDELT DOC 2.0 client for one beat. Pure functions + an injectable fetch so it runs on fixtures.
- [`examples/gdelt.test.mjs`](examples/gdelt.test.mjs)
- [`examples/resend.mjs`](examples/resend.mjs): Build and send one digest email to the owner via Resend. Never sends to anyone else.
- [`examples/resend.test.mjs`](examples/resend.test.mjs)

## Run the examples

From the repository root:

```bash
node --test knowledge/api-integration-expert/examples/fred.test.mjs
node --test knowledge/api-integration-expert/examples/gdelt.test.mjs
node --test knowledge/api-integration-expert/examples/resend.test.mjs
```

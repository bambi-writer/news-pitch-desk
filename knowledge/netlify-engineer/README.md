# Knowledge: netlify-engineer

Netlify functions (config, limits, scheduled, background), Blobs, environment variables, headers.

The agent reads **every file** in this folder before answering and prefers it over memory (see the "Before you answer" section in `.claude/agents/netlify-engineer.md`).

Notes in `docs/` are summaries of official documentation, each with its source link and retrieval date (2026-12-10). Anything not confirmed by the source is marked **[U]**.

## docs/

- [`docs/blobs.md`](docs/blobs.md): Netlify Blobs (what the Netlify engineer needs)
- [`docs/env-vars-and-headers.md`](docs/env-vars-and-headers.md): Environment variables and custom headers
- [`docs/functions-limits-and-config.md`](docs/functions-limits-and-config.md): Netlify Functions: limits, config object, rate limits
- [`docs/scheduled-and-background.md`](docs/scheduled-and-background.md): Scheduled and background functions

## examples/

- [`examples/digest-slot.mjs`](examples/digest-slot.mjs): Decide which digest (if any) a half-hourly scheduled run should send, in America/New_York.
- [`examples/digest-slot.test.mjs`](examples/digest-slot.test.mjs): digest-slot.test.mjs
- [`examples/netlify.toml`](examples/netlify.toml): Example netlify.toml for News Pitch Desk (Free plan).
- [`examples/validate-netlify-toml.py`](examples/validate-netlify-toml.py): Validate the example netlify.toml: parses, has a schedule, has CSP. Run: python3 validate-netlify-toml.py"""

## Run the examples

From the repository root:

```bash
node --test knowledge/netlify-engineer/examples/digest-slot.test.mjs
python3 knowledge/netlify-engineer/examples/validate-netlify-toml.py
```

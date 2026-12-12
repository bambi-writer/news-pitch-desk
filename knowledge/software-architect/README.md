# Knowledge: software-architect

Netlify limits and Blobs semantics, Claude API facts, idempotent background jobs.

The agent reads **every file** in this folder before answering and prefers it over memory (see the "Before you answer" section in `.claude/agents/software-architect.md`).

Notes in `docs/` are summaries of official documentation, each with its source link and retrieval date (2026-12-10 or 2026-12-12). Anything not confirmed by the source is marked **[U]**.

## docs/

- [`docs/claude-api-design-notes.md`](docs/claude-api-design-notes.md): Claude API facts the architecture depends on
- [`docs/claude-prompt-caching-and-batches.md`](docs/claude-prompt-caching-and-batches.md): Claude prompt caching and Message Batches (for Onyx)
- [`docs/netlify-platform-constraints.md`](docs/netlify-platform-constraints.md): Platform constraints that shape the architecture

## examples/

- [`examples/design-note-approve-flow.md`](examples/design-note-approve-flow.md): Example 1: Design note: Approve flow (format every design note follows)
- [`examples/fake-blobs.mjs`](examples/fake-blobs.mjs): In-memory stand-in with the same write semantics as Netlify Blobs set/setJSON
- [`examples/idempotent-run.mjs`](examples/idempotent-run.mjs): Patterns for background-function retries (Netlify retries after 1 min, then 2 min):
- [`examples/idempotent-run.test.mjs`](examples/idempotent-run.test.mjs)

## Run the examples

From the repository root:

```bash
node --test knowledge/software-architect/examples/idempotent-run.test.mjs
```

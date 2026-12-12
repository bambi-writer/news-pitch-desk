# Knowledge: media-relations-strategist

PRSA Code of Ethics, Claude prompting and structured outputs, our scoring contract, model pitch and push-ahead.

The agent reads **every file** in this folder before answering and prefers it over memory (see the "Before you answer" section in `.claude/agents/media-relations-strategist.md`).

Notes in `docs/` are summaries of official documentation, each with its source link and retrieval date (2026-12-10 or 2026-12-12). Anything not confirmed by the source is marked **[U]**.

## docs/

- [`docs/claude-prompting-and-structured-outputs.md`](docs/claude-prompting-and-structured-outputs.md): Claude prompting best practices and structured outputs (for scoring and drafting prompts)
- [`docs/newsjacking-scoring-rubric.md`](docs/newsjacking-scoring-rubric.md): House scoring contract (internal; from docs/01-use-case-newsjacking.md §5–6)
- [`docs/owner-provided/README.md`](docs/owner-provided/README.md): Owner-provided materials for Charlene
- [`docs/owner-provided/fau-media-policy.md`](docs/owner-provided/fau-media-policy.md): FAU media policy and house style (owner-provided)
- [`docs/owner-provided/past-pitches.md`](docs/owner-provided/past-pitches.md): Past pitches that earned coverage (owner-provided)
- [`docs/prsa-code-of-ethics.md`](docs/prsa-code-of-ethics.md): PRSA Code of Ethics (applied to newsjacking)

## examples/

- [`examples/sample-pitch.md`](examples/sample-pitch.md): Example 2: A good pitch draft (what the app produces for the owner to edit and send)
- [`examples/score-schema.json`](examples/score-schema.json)
- [`examples/sunday-wrapup-push-ahead.md`](examples/sunday-wrapup-push-ahead.md): Example 3: Sunday Wrap-up push-ahead (owner definition, 2026-12-10)
- [`examples/validate-score.mjs`](examples/validate-score.mjs): Validate Haiku's scoring JSON (doc 01 §5) and compute the combined rank (doc 01 §5/§6).
- [`examples/validate-score.test.mjs`](examples/validate-score.test.mjs)

## Run the examples

From the repository root:

```bash
node --test knowledge/media-relations-strategist/examples/validate-score.test.mjs
```

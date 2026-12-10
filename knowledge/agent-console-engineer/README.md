# Knowledge: agent-console-engineer

Claude Messages API, models, streaming, tool use, stop reasons; GitHub contents and commits APIs.

The agent reads **every file** in this folder before answering and prefers it over memory (see the "Before you answer" section in `.claude/agents/agent-console-engineer.md`).

Notes in `docs/` are summaries of official documentation, each with its source link and retrieval date (2026-12-10). Anything not confirmed by the source is marked **[U]**.

## docs/

- [`docs/claude-messages-and-models.md`](docs/claude-messages-and-models.md): Claude Messages API and models
- [`docs/claude-streaming.md`](docs/claude-streaming.md): Streaming Messages (SSE)
- [`docs/claude-tool-use.md`](docs/claude-tool-use.md): Tool use (client tools)
- [`docs/github-contents-and-commits.md`](docs/github-contents-and-commits.md): GitHub REST: repository contents and commits

## examples/

- [`examples/allowlist.mjs`](examples/allowlist.mjs): Copy of knowledge/security-expert/examples/allowlist.mjs (the security expert owns the rules).
- [`examples/fixtures/stream.sse`](examples/fixtures/stream.sse): stream.sse
- [`examples/github-approve.mjs`](examples/github-approve.mjs): The Approve path: optimistic-concurrency commit of ONE allow-listed file to main.
- [`examples/github-approve.test.mjs`](examples/github-approve.test.mjs): github-approve.test.mjs
- [`examples/sse.mjs`](examples/sse.mjs): Incremental parser for Claude's streaming Messages API (SSE). Chunks may split events anywhere.
- [`examples/sse.test.mjs`](examples/sse.test.mjs): sse.test.mjs
- [`examples/tool-loop.mjs`](examples/tool-loop.mjs): Console tool loop. propose_change only stores a proposal; it can never commit.
- [`examples/tool-loop.test.mjs`](examples/tool-loop.test.mjs): tool-loop.test.mjs

## Run the examples

From the repository root:

```bash
node --test knowledge/agent-console-engineer/examples/github-approve.test.mjs
node --test knowledge/agent-console-engineer/examples/sse.test.mjs
node --test knowledge/agent-console-engineer/examples/tool-loop.test.mjs
```

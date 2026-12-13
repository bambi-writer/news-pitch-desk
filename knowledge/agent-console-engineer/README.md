# Knowledge: agent-console-engineer

Claude Messages API, models, streaming, tool use, stop reasons; GitHub contents and commits APIs.

The agent reads **every file** in this folder before answering and prefers it over memory (see the "Before you answer" section in `.claude/agents/agent-console-engineer.md`).

Notes in `docs/` are summaries of official documentation, each with its source link and retrieval date (2026-12-10 or 2026-12-12). Anything not confirmed by the source is marked **[U]**.

## docs/

- [`docs/claude-errors-rate-limits-token-counting.md`](docs/claude-errors-rate-limits-token-counting.md): Claude API errors, rate limits and token counting (for Topaz)
- [`docs/claude-messages-and-models.md`](docs/claude-messages-and-models.md): Claude Messages API and models
- [`docs/claude-streaming.md`](docs/claude-streaming.md): Streaming Messages (SSE)
- [`docs/claude-tool-use.md`](docs/claude-tool-use.md): Tool use (client tools)
- [`docs/github-contents-and-commits.md`](docs/github-contents-and-commits.md): GitHub REST: repository contents and commits
- [`docs/github-rest-rate-limits.md`](docs/github-rest-rate-limits.md): GitHub REST API rate limits (for Topaz)

## examples/

- [`examples/allowlist.mjs`](examples/allowlist.mjs): Copy of knowledge/security-expert/examples/allowlist.mjs (the security expert owns the rules).
- [`examples/allowlist.test.mjs`](examples/allowlist.test.mjs): mirror of the security expert's allow-list tests.
- [`examples/approve-cap.mjs`](examples/approve-cap.mjs): monthly approve cap (10 per calendar month, New York time, key `approvals/<YYYY-MM>`; owner 2026-12-13, was 20/day); only commits that go live keep a slot.
- [`examples/approve-cap.test.mjs`](examples/approve-cap.test.mjs)
- [`examples/claude-retry.mjs`](examples/claude-retry.mjs): Decide whether to retry a failed Claude API call, per platform.claude.com/docs/en/api/errors
- [`examples/claude-retry.test.mjs`](examples/claude-retry.test.mjs)
- [`examples/github-approve.mjs`](examples/github-approve.mjs): The Approve path: commit ONE allow-listed file to main with the stored baseSha (409 → stale); sanitised summary, roster-only agent name (13 agents; `rosterFromAgentFiles()` derives the roster from `.claude/agents/*.md` and a test keeps the two equal), and the reconcile step (final trailer block + blob SHA, > 90 s).
- [`examples/github-approve.test.mjs`](examples/github-approve.test.mjs)
- [`examples/sse.mjs`](examples/sse.mjs): Incremental parser for Claude's streaming Messages API (SSE). Chunks may split events anywhere.
- [`examples/sse.test.mjs`](examples/sse.test.mjs)
- [`examples/tool-loop.mjs`](examples/tool-loop.mjs): Console tool loop. propose_change only stores a proposal; it can never commit.
- [`examples/tool-loop.test.mjs`](examples/tool-loop.test.mjs)

## Run the examples

From the repository root:

```bash
node --test knowledge/agent-console-engineer/examples/allowlist.test.mjs
node --test knowledge/agent-console-engineer/examples/github-approve.test.mjs
node --test knowledge/agent-console-engineer/examples/sse.test.mjs
node --test knowledge/agent-console-engineer/examples/tool-loop.test.mjs
node --test knowledge/agent-console-engineer/examples/claude-retry.test.mjs
node --test knowledge/agent-console-engineer/examples/approve-cap.test.mjs
```

# Knowledge: orchestrator

Claude Code subagent patterns (parallel, chaining, nesting, concurrency) and this project's gates and rules.

The agent reads **every file** in this folder before answering and prefers it over memory (see the "Before you answer" section in `.claude/agents/orchestrator.md`).

Notes in `docs/` are summaries of official documentation, each with its source link and retrieval date (2026-12-10 or 2026-12-12). Anything not confirmed by the source is marked **[U]**.

## docs/

- [`docs/claude-code-agent-teams.md`](docs/claude-code-agent-teams.md): Claude Code agent teams vs subagents (for Jasper)
- [`docs/claude-code-hooks-for-gates.md`](docs/claude-code-hooks-for-gates.md): Claude Code hooks: enforcing the team's gates (for Jasper)
- [`docs/claude-code-subagent-patterns.md`](docs/claude-code-subagent-patterns.md): Claude Code subagents: patterns the orchestrator uses
- [`docs/project-rules-for-planning.md`](docs/project-rules-for-planning.md): Project rules the orchestrator must plan around

## examples/

- [`examples/handoff-note.md`](examples/handoff-note.md): Example 2: An expert's handoff note (expert → orchestrator)
- [`examples/parallel-wave-plan.md`](examples/parallel-wave-plan.md): Example 3: Wave plan for "build the Today screen" (parallel where independent)
- [`examples/task-brief.md`](examples/task-brief.md): Example 1: A self-contained task brief (orchestrator → expert)

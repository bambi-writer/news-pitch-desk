# Claude Code subagent files: frontmatter reference

Source (retrieved 2026-12-10): https://code.claude.com/docs/en/sub-agents

- A project subagent is a Markdown file in `.claude/agents/`: YAML frontmatter between `---` markers, then the system prompt.
- **Only `name` and `description` are required.**
- Multi-word fields use **camelCase** (`maxTurns`, `disallowedTools`).
- Unknown top-level fields aren't applied. Find typos with `claude --debug` and search the log for "does not recognize or apply".

| Field | Notes |
|---|---|
| `name` | Unique, ≤256 characters, no `:`. The filename doesn't have to match |
| `description` | When Claude should delegate to this agent |
| `tools` | A comma list or YAML list. Omit it to inherit everything. If no entry resolves, the agent usually fails to launch |
| `disallowedTools` | Removed from the inherited or listed tools |
| `model` | `sonnet`, `opus`, `haiku`, `fable`, a full ID such as `claude-opus-5-5`, or `inherit` |
| `permissionMode` | `default`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`, `plan` |
| `maxTurns` | At the limit the output returns marked partial, and can be resumed |
| `skills` | **Preloads the full skill content** at startup, for up to the first 32 distinct names. Skills with `disable-model-invocation: true` can't be preloaded |
| `mcpServers`, `hooks`, `memory` (`user`/`project`/`local`), `background`, `effort`, `isolation: worktree` | Optional |
| `omitClaudeMd` | Starts without CLAUDE.md. **We never set it**, because our rules live there |
| `color` | `red`, `blue`, `green`, `yellow`, `purple`, `orange`, `pink`, `cyan` |
| `initialPrompt` | Used when the agent runs as the main session (`claude --agent orchestrator`) |

## Project conventions (docs/expert-roster.md)
- Give each agent least-privilege `tools`. **Only the orchestrator gets `Agent`.** The security-expert is review-only (no Write/Edit).
- Keep `skills:` identical to the roster's skills matrix.
- `personality:` is our own documentation field, and Claude Code ignores it.
- JSON-quote descriptions, because a `: ` inside an unquoted YAML value breaks parsing.
- Every agent body has these sections:
  - role
  - **Before you answer** (read `knowledge/<agent-name>/` first)
  - **Always** (project rules)
  - **What to return to the orchestrator**

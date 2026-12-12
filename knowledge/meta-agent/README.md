# Knowledge: meta-agent

Claude Code subagent and skill file formats, plus a validator for .claude/.

The agent reads **every file** in this folder before answering and prefers it over memory (see the "Before you answer" section in `.claude/agents/meta-agent.md`).

Notes in `docs/` are summaries of official documentation, each with its source link and retrieval date (2026-12-10 or 2026-12-12). Anything not confirmed by the source is marked **[U]**.

## docs/

- [`docs/claude-code-memory-and-hooks.md`](docs/claude-code-memory-and-hooks.md): CLAUDE.md, auto memory and hooks (for Opal)
- [`docs/claude-evals-success-criteria.md`](docs/claude-evals-success-criteria.md): Success criteria and evals for agents and prompts (for Opal)
- [`docs/skill-frontmatter.md`](docs/skill-frontmatter.md): Claude Code skills: SKILL.md reference
- [`docs/subagent-frontmatter.md`](docs/subagent-frontmatter.md): Claude Code subagent files: frontmatter reference

## examples/

- [`examples/example-agent.md`](examples/example-agent.md)
- [`examples/example-skill/SKILL.md`](examples/example-skill/SKILL.md): Reviewing a beats.json change
- [`examples/example-skill/reference.md`](examples/example-skill/reference.md): beats.json IDs (from docs/02-news-data-gdelt.md)
- [`examples/validate_claude_config.py`](examples/validate_claude_config.py): """Validate .claude/agents/*.md and .claude/skills/*/SKILL.md frontmatter against the Claude Code docs

## Run the examples

From the repository root:

```bash
python3 knowledge/meta-agent/examples/validate_claude_config.py
```

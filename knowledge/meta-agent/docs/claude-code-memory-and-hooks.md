# CLAUDE.md, auto memory and hooks (for Opal)

Sources (retrieved 2026-12-12):
- https://code.claude.com/docs/en/memory
- https://code.claude.com/docs/en/hooks

## CLAUDE.md and memory
- **CLAUDE.md:** you write it; it holds instructions and rules. It loads into every session at project, user or org scope.
- **Auto memory:** Claude writes it from your corrections. It is per repository; up to the first 200 lines or 25 KB of `MEMORY.md` loads.
- Both are **context, not enforced configuration**. To block an action regardless of what Claude decides, use a `PreToolUse` hook.
- Write instructions that are concrete and checkable. For example, "Run `npm test` before committing", not "Test your changes".
- **Target under 200 lines per CLAUDE.md.** Longer files reduce adherence. Move path-specific rules into `.claude/rules/` with path scopes.
- Contradicting instructions make Claude pick one arbitrarily, so review CLAUDE.md, nested CLAUDE.md files, rules and agents together.
- `/doctor prompt-audit` checks instruction files, skills and subagents for stale or conflicting content.
- `@path/to/file` imports another file, up to four hops deep. Text inside backticks is not imported.
- `CLAUDE.local.md` holds private per-project notes (gitignored).

## Hooks in agent and skill frontmatter
- A subagent or skill can declare `hooks:` in its YAML, in the same format as `settings.json`. They run only while that agent or skill is active.
- Exit 2 blocks on events that can block; exit 0 applies any JSON output.
- Hooks run shell commands, so every new hook needs Ruby's (security) review.

## For News Pitch Desk
- Our CLAUDE.md is ~60 lines; keep it under 200. Put detail in `docs/` and skills, as we do now.
- The validator (`examples/validate_claude_config.py`) checks frontmatter. It does not check hooks, so add a check if we adopt them.

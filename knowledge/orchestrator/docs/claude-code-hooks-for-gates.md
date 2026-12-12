# Claude Code hooks: enforcing the team's gates (for Jasper)

Source (retrieved 2026-12-12): https://code.claude.com/docs/en/hooks

- A hook is a command (or HTTP call, prompt, or agent) that Claude Code runs at a lifecycle event. Events include `PreToolUse`, `PostToolUse`, `SubagentStart`, `SubagentStop`, `TaskCompleted`, `Stop`, `SessionStart`, `PreCompact`.
- Where hooks live:
  - `.claude/settings.json` (project, committed).
  - `.claude/settings.local.json` (project, not committed).
  - `~/.claude/settings.json` (user; **cloud sessions don't read it**).
  - Plugin `hooks/hooks.json`.
  - Skill or subagent **frontmatter**.
- Exit codes:
  - **0** = success, and any JSON it prints is applied.
  - **2** = blocking error; on events that can block (e.g. `PreToolUse`), the action stops and stderr is the reason.
  - Any other code = non-blocking error; the action goes ahead.
- Hooks in a subagent's frontmatter run only while that subagent runs. A `Stop` hook there becomes `SubagentStop`.
- Project subagent frontmatter hooks run only after the folder is trusted.
- CLAUDE.md is guidance, not enforcement: "to block an action regardless of what Claude decides, use a PreToolUse hook" (memory docs).

## For News Pitch Desk
- Good candidates, to **propose to the owner** (not yet adopted):
  - A `PreToolUse` hook on `Bash` that blocks `git push` to `main` without explicit approval.
  - A `PreToolUse` hook on `Write|Edit` that refuses files outside the allow-list or any `.env` file.
  - A `SubagentStop` hook that runs `node --test` after the QA agent finishes.
- Opal (meta-agent) writes hook config; Ruby (security) reviews it, because hooks run shell commands.

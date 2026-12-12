# Claude Code agent teams vs subagents (for Jasper)

Source (retrieved 2026-12-12): https://code.claude.com/docs/en/agent-teams

- **Subagents** run in their own context and return a result to the caller. The main agent manages all the work. They cost fewer tokens because only a summary comes back.
- **Agent teams** are several full Claude Code sessions that share a task list and message each other directly. They cost much more, because each teammate is a separate Claude instance.
- Agent teams are **off by default**; turn them on with the `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` setting. They need an interactive session, so `claude -p` and Agent SDK runs never spawn teammates.
- Teams are worth it for research and review, independent new modules, debugging competing hypotheses, and cross-layer work. They are a poor fit for sequential tasks, edits to the same file, or work with many dependencies.
- If a teammate is spawned from a subagent definition, it **uses** the definition's `tools`, `model` and body. It **ignores** the definition's `skills`; teammates load skills from project and user settings.
- Teammates start in the lead's permission mode. You can't set a per-teammate mode at spawn time.
- Best practices: give each teammate enough context, keep teams small, size tasks so each teammate owns separate files, and wait for teammates to finish before you summarise.

## For News Pitch Desk
- **Keep the current model:** Jasper delegates to subagents and routes every handoff (CLAUDE.md, rule 3). Experts do not message each other. That way one place sees every change before security, QA and owner gates.
- **When a team might help:** a large *read-only* review, such as security, QA and architect reviewing the same diff at once. Ask the owner first: teams use far more tokens, and our skills preload would not apply.

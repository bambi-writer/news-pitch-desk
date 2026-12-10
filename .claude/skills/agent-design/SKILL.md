---
name: agent-design
description: "How to write and improve this project's Claude Code subagents and skills: frontmatter, prompts, least-privilege tools, model choice, evaluation. Use when creating or editing anything in .claude/."
user-invocable: false
---

# Agent design

- **Subagents** live in `.claude/agents/<name>.md`: YAML frontmatter (`name`, `description` required; `tools`, `model`, `skills`, `color` optional) then the system prompt [V]. Unknown fields are ignored by Claude Code; this project adds `personality:` (read by the Agent Console, ignored by Claude Code).
- **Skills** live in `.claude/skills/<skill-name>/SKILL.md` with `name` and `description`; reference skills here set `user-invocable: false`. Listing a skill in an agent's `skills:` **preloads its full content** at startup (max 32); skills with `disable-model-invocation: true` cannot be preloaded [V].
- Don't name a project skill after a bundled one (e.g. `claude-api`), since the project skill would replace it.
- **Least privilege:** give each agent only the tools it needs. Only `orchestrator` lists `Agent`, so specialists cannot spawn each other and all handoffs go through the orchestrator. Reviewers (security, QA review passes) don't need `Write`.
- Model choice: `opus` for planning/security-critical roles, `sonnet` for the rest (doc `expert-roster.md`).
- Descriptions say *when to delegate* in one or two sentences; prompts state responsibilities, inputs expected, outputs to return (summary + files changed + open questions), and boundaries.
- Keep skills concise; every preloaded line costs tokens on every run.
- Evaluate: give each agent 2-3 representative tasks, check outputs against its definition of done, and revise. Record changes in the agent file's history section.
- Agent files are outside the Agent Console's write allow-list: changes to `.claude/**` are made by the team in Claude Code, reviewed by the owner.

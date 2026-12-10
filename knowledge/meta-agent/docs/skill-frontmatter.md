# Claude Code skills: SKILL.md reference

Source (retrieved 2026-12-10): https://code.claude.com/docs/en/skills

- A project skill lives at `.claude/skills/<skill-name>/SKILL.md`. The folder name becomes the command name. A project skill **overrides a bundled skill with the same name**, which is why ours is `claude-api-usage`, not `claude-api`.
- Frontmatter:
  - `name`: optional, defaults to the directory name.
  - `description`: recommended. Put the key use case first.
  - `when_to_use`: appended to the description. Together they are capped at **1,536 characters** in the listing.
  - `argument-hint`, `arguments`.
  - `disable-model-invocation: true`: manual `/name` only, and **can't be preloaded into subagents**.
  - **`user-invocable: false`**: hidden from the `/` menu. Use it for background knowledge, as all 20 of ours are.
  - `allowed-tools` / `disallowed-tools`, `model`, `effort`.
  - `context: fork` with `agent`: runs the skill in a subagent.
  - `hooks`, `paths`.
- **Keep `SKILL.md` under 500 lines.** Move detailed reference material into supporting files in the same folder, and reference them from SKILL.md so Claude knows when to load each one.
- Skills vs subagents: skills are reusable instructions in the *current* context. Subagents are isolated contexts with their own tools. `skills:` on an agent preloads them.

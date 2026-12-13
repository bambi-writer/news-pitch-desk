# Agent knowledge

Each agent in `.claude/agents/` has its own folder here. Agent names, models and personalities are listed in [docs/agent-brains.md](../docs/agent-brains.md). Every agent file has a **"Before you answer"** section that tells the agent to read its whole folder first and prefer it over memory.

```
knowledge/<agent-name>/
  README.md    index of the folder and how to run its examples
  docs/        reference notes from official documentation, each with its source link and retrieval date
  examples/    2–3 small, correct worked examples of what good looks like in this project
```

| Agent | Official sources in `docs/` |
|---|---|
| [orchestrator](orchestrator/README.md) | Claude Code subagents (parallel, chaining, nesting, concurrency); project rules |
| [meta-agent](meta-agent/README.md) | Claude Code subagents and skills (frontmatter references) |
| [software-architect](software-architect/README.md) | Netlify functions, scheduled/background, Blobs, env vars; Claude models, streaming, structured outputs |
| [api-integration-expert](api-integration-expert/README.md) | GDELT DOC 2.0, FRED release dates, Resend send-email (GDELT replaces Open-Meteo by owner and instructor decision) |
| [mobile-pwa-expert](mobile-pwa-expert/README.md) | MDN Making PWAs installable, MDN Using Service Workers, web.dev Installation prompt (iOS and Android) |
| [security-expert](security-expert/README.md) | OWASP Session Management, CSRF, CSP, Path Traversal, LLM01 Prompt Injection; GitHub fine-grained tokens |
| [agent-console-engineer](agent-console-engineer/README.md) | Claude Messages API, models, streaming, tool use, stop reasons; GitHub REST contents and commits |
| [ui-designer-apple-liquid-glass](ui-designer-apple-liquid-glass/README.md) (Saphire) | Apple HIG Materials, Color, Dark Mode, Typography, Accessibility |
| [ux-designer-apple-hig](ux-designer-apple-hig/README.md) (Diamond) | Apple HIG Tab bars, Layout, Loading, Alerts, Sheets |
| [qa-engineer](qa-engineer/README.md) | Playwright Writing tests, Mock APIs, Accessibility testing |
| [netlify-engineer](netlify-engineer/README.md) | Netlify Functions API and configuration, Scheduled and Background Functions, Blobs, Environment variables, Custom headers |
| [media-relations-strategist](media-relations-strategist/README.md) | PRSA Code of Ethics; Claude prompting best practices and structured outputs; our scoring contract (doc 01) |
| [supabase-auth-engineer](supabase-auth-engineer/README.md) (Garnet) | Supabase API keys, supabase-js auth methods, PKCE, Google sign-in (Supabase + Google OAuth docs), JWTs and signing keys, sessions, RLS, column privileges, Data API grants, MFA, SMTP and auth rate limits, Free-plan pausing |

## Run every code example

The examples use no live keys and make no live vendor calls. GDELT, FRED, Resend, Claude and GitHub are exercised with fixtures and mocked `fetch`. From the repository root:

```bash
node --test "knowledge/**/*.test.mjs"
```

```bash
python3 knowledge/netlify-engineer/examples/validate-netlify-toml.py
```

```bash
python3 knowledge/meta-agent/examples/validate_claude_config.py
```

The QA example drives a real headless Chromium through Playwright. Its axe scan runs when `AXE_PATH` points to `axe.min.js` from the `axe-core` npm package, and is skipped otherwise.

Last full run: 2026-12-10, 86 Node tests passed (including the axe scan), both Python validators passed.

## Keeping it current
- The **meta-agent** owns this folder's structure. Each expert proposes updates to its own notes through the orchestrator.
- When a recorded decision or an official doc changes, update the note, re-run the examples, and change the retrieval date.
- `knowledge/` is **not** on the Agent Console allow-list (docs/07 §5), so the console can't change an agent's knowledge. Changes go through normal commits.

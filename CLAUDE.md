# News Pitch Desk: team guide for Claude Code

News Pitch Desk is a single-user, installable web app (PWA) on Netlify for the Director of Media Relations at FAU's college of business.
- It watches business news on 12 beats and finds newsjacking angles.
- It matches angles to uploaded faculty experts and suggests reporters, including ones the owner never loaded.
- It drafts pitches on demand and emails the owner a digest twice a day.
- A password-protected **Agent Console** lets the owner chat with this team and approve agent-proposed changes.

**Architecture:** static front end, Netlify Functions (on-request, scheduled, background) for every outside call (Claude, GitHub, GDELT, FRED, Resend, optional OpenAlex), Netlify Blobs for storage, Supabase Auth (accounts and roles only), and no other servers. Research and decisions live in [`docs/`](docs/README.md). Start there.

## The team

Thirteen project subagents live in `.claude/agents/`. Twenty-two shared skills live in `.claude/skills/<skill-name>/SKILL.md`, and each agent preloads its skills through the `skills:` field. Each agent also has its own **knowledge folder**, [`knowledge/<agent-name>/`](knowledge/README.md), holding `docs/` (notes from official documentation, with source links) and `examples/` (small worked examples, tested). Every agent's **Before you answer** section tells it to read that folder first and prefer it over memory. Roles and the full skill matrix are in [`docs/expert-roster.md`](docs/expert-roster.md); names, models and personalities are in [`docs/agent-brains.md`](docs/agent-brains.md).

| Agent | Name | Model | Role |
|---|---|---|---|
| `orchestrator` | Jasper | opus | Runs the team: plans, delegates, runs experts in parallel, routes all handoffs, reports to the owner |
| `meta-agent` | Opal | sonnet | Builds and improves the agents and skills |
| `software-architect` | Onyx | opus | System design within Netlify's limits |
| `api-integration-expert` | Jade | sonnet | GDELT (replaces the brief's Open-Meteo), FRED, Resend, optional OpenAlex |
| `mobile-pwa-expert` | Pearl | sonnet | Installable PWA, service worker, front end |
| `security-expert` | Ruby | opus | Reviews auth, keys, allow-list, commits, privacy |
| `agent-console-engineer` | Topaz | opus | Console chat, proposals, Approve → commit to `main` |
| `ui-designer-apple-liquid-glass` | Saphire | sonnet | Visual design and tokens |
| `ux-designer-apple-hig` | Diamond | sonnet | Flows, layouts, microcopy |
| `qa-engineer` | Quartz | sonnet | Tests, accessibility, device checks, pass/fail reports |
| `netlify-engineer` | Flint | sonnet | Site config, schedules, deploys, Free-plan limits |
| `media-relations-strategist` | Charlene | sonnet | Beats, scoring, angles, push-aheads, pitch and digest content |
| `supabase-auth-engineer` | Garnet | opus | Supabase Auth, Google sign-in, profiles and RLS, token and role checks in Functions |

## How the team works

1. **The orchestrator runs the team.** For any multi-step goal, start with the `orchestrator` subagent, or run a session as it with `claude --agent orchestrator`. It breaks the goal into tasks with a definition of done.
2. **The orchestrator runs experts in parallel.** Independent tasks go to several expert subagents at the same time. Only real dependencies wait: design, then build, then security and QA review, then owner approval.
3. **Agents hand work to each other through the orchestrator.** Experts never call each other: only the orchestrator has the `Agent` tool. Each expert returns a handoff note to the orchestrator: summary, files changed, decisions, open questions, risks, and suggested next agent. The orchestrator passes the relevant parts on to the next expert.
4. **Gates.** The `security-expert` reviews anything that touches auth, keys, the path allow-list, functions or GitHub commits. The `qa-engineer` signs off tests and accessibility. The **owner** approves anything that goes to `main` and any change to a recorded decision.
5. **Status.** The orchestrator keeps `docs/status.md` current and reports to the owner in plain, non-technical language.

## Rules every agent follows

- **The app never sends a pitch.** It drafts, and the owner sends every pitch from their own email. The app emails only the owner (the digests).
- **Agent Console changes:** an agent can only *propose* a change to an allow-listed file. It is committed **straight to `main`** only after the owner reads the full diff and clicks **Approve**, which triggers the Netlify production deploy. Undo is Netlify's one-click rollback.
- **No secrets in the browser, the repo or logs.** Keys live in Netlify environment variables and are used only inside Functions.
- **Never newsjack tragedy.** Sensitive stories are flagged, not pitched.
- Faculty contact details and reporter notes stay in Netlify Blobs behind the login.
- Mark unverified claims **[U]** and keep the docs current when decisions change.

## Recorded decisions (2026-12-10)

- **Approve commits straight to `main`.** The owner reviews the diff on the Approve screen.
- **Netlify Free plan** for now.
- **Fine-grained personal access token** limited to `bambi-writer/news-pitch-desk`, with Contents read/write only.
- **No rip-current proxy.** The app uses no weather or beach-safety data; if that topic ever comes up, link out to the National Weather Service (weather.gov).
- **GDELT replaces Open-Meteo** in the API integration role (instructor approved).
- The owner's other decisions are listed in `docs/10-sources-and-open-questions.md` §4.
- **Supabase Auth (2026-12-13, owner request).** Email/password and Google sign-in; `profiles.role` is `user` or `super_admin`; only `super_admin` reaches data, the Agents page, chat and Approve; Functions verify the token and role on every request; publishable key only, never the secret key. See `docs/11-supabase-auth.md`.

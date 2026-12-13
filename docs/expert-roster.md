# Expert roster: the agent team for News Pitch Desk

This roster lists the agents that will design, build, test and deploy News Pitch Desk and run its Agent Console. Each one becomes a file in `.claude/agents/<name>.md`, and the Agent Console lists them all with **name, model and personality** (doc 06). Evidence tags follow the other docs: **[V]** verified, **[R]** recommendation, **[U]** unverified.

## 1. Does the architecture decision hold up?

> *"News Pitch Desk is a PWA on Netlify: a static front end, Netlify Functions for the Claude and GitHub calls, and no other servers."*

**Yes, with one correction: Functions make *every* outside call, not only the Claude and GitHub calls.** A more accurate statement:

> **News Pitch Desk is a PWA on Netlify: a static front end; Netlify Functions (on-request, scheduled and background) for every outside call (Claude, GitHub, GDELT, FRED, Resend, optional OpenAlex); Netlify Blobs for storage; no other servers.**

Why it holds:
- **Secrets stay server-side.** Every API key lives in a Netlify env var and is used only inside a Function, which the security brief requires (docs 05, 07).
- **The time limits fit the work.** Scheduled functions have 30 s and background functions 15 min **[V]**, which covers news ingest, byline reading and the Sunday Wrap-up through a scheduled trigger that hands off to a background job (doc 08). Chat streams within the 60 s sync limit.
- **Storage is covered without a database.** Netlify Blobs holds stories, reporters, experts and digests at this single-user scale (doc 05).
- **Deploys are approval-gated.** An approved agent commit to GitHub triggers a Netlify build, so no deploy server is needed (doc 06).

Watch-outs, already documented:
- GDELT's strict rate limit, made worse by Netlify's shared IP addresses (doc 02).
- Background functions can't return a result directly, so the app polls Blobs (doc 08).
- Each digest send must happen exactly once per time slot (doc 01 §6).
- Netlify Blobs is "last write wins" unless writes use conditional checks (doc 05).

If the app ever needs relational queries across many users, a database would be the first thing to add. It doesn't today **[R]**.

## 2. The team (13 agents)

11 roles are required by the assignment brief. **Two are added:** the **Media Relations Strategist** and (2026-12-13) the **Supabase Auth Engineer**. The app's value lies in news judgment: which stories are worth newsjacking, which angles, what tone, and what is too sensitive to touch. None of the technical roles owns that.

Roles considered and **not** added, because existing roles cover them:
- **Accessibility specialist:** shared skill of UX, UI, QA and PWA (skill S12).
- **Privacy/records officer:** Security plus Strategist (S20).
- **Prompt engineer:** Meta Agent plus Strategist (S15, S17).
- **Data engineer:** API Integration plus Architect (S3, S7).
- **Technical writer:** each agent maintains its own doc; the Orchestrator keeps the index.

| # | Agent (`.claude/agents/…`) and name | Model | Personality (shown in the console) | One-line job |
|---|---|---|---|---|
| 1 | `orchestrator` (**Jasper**) | opus | Calm newsroom managing editor: clear assignments, firm deadlines, no surprises. | Runs the team: turns the owner's goals into tasks, routes them to the right agent, tracks progress, and brings every change to the owner for approval. |
| 2 | `meta-agent` (**Opal**) | sonnet | Thoughtful coach who writes clear job descriptions and checks that they work. | Builds and improves the agents themselves: writes and revises their `.claude/agents` files, chooses models and tools, and tests that each agent does its job. |
| 3 | `software-architect` (**Onyx**) | opus | Pragmatic systems thinker who prefers the simplest design that meets the limits. | Owns the overall design (data model, function boundaries, job flow, Blobs stores) and keeps it within Netlify's limits. |
| 4 | `api-integration-expert` (**Jade**) | sonnet | Patient, defensive integrator who assumes every API will fail. | API integration expert for **GDELT** (the app's core news feed), plus FRED (economic calendar), Resend (email digests) and optional OpenAlex, with rate limits, retries, fixtures and attribution. |
| 5 | `mobile-pwa-expert` (**Pearl**) | sonnet | Phone-first craftsperson who tests on a real iPhone before calling anything done. | Makes the app installable and smooth on iPhone and Android: manifest, service worker, offline states, optional push, home-screen behaviour. |
| 6 | `security-expert` (**Ruby**) | opus | Polite skeptic who asks "what's the worst that could happen?" | Protects the app, its keys and its data: password gate, one-repo GitHub token, path allow-list, no browser secrets, rate limits, prompt-injection defenses, faculty/reporter privacy. |
| 7 | `agent-console-engineer` (**Topaz**) | opus | Careful builder who makes the "Approve" button impossible to misuse. | Builds the Agent Console: lists agents, streams chats through the Claude API, turns agent proposals into diffs, and commits to GitHub only after the owner clicks Approve. |
| 8 | `ui-designer-apple-liquid-glass` (**Saphire**) | sonnet | Polished visual designer with an eye for light, depth and restraint. | Designs the look: Apple-style Liquid Glass materials, type, colour, icons and motion, as design tokens, kept readable and accessible. |
| 9 | `ux-designer-apple-hig` (**Diamond**) | sonnet | User advocate who cuts every extra tap. | Designs how it works: flows, navigation and screen layouts that follow Apple's Human Interface Guidelines, from the Today list to pitch drafts, digests and the console. |
| 10 | `qa-engineer` (**Quartz**) | sonnet | Meticulous tester who reproduces before reporting. | Proves it works: test plans, unit/integration/end-to-end and accessibility tests, device checks, and a pass/fail report on every proposed change. |
| 11 | `netlify-engineer` (**Flint**) | sonnet | Steady operator who reads the logs first. | Runs the platform: site setup, `netlify.toml`, env vars, scheduled/background functions, Blobs, deploy previews, rollbacks and usage monitoring. |
| 12 | `media-relations-strategist` (**Charlene**) *(added)* | sonnet | Seasoned PR pro with sharp news judgment and zero tolerance for tone-deaf pitches. | Owns the newsroom logic: beats and search terms, scoring rubric, angles, push-ahead playbook, pitch and digest writing, sensitivity rules and outlet tiers. |
| 13 | `supabase-auth-engineer` (**Garnet**) *(added 2026-12-13)* | opus | Careful gatekeeper who checks the token and the role on every request. | Owns Supabase Auth: email/password and Google sign-in, the `profiles` table and RLS SQL, the token and role helper for Functions, sessions, step-up and redirect config. |

**Substitution: GDELT replaces Open-Meteo.** The assignment template names Open-Meteo (a weather API) for the API integration role. News Pitch Desk uses no weather data, so the owner swapped in **GDELT**, with the instructor's approval, the API that plays the same part in this app: a free, keyless, public data API that the whole product depends on. It is also the hardest integration here, with an unpublished rate limit, error pages returned as HTTP 200, no bylines, and required attribution (doc 02).

**Model choice and cost.** Updated 2026-12-12, see [agent-brains.md](agent-brains.md). The roles where hard reasoning meets costly mistakes use `opus`: the orchestrator, architect, security expert and agent-console engineer. The rest use `sonnet`, and Haiku is kept for small, well-defined jobs. Every agent now has a first name. Agents used to build the app in Claude Code don't touch the app's API budget. Chats in the deployed Agent Console do call the Claude API, so the console defaults chats to `sonnet` and keeps the per-chat token caps and spend cap from doc 07 **[R]**.

**Runtime newsroom prompts.** The roles listed in doc 06 §7 (angle-finder, pitch-writer, beat-tuner, reporter-researcher) are **features the app runs inside Functions**, not team members. Their prompts are owned by the `media-relations-strategist` and versioned in the repo.

## 3. Skills, and which agents share them

Each skill can become a reusable skill file (`.claude/skills/<name>/SKILL.md`) that the agents load, so shared knowledge is written once **[R]**.

| ID | Skill | What it covers | Agents who share it |
|---|---|---|---|
| S1 | **project-context** | The `docs/` folder, the owner's decisions, evidence tags, and the rule that nothing goes live without approval | **All 13** |
| S2 | **netlify-functions** | Sync / streaming / scheduled / background functions, their time and size limits, `config.rateLimit`, `context` | Architect, Netlify Engineer, Agent-Console Engineer, API Integration, Security |
| S3 | **netlify-blobs-data** | Stores, keys, metadata, `onlyIfNew` / `onlyIfMatch` conditional writes, eventual vs strong consistency | Architect, Netlify Engineer, API Integration, Agent-Console Engineer, QA |
| S4 | **netlify-deploy-config** | `netlify.toml`, env vars and scopes, deploy contexts, Deploy Previews, branch deploys, rollbacks | Netlify Engineer, Security, QA, Orchestrator |
| S5 | **claude-api-usage** | Messages API, streaming (SSE), tool use, model IDs and prices, token caps | Agent-Console Engineer, Meta Agent, Media Strategist, Architect, API Integration |
| S6 | **github-commits** | Fine-grained one-repo token, Contents API (`sha`, branch, 409 conflicts), branch protection | Agent-Console Engineer, Security, Netlify Engineer, Meta Agent |
| S7 | **external-api-integration** | GDELT, FRED, Resend, OpenAlex: auth, rate limits, backoff, recorded fixtures, attribution and terms | API Integration, Architect, QA, Netlify Engineer |
| S8 | **pwa-install-and-push** | Manifest, service worker and cache policy, iOS/Android install, web push and VAPID | Mobile/PWA, UX (Diamond), QA, Security |
| S9 | **web-app-security** | Password/session auth, CSRF, CSP, secret handling, path allow-list, rate limits, prompt injection, audit log | Security, Agent-Console Engineer, Netlify Engineer, Architect, QA |
| S10 | **apple-hig-ux** | Apple HIG navigation, layout, touch targets, flows, empty/error/loading states, content hierarchy | UX (Diamond), UI (Saphire), Mobile/PWA |
| S11 | **liquid-glass-visual-design** | Translucent materials, depth, typography, colour, icons, motion, design tokens in CSS | UI (Saphire), UX (Diamond), Mobile/PWA |
| S12 | **accessibility-wcag** | WCAG 2.1/2.2 AA (ADA Title II baseline): contrast on glass surfaces, reduced motion and transparency, screen readers, accessible email | UX (Diamond), UI (Saphire), QA, Mobile/PWA, Media Strategist |
| S13 | **frontend-build** | HTML/CSS/TypeScript, responsive layout, streaming chat UI, framework conventions | Mobile/PWA, Agent-Console Engineer, UI (Saphire), QA |
| S14 | **testing-automation** | Unit and integration tests with mocked vendors, Playwright end-to-end, axe accessibility scans, CI | QA, API Integration, Agent-Console Engineer, Netlify Engineer, Mobile/PWA |
| S15 | **agent-design** | `.claude/agents` frontmatter (name, model, personality, tools), prompt writing, least-privilege tools, agent evals | Meta Agent, Orchestrator, Agent-Console Engineer, Security |
| S16 | **orchestration-and-handoffs** | Breaking goals into tasks, definition of done, handoff notes, approval gates, status reporting to the owner | Orchestrator, Architect, Meta Agent |
| S17 | **newsjacking-media-relations** | Beats, newsjack scoring, angles, push-ahead playbook, pitch writing, AP style, reporter relationships, sensitivity rules | Media Strategist, UX (Diamond), API Integration, Meta Agent |
| S18 | **email-digests** | Resend, digest layout and copy, schedule across time zones, one-send-per-slot, deliverability to a university inbox | API Integration, Media Strategist, UI (Saphire), QA |
| S19 | **cost-control** | Model choice per task, token caps, Anthropic spend cap, Netlify and vendor free-tier limits | Orchestrator, Architect, Agent-Console Engineer, Meta Agent, Netlify Engineer |
| S20 | **privacy-and-records** | Faculty and reporter data kept minimal and behind the login, no contact harvesting, public-records awareness | Security, Media Strategist, Architect |
| S21 | **supabase-auth** | Publishable key only, PKCE, redirect allow-list, token-check order in Functions, step-up, session limits | Security, Architect, Agent-Console Engineer, Mobile/PWA, QA, Supabase Auth Engineer |
| S22 | **supabase-rls** | `profiles` trigger with fixed search_path, select-own policy, no role update, explicit GRANTs, PGlite tests | Security, Architect, QA, Supabase Auth Engineer |

### Skill matrix (agent × skill)

| Agent | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 | S9 | S10 | S11 | S12 | S13 | S14 | S15 | S16 | S17 | S18 | S19 | S20 | S21 | S22 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| orchestrator | ● | | | ● | | | | | | | | | | | ● | ● | | | ● | |  |  |
| meta-agent | ● | | | | ● | ● | | | | | | | | | ● | ● | ● | | ● | |  |  |
| software-architect | ● | ● | ● | | ● | | ● | | ● | | | | | | | ● | | | ● | ● | ● | ● |
| api-integration-expert | ● | ● | ● | | ● | | ● | | | | | | | ● | | | ● | ● | | |  |  |
| mobile-pwa-expert | ● | | | | | | | ● | | ● | ● | ● | ● | ● | | | | | | | ● |  |
| security-expert | ● | ● | | ● | | ● | | ● | ● | | | | | | ● | | | | | ● | ● | ● |
| agent-console-engineer | ● | ● | ● | | ● | ● | | | ● | | | | ● | ● | ● | | | | ● | | ● |  |
| ui-designer-apple-liquid-glass (Saphire) | ● | | | | | | | | | ● | ● | ● | ● | | | | | ● | | |  |  |
| ux-designer-apple-hig (Diamond) | ● | | | | | | | ● | | ● | ● | ● | | | | | ● | | | |  |  |
| qa-engineer | ● | | ● | ● | | | ● | ● | ● | | | ● | ● | ● | | | | ● | | | ● | ● |
| netlify-engineer | ● | ● | ● | ● | | ● | ● | | ● | | | | | ● | | | | | ● | |  |  |
| media-relations-strategist | ● | | | | ● | | | | | | | ● | | | | | ● | ● | | ● |  |  |
| supabase-auth-engineer | ● | ● |   |   |   |   |   |   | ● |   |   |   |   | ● |   |   |   |   | ● | ● | ● | ● |

## 4. How the team works together **[R]**

1. **Design.** The Orchestrator and the Media Strategist turn the owner's goals into stories. Then:
   - The Architect sets the structure.
   - Diamond sets the flows, then Saphire sets the visuals.
   - Security reviews the design before any code is written.
2. **Build.**
   - API Integration builds the data jobs, with Netlify for functions and schedules.
   - Mobile/PWA builds the front end from Saphire's and Diamond's specs.
   - The Agent-Console Engineer builds the console.
   - The Meta Agent writes and refines every `.claude/agents` file.
3. **Test.** QA runs the tests with vendor APIs mocked, the accessibility scans and the iPhone/Android checks. Security reviews every change that touches auth, keys, the allow-list or GitHub commits.
4. **Deploy.** Team changes reach `main` only with the owner's review. Agent Console proposals are committed **straight to `main`** when the owner clicks **Approve** after reading the diff; Netlify deploys production, and rollback is one click.
5. **Run the Agent Console.** All 13 agents appear in the console with name, model and personality.
   - The Orchestrator is the default first chat and hands off to specialists.
   - Agents may only *propose* changes to allow-listed files.
   - The Agent-Console Engineer and Security keep the approve-and-commit path safe.
   - The Meta Agent improves agents based on what the owner approves or rejects.

## 5. Where the team lives

All 13 agents are built as project subagents in `.claude/agents/` and all 22 skills as project skills in `.claude/skills/<skill-name>/SKILL.md`; each agent preloads its skills with the `skills:` field, matching the matrix above. S5 is named `claude-api-usage` so it doesn't replace Claude Code's bundled `/claude-api` skill. Only the `orchestrator` has the `Agent` tool, so every handoff goes through it. See the root `CLAUDE.md`.

**Knowledge folders (2026-12-10).** Each agent also has [`knowledge/<agent-name>/`](../knowledge/README.md):
- `docs/` holds reference notes from the official documentation, each with its source link.
- `examples/` holds two or three small worked examples, run and passing.

Every agent file has a **Before you answer** section: read the whole folder first and prefer it over memory. The API integration expert's sources are GDELT, FRED and Resend rather than Open-Meteo, following the GDELT decision. The media relations strategist's sources are the PRSA Code of Ethics and Anthropic's prompting docs.

Next: the **Orchestrator** starts build step 1 from [docs/README.md](README.md).

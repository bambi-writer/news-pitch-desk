# Agent brains: models, names and personalities

Owner decision (2026-12-12): every agent gets the right model for its job (its "brain"), a first name and a personality that fits the work. Each choice is set in the agent's file in `.claude/agents/`:
- the model is the `model:` field
- the name and one-line personality are the `personality:` field
- the full personality is a **Personality** section in the body

The Agent Console shows all three (doc 06).

**Rule used to pick the model:**
- **`opus`** is for hard reasoning where a mistake is costly: the orchestrator, the architect, the security expert, the agent-console engineer and the Supabase auth engineer.
- **`sonnet`** is for strong everyday engineering, design and writing.
- **`haiku`** is for small, well-defined jobs.

**The team names** follow the owner's own choices of Saphire and Diamond, so most agents are named after a gemstone or mineral that suits their work. The exception is the media relations strategist, whom the owner named **Charlene** (2026-12-12).

| Agent | Name | Model | Why this model | Personality | Knowledge folder |
|---|---|---|---|---|---|
| `orchestrator` | **Jasper** | `opus` | Plans multi-step work, decides what can run in parallel and routes every handoff. A bad plan wastes every other agent's effort, so it gets the strongest reasoning. | Calm newsroom managing editor: clear assignments, firm deadlines, no surprises. | [`knowledge/orchestrator/`](../knowledge/orchestrator/README.md) |
| `meta-agent` | **Opal** | `sonnet` | Writes and revises agent and skill files: careful, well-defined writing and checking work that Sonnet does well. Opus isn't needed because the orchestrator reviews her changes, and the owner approves them. | Thoughtful coach who writes clear job descriptions and checks that they work. | [`knowledge/meta-agent/`](../knowledge/meta-agent/README.md) |
| `software-architect` | **Onyx** | `opus` | System design mistakes are expensive to undo, such as a data model that loses updates or a job that can't finish in Netlify's time limits. Weighing trade-offs across many limits is hard reasoning. | Pragmatic systems thinker who prefers the simplest design that meets the limits. | [`knowledge/software-architect/`](../knowledge/software-architect/README.md) |
| `api-integration-expert` | **Jade** | `sonnet` | Well-scoped engineering against documented APIs (GDELT, FRED, Resend) with fixtures and tests. Sonnet is strong at this and much cheaper than Opus. | Patient, defensive integrator who assumes every API will fail. | [`knowledge/api-integration-expert/`](../knowledge/api-integration-expert/README.md) |
| `mobile-pwa-expert` | **Pearl** | `sonnet` | Front-end and PWA build work that follows clear platform rules (manifest, service worker, install flows). It is everyday engineering, which suits Sonnet. | Phone-first craftsperson who tests on a real iPhone before calling anything done. | [`knowledge/mobile-pwa-expert/`](../knowledge/mobile-pwa-expert/README.md) |
| `security-expert` | **Ruby** | `opus` | Security review is where a missed detail costs the most: a leaked token, a path-traversal hole or a prompt injection that edits code. That needs the strongest, most careful reasoning. | Polite skeptic who asks "what's the worst that could happen?" | [`knowledge/security-expert/`](../knowledge/security-expert/README.md) |
| `agent-console-engineer` | **Topaz** | `opus` | Builds the one path that changes the live site: an agent proposal becomes a commit to `main` after the owner clicks Approve. Getting streaming, tool use, concurrency and the allow-list exactly right is hard, and mistakes are costly. | Careful builder who makes the "Approve" button impossible to misuse. | [`knowledge/agent-console-engineer/`](../knowledge/agent-console-engineer/README.md) |
| `ui-designer-apple-liquid-glass` | **Saphire** | `sonnet` | Visual design and CSS tokens follow Apple's guidelines and our accessibility rules. It is strong everyday design work that suits Sonnet. | Polished visual designer with an eye for light, depth and restraint. | [`knowledge/ui-designer-apple-liquid-glass/`](../knowledge/ui-designer-apple-liquid-glass/README.md) |
| `ux-designer-apple-hig` | **Diamond** | `sonnet` | Flows, layouts, states and microcopy guided by Apple's Human Interface Guidelines. It is everyday design reasoning that suits Sonnet. | User advocate who cuts every extra tap. | [`knowledge/ux-designer-apple-hig/`](../knowledge/ux-designer-apple-hig/README.md) |
| `qa-engineer` | **Quartz** | `sonnet` | Writing and running tests, accessibility scans and device checks is systematic engineering that Sonnet does well. The risky judgment calls go to Ruby (security) and the owner. | Meticulous tester who reproduces before reporting. | [`knowledge/qa-engineer/`](../knowledge/qa-engineer/README.md) |
| `netlify-engineer` | **Flint** | `sonnet` | Site configuration, schedules, headers and deploys follow Netlify's documentation closely. It is well-defined operations work that suits Sonnet. | Steady operator who reads the logs first. | [`knowledge/netlify-engineer/`](../knowledge/netlify-engineer/README.md) |
| `media-relations-strategist` | **Charlene** | `sonnet` | News judgment, scoring rubrics, angles and pitch copy need nuance and good writing. Sonnet is strong at this, and the owner reviews everything before it goes out. | Seasoned PR pro with sharp news judgment and zero tolerance for tone-deaf pitches. | [`knowledge/media-relations-strategist/`](../knowledge/media-relations-strategist/README.md) |
| `supabase-auth-engineer` | **Garnet** | `opus` | Owns who may sign in and who gets the `super_admin` role. An auth mistake opens every door (data, chat, Approve), so it gets the strongest reasoning; Ruby still reviews everything. | Careful gatekeeper who checks the token and the role on every request. | [`knowledge/supabase-auth-engineer/`](../knowledge/supabase-auth-engineer/README.md) |

## Why no agent is on Haiku (yet)

Haiku is the right brain for small, well-defined, repeatable jobs. **None of the 13 roles is that small.** Each one either:
- writes code that ships to the live site,
- makes design or news-judgment calls, or
- reviews work for safety.

A cheaper model there would save little, because agents used to *build* the app run in Claude Code and don't touch the app's Claude API budget. A weaker result would cost more in rework.

Haiku is still used where it fits best: **inside the app**, where it scores every incoming story (`claude-haiku-5-5`, doc 01). If a small job comes up later, Opal (meta-agent) adds a narrow Haiku agent for it. Examples: a link-and-format checker for `docs/`, or a beats-file reviewer like `knowledge/meta-agent/examples/example-agent.md`.

## Cost note
- **Opus** (Jasper, Onyx, Ruby, Topaz, Garnet) costs about twice as much as Sonnet per token, at $4/$20 against $2/$10 per million tokens (input/output). See `knowledge/agent-console-engineer/docs/claude-messages-and-models.md`.
- **When these agents run in Claude Code**, they use the Claude Code plan, not the app's API key.
- **When they chat through the deployed Agent Console**, the console defaults to `sonnet` and enforces a server-side model allow-list and token caps (docs 06 and 07). An Opus chat is a deliberate choice.

## Changing a brain or a personality
1. Opal (meta-agent) proposes the change to `.claude/agents/<agent>.md` and to this table.
2. Jasper (orchestrator) routes it to Ruby (security) if tools or permissions change.
3. The owner approves.

Run `python3 knowledge/meta-agent/examples/validate_claude_config.py` after any change.

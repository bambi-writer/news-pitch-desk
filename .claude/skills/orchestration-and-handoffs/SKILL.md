---
name: orchestration-and-handoffs
description: "How the orchestrator plans work, runs experts in parallel, and routes every handoff between agents. Use when planning, delegating or reporting status."
user-invocable: false
---

# Orchestration and handoffs

- The **orchestrator** owns the plan. Specialists never call each other directly; they return results to the orchestrator, which passes the relevant parts to the next agent.
- **Parallel by default:** independent tasks run as parallel subagents in one step (e.g. Diamond on flows, Saphire on tokens, api-integration on fixtures, security on threat review). Sequence only true dependencies (design → build → QA → owner approval).
- **Task brief** to each agent: goal, inputs (docs/files), constraints, definition of done, what to return.
- **Handoff note** each agent returns: summary, files changed, decisions made, open questions, risks, suggested next agent.
- **Gates:** security reviews anything touching auth, keys, the allow-list, functions or commits; QA signs off tests and accessibility; the **owner approves** anything going to `main` and any change to decisions.
- Keep a running status in `docs/status.md` **[R]**: done / in progress / blocked / needs owner.
- Report to the owner in plain language, non-technical, with the questions that need their answer.
- Stay within budgets (skill `cost-control`).

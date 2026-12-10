# Claude Code subagents: patterns the orchestrator uses

Source (retrieved 2026-12-10): https://code.claude.com/docs/en/sub-agents

## Patterns from the docs
- **Run parallel research:** spawn several subagents for independent investigations at the same time. Each explores its own area, then the parent synthesises.
  - Caution: many detailed results consume the parent's context. Ask experts for **short handoff notes**, not transcripts.
- **Chain subagents:** for multi-step work, run them in sequence. Each returns results, and the parent passes the relevant context to the next one.
- **Isolate high-volume operations:** test runs, doc fetching and log processing go to a subagent, which returns only the summary.
- **Subagent or main conversation?**
  - Use the main conversation for back-and-forth, shared multi-phase context, or quick targeted edits.
  - Use subagents for verbose, self-contained work or when tool restrictions matter.
  - Use **skills** for reusable instructions that run in the main context.
- **Nesting:** a subagent can spawn its own, up to **3 layers** below the main conversation (`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`). **In this project only the orchestrator has the `Agent` tool**, so experts never call each other and every handoff routes through the orchestrator.
- **Concurrency:** by default **at least 20** subagents can run at once. At the limit, spawning fails with "Concurrent subagent limit reached", and you must not retry until one finishes. There is no limit on the total over a session.
- **Background:** custom subagents spawned from the main conversation start in the background by default. Results come back when they finish.
- **Resume:** a finished subagent can be resumed to continue (useful after `maxTurns` returns a partial result).
- A subagent starts **fresh**: it doesn't see our conversation. **Every brief must stand alone:**
  - the goal
  - the files involved
  - the decisions already made
  - the definition of done

## Gates in this project (from CLAUDE.md)
- design → build → **security-expert** review (auth, keys, allow-list, functions, commits) → **qa-engineer** sign-off → **owner** approval for anything to `main` and any change to a recorded decision.

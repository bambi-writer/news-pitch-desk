# Example 1: A self-contained task brief (orchestrator → expert)

**To:** netlify-engineer
**Goal:** Add the half-hourly `digest-tick` scheduled function and its `netlify.toml` entry so digests go out at 7:30 am (daily), 2:30 pm (Mon–Sat) and 5:00 pm Sunday ET.

**Context you need (you can't see our conversation):**
- Owner decisions (CLAUDE.md, 2026-12-10): digests go only to the owner's university inbox, every day. The Sunday Wrap-up replaces the Sunday afternoon digest.
- Cron runs in UTC, so use the DST-safe slot logic in `knowledge/netlify-engineer/examples/digest-slot.mjs`.
- Scheduled functions have a 30 s limit. The tick must only POST to the `build-digest` background function (202) with `{slot, runId}`.

**Files:** `netlify.toml`, `netlify/functions/digest-tick.mjs` (new). Don't touch `build-digest`. The api-integration-expert owns it.

**Definition of done:**
- [ ] Unit tests for the slot logic pass, including EST/EDT and the Sunday cases.
- [ ] No secrets in code or logs. `runId` is `slot:YYYY-MM-DD` (the idempotency key).
- [ ] Handoff note returned (format in `handoff-note.md`).

**Gate next:** security-expert (the function calls another function), then qa-engineer.
